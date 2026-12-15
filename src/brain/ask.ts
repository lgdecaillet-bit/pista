// «Sugerir» on demand (entry 80 of the bitácora): nothing is suggested on its own. Each press asks the AI once, at
// that moment, with the meeting so far, and the answer streams into a new suggestion. A new press cancels the one
// still in progress. The suggestions of the meeting are kept in a list, to go back to them with ‹ ›.
//
// No Electron here: the history comes in through ask(), suggestions go out through the events.
import type { Suggestion } from '../shared/ipc';
import { ASK_BLOCK, historyBlock, parseSuggestion, systemPrompt, type MeetingContext, type Turn } from './prompt';
import { BrainError, NO_USAGE, addUsage, costUsd, type Brain, type Usage } from './provider';

export interface AskerOptions {
  maxTokens: number;
  /** How much of the conversation the AI gets, in characters. */
  historyChars: number;
  /** The clock, in ms (tests replace it). */
  now: () => number;
}

export const ASK_DEFAULTS: AskerOptions = {
  maxTokens: 260,
  historyChars: 6000,
  now: () => Date.now(),
};

export interface AskerEvents {
  /** A suggestion changed: new, more text, finished or failed. */
  onSuggestion(s: Suggestion): void;
  /** The list changed (one was added or dropped): the whole list, oldest first. */
  onList(list: Suggestion[]): void;
  onProblem?(error: BrainError): void;
}

interface Pending {
  s: Suggestion;
  raw: string;
  abort: AbortController;
}

/** Display names of the models, for the foot of the card. */
const MODEL_NAMES: Record<string, string> = {
  'claude-haiku-5-5': 'Claude Haiku 5.5',
  'claude-sonnet-5-5': 'Claude Sonnet 5.5',
};

export class Asker {
  private readonly o: AskerOptions;
  private list: Suggestion[] = [];
  private current: Pending | null = null;
  private nextId = 1;
  /** Goes up with each reset(): a request of an earlier meeting does not count in the new one. */
  private generation = 0;

  /** What the meeting has spent so far. Requests cancelled before the AI reported usage count as unmeasured. */
  readonly stats = { calls: 0, unmeasured: 0, usage: { ...NO_USAGE } as Usage };

  constructor(
    private brain: Brain,
    private readonly events: AskerEvents,
    options: Partial<AskerOptions> = {},
  ) {
    this.o = { ...ASK_DEFAULTS, ...options };
  }

  get suggestions(): Suggestion[] {
    return this.list.map((s) => ({ ...s }));
  }

  /** True while a suggestion is being thought or written. */
  get busy(): boolean {
    return !!this.current;
  }

  /** What the meeting has cost so far, in USD. */
  get costUsd(): number {
    return costUsd(this.brain, this.stats.usage);
  }

  /**
   * The user pressed «Sugerir». The suggestion shows up at once as «Pensando…»; `history` may still be arriving
   * (the phrase in progress is being transcribed), and the AI is asked when it is there. Resolves with the
   * suggestion once it is finished, or with null if a newer press cancelled it.
   */
  async ask(history: Turn[] | Promise<Turn[]>, context?: MeetingContext): Promise<Suggestion | null> {
    this.cancelCurrent();
    this.dropFailed();
    const s: Suggestion = {
      id: this.nextId++,
      question: null,
      text: '',
      writing: true,
      at: this.o.now(),
      ms: null,
      model: MODEL_NAMES[this.brain.model] ?? this.brain.model,
      error: null,
    };
    const p: Pending = { s, raw: '', abort: new AbortController() };
    const gen = this.generation;
    this.current = p;
    this.list.push(s);
    this.events.onList(this.suggestions);
    this.events.onSuggestion({ ...s });

    const turns = await history;
    if (p.abort.signal.aborted) return null;
    this.stats.calls++;
    try {
      const usage = await this.brain.stream(
        {
          system: systemPrompt(context),
          history: historyBlock(this.trim(turns)),
          live: ASK_BLOCK,
          maxTokens: this.o.maxTokens,
          signal: p.abort.signal,
        },
        (delta) => this.onText(p, delta),
      );
      if (gen === this.generation) this.count(usage);
      if (p.abort.signal.aborted) return null;
      this.read(p, true);
      s.writing = false;
      this.current = null;
      this.events.onSuggestion({ ...s });
      return { ...s };
    } catch (error) {
      if (p.abort.signal.aborted) {
        if (gen === this.generation) this.stats.unmeasured++;
        return null;
      }
      this.stats.unmeasured++;
      this.current = null;
      s.writing = false;
      s.error = error instanceof BrainError ? error.message : 'No pude pensar la sugerencia.';
      this.events.onSuggestion({ ...s });
      if (error instanceof BrainError) this.events.onProblem?.(error);
      return { ...s };
    }
  }

  /** Another key or model: the next suggestions use it. The list of the meeting stays. */
  setBrain(brain: Brain): void {
    this.stop();
    this.brain = brain;
  }

  /** A new meeting (or the end of one): no suggestions and nothing spent. The one in progress is cancelled. */
  reset(): void {
    this.generation++;
    this.cancelCurrent();
    this.list = [];
    this.stats.calls = 0;
    this.stats.unmeasured = 0;
    this.stats.usage = { ...NO_USAGE };
    this.events.onList([]);
  }

  /** Cancels the suggestion in progress, if any. The finished ones stay. */
  stop(): void {
    if (this.cancelCurrent()) this.events.onList(this.suggestions);
  }

  private onText(p: Pending, delta: string): void {
    if (p.abort.signal.aborted) return;
    p.raw += delta;
    if (this.read(p, false)) this.events.onSuggestion({ ...p.s });
  }

  /** Reads the text so far into the suggestion. True when something visible changed. */
  private read(p: Pending, done: boolean): boolean {
    const { question, text } = parseSuggestion(p.raw, done);
    const s = p.s;
    if (question === s.question && text === s.text) return false;
    s.question = question;
    s.text = text;
    if (s.ms === null && text) s.ms = this.o.now() - s.at;
    return true;
  }

  /** A newer press replaces a suggestion that was not finished: it leaves the list. */
  private cancelCurrent(): boolean {
    const p = this.current;
    if (!p) return false;
    this.current = null;
    p.abort.abort();
    this.list = this.list.filter((s) => s !== p.s);
    return true;
  }

  /** A failed suggestion is only worth seeing until the next press. */
  private dropFailed(): void {
    this.list = this.list.filter((s) => !s.error);
  }

  /** The end of the conversation, up to historyChars: the AI needs the last part most. */
  private trim(turns: Turn[]): Turn[] {
    const out: Turn[] = [];
    let size = 0;
    for (let i = turns.length - 1; i >= 0; i--) {
      size += turns[i].text.length + 8; // with «Ellos: » and the line break
      if (size > this.o.historyChars && out.length) break;
      out.unshift(turns[i]);
    }
    return out;
  }

  private count(usage: Usage): void {
    if (usage.input + usage.cachedInput + usage.cacheWrite === 0) this.stats.unmeasured++;
    else this.stats.usage = addUsage(this.stats.usage, usage);
  }
}
