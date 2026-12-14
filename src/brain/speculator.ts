// The early answer. While "Ellos" are still talking, Merlin keeps asking the AI what "Yo" should say, with the
// words heard so far. Attempts run in two lanes:
//   - steady: one at a time, never cancelled by newer words, so there is always a complete draft to read;
//   - fresh: always the latest words, replaced on every new word until one gets to answer. The fresh attempt made
//     with the last word of the phrase is the one that settles the answer, without waiting for the phrase to be
//     declared finished.
// When there is already an answer on screen, the AI sees it and starts with a verdict: IGUAL (it still works, so
// the screen stays untouched and the answer is confirmed) or NUEVA followed by the replacement.
//
// No Electron or audio here: text comes in through partial() and final(), answers go out through onAnswer.
import type { Speaker } from '../shared/ipc';
import { words } from '../stt/text';
import { BrainError, NO_USAGE, addUsage, type Brain, type Usage } from './provider';
import { KEEP, REPLACE, historyBlock, isSkip, liveBlock, systemPrompt, type MeetingContext, type Turn } from './prompt';

export interface SpeculatorOptions {
  /** Do not try to answer a phrase in progress before it has this many words. */
  minWords: number;
  /** Minimum time between two fresh attempts while they keep talking. */
  gapMs: number;
  /** After this many attempts in one phrase, wait for a short silence before trying again. */
  maxEagerRuns: number;
  /** The silence that counts as "they stopped for a moment" once the eager attempts are used up. */
  quietMs: number;
  /** A new attempt may replace the answer on screen once it has this many characters. */
  swapChars: number;
  maxTokens: number;
  /** How much of the conversation the AI gets, in characters. */
  historyChars: number;
}

export const DEFAULTS: SpeculatorOptions = {
  minWords: 4,
  gapMs: 150,
  maxEagerRuns: 80,
  quietMs: 400,
  swapChars: 20,
  maxTokens: 220,
  historyChars: 6000,
};

export interface Answer {
  id: number;
  /** What "Ellos" had said when this answer was requested. */
  question: string;
  text: string;
  /** Text is still arriving. */
  writing: boolean;
  /** False while "Ellos" are still talking: the answer may still change. */
  settled: boolean;
}

export interface SpeculatorEvents {
  /** The answer to show now; null means there is nothing to show. */
  onAnswer(answer: Answer | null): void;
  onProblem?(error: BrainError): void;
}

interface Run {
  id: number;
  phrase: number;
  question: string;
  /** Everything the AI has sent, verdict included. */
  raw: string;
  /** The answer itself. */
  text: string;
  writing: boolean;
  settled: boolean;
  failed: boolean;
  /** The answer on screen the AI was shown, if any. */
  asked: Run | null;
  /** The AI saw the answer on screen and chose to write a new one. */
  saidNew: boolean;
  /** Steady attempts are not cancelled by newer words. */
  steady: boolean;
  /** The answer on screen this attempt turned out to agree with: it was stopped and that answer stayed. */
  agrees: Run | null;
  abort: AbortController;
}

export class Speculator {
  private readonly opts: SpeculatorOptions;
  private system: string;
  private turns: Turn[] = [];
  /** What "Ellos" are saying right now. */
  private live = '';
  /** Counts the phrases of "Ellos", to tell attempts for an old phrase from the current one. */
  private phrase = 0;
  /** Attempts still in play, oldest first. */
  private runs: Run[] = [];
  private shown: Run | null = null;
  private lastSettled: Run | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private lastFreshAt = 0;
  private launchesThisPhrase = 0;
  private gapMs: number;
  private coolUntil = 0;
  private nextId = 1;

  /** What the meeting has spent so far. Attempts cancelled before the AI reported usage count as unmeasured. */
  readonly stats = { calls: 0, unmeasured: 0, usage: { ...NO_USAGE } as Usage };

  constructor(
    private readonly brain: Brain,
    private readonly events: SpeculatorEvents,
    context?: MeetingContext,
    options: Partial<SpeculatorOptions> = {},
  ) {
    this.opts = { ...DEFAULTS, ...options };
    this.gapMs = this.opts.gapMs;
    this.system = systemPrompt(context);
  }

  setContext(context?: MeetingContext): void {
    this.system = systemPrompt(context);
  }

  /** True while some answer is still being written. */
  get busy(): boolean {
    return this.runs.some((r) => r.writing);
  }

  /** The words heard so far of a phrase still being said. Each call replaces the previous one. */
  partial(speaker: Speaker, text: string): void {
    if (speaker !== 'ellos') return;
    const t = text.trim();
    if (!t || t === this.live) return;
    this.live = t;
    if (this.launchesThisPhrase >= this.opts.maxEagerRuns) {
      // A very long phrase: stop trying on every word and wait until they pause.
      this.schedule(this.opts.quietMs, true);
      return;
    }
    this.schedule(this.lastFreshAt + this.gapMs - Date.now(), false);
  }

  /** A finished phrase, from either side. */
  final(speaker: Speaker, text: string): void {
    const t = text.trim();
    if (speaker === 'yo') {
      if (t) this.push({ speaker, text: t });
      return;
    }
    this.clearTimer();
    let run = t ? this.findRun(t) : undefined;
    // Agreeing with an answer only counts while that answer is the one on screen.
    if (run?.agrees && run.agrees !== this.shown) run = undefined;
    if (!run && words(t).length >= 2) run = this.launch(t, true, this.phrase);
    this.keepOnly(run);
    if (run) {
      run.settled = true;
      run.steady = true;
      if (this.shown === run) this.settle(run);
      else if (run.agrees) this.settle(run.agrees);
      else if (!run.writing) this.finish(run);
      else this.review(run);
    } else {
      this.dropDrafts(this.phrase);
    }
    if (t) this.push({ speaker, text: t });
    this.live = '';
    this.phrase++;
    this.launchesThisPhrase = 0;
  }

  /** Stops everything: no more answers will arrive. */
  stop(): void {
    this.clearTimer();
    for (const r of this.runs) this.cancel(r);
    this.runs = [];
  }

  private schedule(waitMs: number, restart: boolean): void {
    if (this.timer) {
      if (!restart) return; // already scheduled; it will use the latest words
      this.clearTimer();
    }
    if (waitMs <= 0) {
      this.speculate();
      return;
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      this.speculate();
    }, waitMs);
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private speculate(): void {
    const t = this.live;
    if (!t || words(t).length < this.opts.minWords) return;
    if (Date.now() < this.coolUntil) return;
    if (this.findRun(t)) return; // nothing new since the last attempt
    // The steady lane takes the words when it is free; otherwise they go to the fresh lane, where an attempt that
    // has not answered yet gives way to the newer words.
    const steadyBusy = this.runs.some((r) => r.steady && r.writing && r.phrase === this.phrase && !hasMainLine(r));
    if (steadyBusy) {
      const stale = this.runs.filter((r) => !r.steady && r.writing && r !== this.shown && !r.text);
      for (const r of stale) this.cancel(r);
      this.runs = this.runs.filter((r) => !stale.includes(r));
    }
    this.lastFreshAt = Date.now();
    this.launch(t, !steadyBusy, this.phrase);
  }

  /** The newest attempt of the current phrase made with these same words. */
  private findRun(question: string): Run | undefined {
    const key = words(question).join(' ');
    for (let i = this.runs.length - 1; i >= 0; i--) {
      const r = this.runs[i];
      if (r.phrase === this.phrase && !r.failed && words(r.question).join(' ') === key) return r;
    }
    return undefined;
  }

  /** The answer on screen, to show it to the AI: only when it belongs to that phrase and has its main line. */
  private anchor(phrase: number): Run | null {
    const s = this.shown;
    return s && s.phrase === phrase && !s.failed && hasMainLine(s) ? s : null;
  }

  private launch(question: string, steady: boolean, phrase: number): Run {
    const asked = this.anchor(phrase);
    const run: Run = {
      id: this.nextId++,
      phrase,
      question,
      raw: '',
      text: '',
      writing: true,
      settled: false,
      failed: false,
      asked,
      saidNew: false,
      steady,
      agrees: null,
      abort: new AbortController(),
    };
    this.runs.push(run);
    this.launchesThisPhrase++;
    this.stats.calls++;
    this.brain
      .stream(
        {
          system: this.system,
          history: historyBlock(this.turns),
          live: liveBlock(question, asked ? readableText(asked) : undefined),
          maxTokens: this.opts.maxTokens,
          signal: run.abort.signal,
        },
        (delta) => this.onText(run, delta),
      )
      .then(
        (usage) => this.onDone(run, usage),
        (error) => this.onError(run, error),
      );
    return run;
  }

  private onText(run: Run, delta: string): void {
    if (run.abort.signal.aborted) return;
    run.raw += delta;
    if (!this.absorb(run, false)) return;
    if (this.shown !== run) {
      this.review(run);
      return;
    }
    this.emit();
    this.recheck();
  }

  /** The answer on screen advanced: attempts that were waiting for its main line can be judged now. */
  private recheck(): void {
    for (const r of [...this.runs]) if (r !== this.shown && r.writing && r.text) this.review(r);
  }

  private onDone(run: Run, usage: Usage): void {
    this.count(usage);
    if (run.abort.signal.aborted) return;
    if (!this.absorb(run, true)) return;
    run.writing = false;
    this.finish(run);
  }

  /**
   * Reads what the AI has sent so far. An attempt that was shown the answer on screen starts with its verdict.
   * False when there is nothing to show from this attempt: the verdict is not readable yet, or it was "the same".
   */
  private absorb(run: Run, done: boolean): boolean {
    if (!run.asked) {
      run.text = run.raw;
      return true;
    }
    const t = run.raw.trimStart();
    if (!done && t.length < KEEP.length && (KEEP.startsWith(t) || REPLACE.startsWith(t))) return false;
    if (t.startsWith(KEEP)) {
      this.same(run);
      return false;
    }
    run.saidNew = t.startsWith(REPLACE);
    run.text = run.saidNew ? t.slice(REPLACE.length).replace(/^[\s:.]+/, '') : run.raw;
    return true;
  }

  /** The AI says the answer it was shown still works. */
  private same(run: Run): void {
    if (run.asked === this.shown) {
      this.agree(run);
      return;
    }
    // The answer it approved is no longer the one on screen, so the verdict is worth nothing.
    this.cancel(run);
    run.failed = true;
    this.runs = this.runs.filter((r) => r !== run);
    if (!run.settled) return;
    const again = this.launch(run.question, true, run.phrase);
    again.settled = true;
  }

  private onError(run: Run, error: unknown): void {
    this.stats.unmeasured++;
    if (run.abort.signal.aborted) return;
    run.writing = false;
    run.failed = true;
    this.runs = this.runs.filter((r) => r !== run);
    if (error instanceof BrainError) {
      if (error.kind === 'limit') {
        // The account cannot take this pace: pause the early attempts and slow down for the rest of the meeting.
        this.coolUntil = Date.now() + Math.min(error.retryAfterS ?? 10, 30) * 1000;
        this.gapMs = Math.min(Math.max(this.gapMs, 250) * 2, 4000);
      }
      if (run.settled || error.kind === 'key') this.events.onProblem?.(error);
    }
    if (this.shown === run) this.emit();
  }

  /** An attempt that is still writing and is not the one on screen: should it replace it, confirm it, or wait? */
  private review(run: Run): void {
    const text = run.text.trim();
    if (!this.isNewer(run) || text.length < this.opts.swapChars || isSkip(text)) return;
    const verdict = this.compare(run);
    if (verdict === 'same') this.agree(run);
    else if (verdict === 'different') this.takeOver(run);
  }

  /** An attempt that has all its text. */
  private finish(run: Run): void {
    if (isSkip(run.text)) {
      // Nothing to say. If that is the verdict for the whole phrase, its drafts go away.
      if (run.settled) this.dropDrafts(run.phrase);
      return;
    }
    if (this.shown === run) {
      this.emit();
      this.recheck();
    } else if (!this.isNewer(run)) return;
    else if (this.compare(run) === 'same') this.agree(run);
    else this.takeOver(run);
  }

  /**
   * A new attempt against the answer on screen. "same": its main line says the same, so the screen stays.
   * "different": it replaces the screen. "wait": too early to tell.
   */
  private compare(run: Run): 'same' | 'different' | 'wait' {
    const shown = this.shown;
    if (!shown || shown.phrase !== run.phrase) return 'different';
    if (run.saidNew && run.asked === shown) return 'different'; // the AI saw it and chose to replace it
    // The answer on screen is still on its main line: let it finish, unless this attempt is the one that settles.
    if (!hasMainLine(shown)) return run.settled || !run.writing ? 'different' : 'wait';
    const mine = mainLine(run.text);
    const theirs = mainLine(shown.text);
    if (hasMainLine(run)) return sameLine(mine, theirs) ? 'same' : 'different';
    const a = words(mine).slice(0, -1); // the last word may still be arriving
    const b = words(theirs);
    return a.some((w, i) => w !== b[i]) ? 'different' : 'wait';
  }

  /** The AI wrote again what is already on screen: stop it and leave the screen alone. */
  private agree(run: Run): void {
    run.agrees = this.shown;
    this.cancel(run);
    if (run.settled && this.shown) this.settle(this.shown);
  }

  private settle(run: Run): void {
    run.settled = true;
    this.lastSettled = run;
    this.emit();
  }

  private isNewer(run: Run): boolean {
    return !this.shown || run.id > this.shown.id;
  }

  private takeOver(run: Run): void {
    for (const r of this.runs) if (r.id < run.id) this.cancel(r);
    this.runs = this.runs.filter((r) => r.id >= run.id);
    if (this.shown && this.shown !== run) this.cancel(this.shown);
    this.shown = run;
    if (run.settled) this.lastSettled = run;
    this.emit();
  }

  /** Cancels every attempt except this one. The answer on screen keeps writing: it may be the one that stays. */
  private keepOnly(run: Run | undefined): void {
    for (const r of this.runs) if (r !== run && r !== this.shown) this.cancel(r);
    this.runs = this.runs.filter((r) => r === run || (r === this.shown && r.writing));
  }

  /** Removes the unsettled drafts of a phrase from the screen and goes back to the last settled answer. */
  private dropDrafts(phrase: number): void {
    if (this.shown && this.shown.phrase === phrase && !this.shown.settled) {
      this.cancel(this.shown);
      this.shown = this.lastSettled;
      this.emit();
    }
  }

  private cancel(run: Run): void {
    if (!run.writing) return;
    run.writing = false;
    run.abort.abort();
  }

  private count(usage: Usage): void {
    if (usage.input + usage.cachedInput + usage.cacheWrite === 0) this.stats.unmeasured++;
    else this.stats.usage = addUsage(this.stats.usage, usage);
  }

  private push(turn: Turn): void {
    this.turns.push(turn);
    let size = this.turns.reduce((n, t) => n + t.text.length, 0);
    if (size <= this.opts.historyChars) return;
    // Drop a big piece at once instead of a line at a time: the AI can keep reusing the start of the prompt.
    while (this.turns.length > 1 && size > this.opts.historyChars * 0.6) size -= this.turns.shift()!.text.length;
  }

  private emit(): void {
    const r = this.shown;
    this.events.onAnswer(
      r ? { id: r.id, question: r.question, text: r.text.trim(), writing: r.writing, settled: r.settled } : null,
    );
  }
}

/** The first line of an answer: what the user reads first and would say out loud. */
function mainLine(answer: string): string {
  return answer.trim().split('\n')[0];
}

/** What can be read of an answer right now: without the line still being written. */
function readableText(run: Run): string {
  const text = run.text.trim();
  return run.writing ? text.slice(0, text.lastIndexOf('\n')) : text;
}

/** True once the main line is complete: the answer finished or already moved on to the next line. */
function hasMainLine(run: Run): boolean {
  const text = run.text.trim();
  return text !== '' && (!run.writing || run.text.trimStart().includes('\n'));
}

/** Two main lines say the same when most words match and every figure and blank matches. */
function sameLine(a: string, b: string): boolean {
  const wa = words(a.replaceAll('___', ' hueco '));
  const wb = words(b.replaceAll('___', ' hueco '));
  if (!wa.length || !wb.length) return false;
  const facts = (ws: string[]) => ws.filter((w) => w === 'hueco' || /[0-9]/.test(w)).join(' ');
  if (facts(wa) !== facts(wb)) return false;
  const pool = new Map<string, number>();
  for (const w of wb) pool.set(w, (pool.get(w) ?? 0) + 1);
  let common = 0;
  for (const w of wa) {
    const n = pool.get(w) ?? 0;
    if (n > 0) {
      common++;
      pool.set(w, n - 1);
    }
  }
  return common / Math.max(wa.length, wb.length) >= 0.6;
}
