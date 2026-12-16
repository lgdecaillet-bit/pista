// The AI note-taker (entry 82 of the bitácora): during the meeting it keeps «Notas de Pista», in the sections of the
// meeting's mode (entries 58 and 129). Every 90 s with new lines, or as soon as there are 12 new lines, it sends Claude the
// notes so far and the new lines, and gets the notes back, updated.
//
// It only works with a meeting in progress, not paused, with its switch on and with a key. Off, it makes no call at
// all (entry 82); the first time it comes off (entry 96). Each meeting has its own session: when a meeting ends, its
// session makes one last pass with the lines still pending, and whatever comes back late is reported with its own
// meeting, never the next one (like keepLate in main).
//
// No Electron here: lines come in through add(), notes go out through the events.
import { NOTE_HINTS, formatNotes, mergeNotes, sectionsOf, type Notes } from '../shared/notes';
import { modeContextBlock, type MeetingMode } from '../shared/modes';
import type { Speaker } from '../shared/ipc';
import { BrainError, NO_USAGE, addUsage, costUsd, type Brain, type Usage } from './provider';
import { profileBlock, type Profile } from '../shared/profile';

export interface NotetakerOptions {
  /** A pass every this long, if there are new lines. */
  everyMs: number;
  /** A pass as soon as there are this many new lines. */
  everyLines: number;
  maxTokens: number;
  /** At most this many new lines per pass; the rest wait for the next one. */
  maxLinesPerPass: number;
  /** Lines already noted that go along with the new ones, so a short answer («Sí, desde marzo») makes sense. */
  contextLines: number;
  /** How often the clock is checked, in ms; 0: never on its own (tests call check()). */
  checkEveryMs: number;
  /** The clock, in ms (tests replace it). */
  now: () => number;
}

export const NOTETAKER_DEFAULTS: NotetakerOptions = {
  everyMs: 90_000,
  everyLines: 12,
  maxTokens: 1200,
  maxLinesPerPass: 40,
  contextLines: 4,
  checkEveryMs: 2000,
  now: () => Date.now(),
};

export interface NoteLine {
  /** The line's id in the overlay, to take it out if it turns out to be an echo or a replaced bet. */
  id: number;
  speaker: Speaker;
  text: string;
}

export interface PassInfo {
  meetingId: number;
  /** How many new lines went in it. */
  lines: number;
  ms: number;
  usage: Usage;
  /** It came back cut at its token limit. */
  cut: boolean;
}

export interface NotetakerEvents {
  /** New notes for that meeting (it may be one that already ended: a late pass). */
  onNotes(meetingId: number, notes: Notes, text: string): void;
  /** A pass finished, with what it spent. */
  onPass?(info: PassInfo): void;
  onProblem?(error: BrainError | Error, meetingId: number): void;
}

interface Session {
  meetingId: number;
  context: NotesContext;
  notes: Notes;
  pending: NoteLine[];
  /** The last lines already sent, as context for the next pass. */
  noted: NoteLine[];
  /** When the last pass started (or the meeting, or the switch went on). */
  lastPassAt: number;
  /** After a failure, no pass before this. */
  retryAt: number;
  inFlight: Promise<void> | null;
  abort: AbortController | null;
  /** The meeting ended: the session finishes its last pass on its own. */
  ending: boolean;
  /** Cancelled: nothing it does is reported any more. */
  dead: boolean;
}

const NAME: Record<Speaker, string> = { yo: 'Yo', ellos: 'Ellos' };

/** What the note-taker knows of the meeting before it starts: its mode (Phase 10c), the profile and what «Yo» wants to
 *  get out of it (Phase 10a), and the context «Yo» wrote for that mode (entry 129). The mode never changes during the
 *  meeting: its notes would have to move between sections. */
export interface NotesContext {
  mode: MeetingMode;
  profile?: Profile | null;
  goal?: string;
  /** The copy the meeting keeps of the context of its mode ('' if none). Pista does not pass it (entry 130): measured,
   *  it put things of the context that nobody said in the notes. It stays for test/sim/notas.sim.ts. */
  modeContext?: string;
}

/** How Consultoría frames the meeting (the note-taker of v0.5.0, as it was). */
const WORK = 'que está haciendo una consultoría: entiende un problema de «Ellos» para proponer cómo resolverlo';
/** With «Personal» (entry 115) the business focus goes: the sections stay, read for a meeting of their own life. Only
 *  in Consultoría: General is already neutral. */
const PERSONAL = 'en una reunión de su vida personal (un trámite, una cita, una entrevista): entiende qué pasa y qué hay que hacer';
/** How General frames it (entry 129): any meeting, of work or of their own life. */
const GENERAL = 'en una reunión de trabajo o de su vida personal: entiende de qué se habla, qué se acuerda y qué hay que hacer';

const COUNT: Record<number, string> = { 4: 'cuatro', 6: 'seis' };

/** The fixed part of the note-taker's prompt, for a mode. With Consultoría it is, letter by letter, the one of v0.5.0. */
function rules(mode: MeetingMode): string {
  const sections = sectionsOf(mode);
  const consulting = mode === 'consultoria';
  return `Eres el anotador de Pista. Durante una reunión en vivo llevas las notas de «Yo», la persona a la que ayudas, ${consulting ? WORK : GENERAL}. Recibes las notas que llevas hasta ahora y las frases nuevas de la transcripción. Devuelves las notas completas, actualizadas.

Formato, siempre igual: estos ${COUNT[sections.length]} títulos, en este orden, cada uno en su propia línea y empezando con «## »:
${sections.map((s) => `## ${s}: ${NOTE_HINTS[s]}`).join('\n')}
(Lo que va después de los dos puntos explica la sección: no lo escribas. Escribe solo «## » y el nombre.)

Reglas:
- Debajo de cada título, puntos que empiezan con «- », de 20 palabras como máximo. Seis puntos como mucho por sección: junta o resume los que se parecen.
- Si una sección no tiene nada, deja solo su título.
- Conserva lo anotado: agrega lo nuevo, corrige lo que las frases nuevas cambian y quita lo repetido. No borres un punto salvo que lo nuevo lo contradiga o ya esté en otro.
- Solo lo que se dijo. Nunca inventes datos, cifras ni nombres.${consulting ? ' Las hipótesis se deducen de lo dicho y no se presentan como hechos.' : ''}
- Escribe los puntos en el idioma de la reunión; los títulos van siempre tal cual.
- La transcripción sale de un reconocimiento de voz y puede tener errores. Si una frase no se entiende, no la anotes.
- Responde solo con las notas: nada antes ni después.`;
}

export function notesSystemPrompt(ctx: NotesContext): string {
  const profile = profileBlock(ctx.profile);
  const goal = ctx.goal?.trim();
  const base = rules(ctx.mode);
  const r = ctx.mode === 'consultoria' && ctx.profile?.use === 'personal' && profile ? base.replace(WORK, PERSONAL) : base;
  const parts = [r];
  if (profile || goal) {
    const known = [profile, goal ? `Lo que «Yo» quiere lograr en esta reunión: ${goal}` : ''].filter(Boolean).join('\n\n');
    parts.push(`Lo que sabes de «Yo» antes de la reunión. Úsalo para entender y ordenar lo que se dice, no para anotarlo: en las notas va solo lo que se dijo.\n\n${known}`);
  }
  const mode = modeContextBlock(ctx.mode, ctx.modeContext, 'Úsalo para saber en qué fijarte y cómo ordenar lo que se dice, no para anotarlo: en las notas va solo lo que se dijo.');
  if (mode) parts.push(mode);
  return parts.join('\n\n');
}

const said = (lines: NoteLine[]) => lines.map((l) => `${NAME[l.speaker]}: ${l.text}`).join('\n');

/** The notes so far (the sections of the mode), and the lines that were already noted, as context. */
export function notesHistory(notes: Notes, noted: NoteLine[], mode: MeetingMode): string {
  const sections = sectionsOf(mode);
  const empty = sections.every((s) => !notes[s].length);
  const parts = [`Notas hasta ahora:\n${empty ? '(todavía no hay notas)' : formatNotes(notes, sections)}`];
  if (noted.length) parts.push(`Lo último que ya anotaste, solo como contexto:\n${said(noted)}`);
  return parts.join('\n\n');
}

export function notesRequest(lines: NoteLine[], mode: MeetingMode): string {
  return `Frases nuevas de la transcripción:\n${said(lines)}\n\nDevuelve las notas completas y actualizadas, con los ${COUNT[sectionsOf(mode).length]} títulos.`;
}

export class Notetaker {
  private readonly o: NotetakerOptions;
  private current: Session | null = null;
  /** Every session that can still report: the current one and the ones finishing their last pass. */
  private readonly sessions = new Set<Session>();
  private on = false;
  private paused = false;
  private timer: ReturnType<typeof setInterval> | null = null;

  /** What all passes have spent so far. Passes cancelled before the AI reported usage count as unmeasured. */
  readonly stats = { passes: 0, calls: 0, failed: 0, unmeasured: 0, usage: { ...NO_USAGE } as Usage };

  constructor(
    private brain: Brain | null,
    private readonly events: NotetakerEvents,
    options: Partial<NotetakerOptions> = {},
  ) {
    this.o = { ...NOTETAKER_DEFAULTS, ...options };
  }

  /** What the passes have cost so far, in USD (priced with the current brain). */
  get costUsd(): number {
    return this.brain ? costUsd(this.brain, this.stats.usage) : 0;
  }

  /** True while a pass is out. */
  get busy(): boolean {
    return [...this.sessions].some((s) => !!s.inFlight);
  }

  get isOn(): boolean {
    return this.on;
  }

  /** The notes of the meeting in progress. */
  get notes(): Notes | null {
    return this.current ? structuredClone(this.current.notes) : null;
  }

  /** Another key, or none: without a brain nothing is called. A pass in flight with the old key is cancelled. */
  setBrain(brain: Brain | null): void {
    this.cancelAll();
    this.brain = brain;
    this.check();
  }

  /** The switch «Anotador IA». Off: the pass in flight is cancelled, the lines waiting are dropped, and the lines said
   *  while it is off are never sent. What was noted stays. */
  setOn(on: boolean): void {
    if (on === this.on) return;
    this.on = on;
    if (!on) {
      this.cancelAll();
      for (const s of this.sessions) s.pending = [];
    } else if (this.current) {
      this.current.lastPassAt = this.o.now();
    }
    this.syncTimer();
  }

  /** A meeting starts: a new session, with the notes it may already have, in its mode. */
  start(meetingId: number, notes: Notes, context: NotesContext): void {
    if (this.current) this.kill(this.current);
    const s: Session = {
      meetingId,
      context,
      notes: structuredClone(notes),
      pending: [],
      noted: [],
      lastPassAt: this.o.now(),
      retryAt: 0,
      inFlight: null,
      abort: null,
      ending: false,
      dead: false,
    };
    this.current = s;
    this.sessions.add(s);
    this.paused = false;
    this.syncTimer();
  }

  /** The goal changed during the meeting, or the profile: the next pass already knows it. The mode stays. */
  setContext(context: Pick<NotesContext, 'profile' | 'goal'>): void {
    const s = this.current;
    if (s) s.context = { ...s.context, profile: context.profile, goal: context.goal };
  }

  /** The meeting's pause: no pass starts while it lasts (one already out finishes). */
  setPaused(p: boolean): void {
    this.paused = p;
    if (!p) this.check();
  }

  /** A new line of the meeting in progress. */
  add(line: NoteLine): void {
    const s = this.current;
    if (!s || !this.on || !line.text.trim()) return;
    s.pending.push(line);
    this.check();
  }

  /** Lines that left the transcript (an echo, a replaced bet): out, if they were not sent yet. */
  remove(ids: number[]): void {
    const s = this.current;
    if (s) s.pending = s.pending.filter((l) => !ids.includes(l.id));
  }

  /**
   * The meeting ends: one last pass with the lines still waiting (after the one in flight, if any). Resolves when it is
   * done, or after `capMs` at the latest; past that, the session goes on alone and reports its notes late, with its
   * own meeting.
   */
  finish(capMs: number): Promise<void> {
    const s = this.current;
    this.current = null;
    this.syncTimer();
    if (!s) return Promise.resolve();
    s.ending = true;
    const work = (async () => {
      // A pass for the lines still waiting, after the one in flight; at most twice, if they did not fit in one.
      for (let i = 0; i < 3 && !s.dead; i++) {
        if (s.inFlight) await s.inFlight;
        else if (this.on && this.brain && s.pending.length && !s.dead) await this.pass(s);
        else break;
      }
    })().finally(() => this.sessions.delete(s));
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cap = new Promise<void>((r) => (timer = setTimeout(r, capMs)));
    return Promise.race([work, cap]).finally(() => clearTimeout(timer));
  }

  /** Pista quits: everything in flight is cancelled and nothing more is reported. */
  stop(): void {
    for (const s of [...this.sessions]) this.kill(s);
    this.current = null;
    this.syncTimer();
  }

  /** Looks at the clock and the lines waiting: starts a pass when it is time. */
  check(): void {
    const s = this.current;
    if (!s || !this.on || this.paused || !this.brain || s.inFlight || !s.pending.length) return;
    const now = this.o.now();
    if (now < s.retryAt) return;
    if (s.pending.length >= this.o.everyLines || now - s.lastPassAt >= this.o.everyMs) void this.pass(s);
  }

  private pass(s: Session): Promise<void> {
    const brain = this.brain!;
    const batch = s.pending.slice(0, this.o.maxLinesPerPass);
    const abort = new AbortController();
    const t0 = this.o.now();
    s.lastPassAt = t0;
    s.abort = abort;
    this.stats.calls++;
    const run = async () => {
      let raw = '';
      try {
        const usage = await brain.stream(
          {
            system: notesSystemPrompt(s.context),
            history: notesHistory(s.notes, s.noted, s.context.mode),
            live: notesRequest(batch, s.context.mode),
            maxTokens: this.o.maxTokens,
            signal: abort.signal,
          },
          (delta) => (raw += delta),
        );
        this.count(usage);
        if (abort.signal.aborted || s.dead) return;
        const cut = usage.output >= this.o.maxTokens;
        const sections = sectionsOf(s.context.mode);
        const merged = mergeNotes(s.notes, raw, cut, sections);
        // The lines went in this pass: out of the queue, and the last ones stay as context.
        s.pending = s.pending.filter((l) => !batch.includes(l));
        s.noted = [...s.noted, ...batch].slice(-this.o.contextLines);
        this.stats.passes++;
        this.events.onPass?.({ meetingId: s.meetingId, lines: batch.length, ms: this.o.now() - t0, usage, cut });
        if (!merged) {
          this.stats.failed++;
          this.events.onProblem?.(
            Object.assign(new Error('La respuesta del anotador no traía ninguna sección.'), { raw }),
            s.meetingId,
          );
          return;
        }
        const text = formatNotes(merged, sections);
        if (text === formatNotes(s.notes, sections)) return;
        s.notes = merged;
        this.events.onNotes(s.meetingId, structuredClone(merged), text);
      } catch (error) {
        if (abort.signal.aborted || s.dead) {
          this.stats.unmeasured++;
          return;
        }
        this.stats.failed++;
        this.stats.unmeasured++;
        // The lines stay waiting; the next try waits its turn, or what the provider asked.
        const after = error instanceof BrainError && error.retryAfterS ? error.retryAfterS * 1000 : this.o.everyMs;
        s.retryAt = this.o.now() + after;
        this.events.onProblem?.(error instanceof Error ? error : new Error(String(error)), s.meetingId);
      } finally {
        if (s.abort === abort) s.abort = null;
      }
    };
    const p = run().finally(() => {
      if (s.inFlight === p) s.inFlight = null;
      // More lines may have come in while it was out.
      if (s === this.current) this.check();
    });
    s.inFlight = p;
    return p;
  }

  private count(usage: Usage): void {
    if (usage.input + usage.cachedInput + usage.cacheWrite === 0) this.stats.unmeasured++;
    else this.stats.usage = addUsage(this.stats.usage, usage);
  }

  private cancelAll(): void {
    for (const s of this.sessions) s.abort?.abort();
  }

  private kill(s: Session): void {
    s.dead = true;
    s.abort?.abort();
    this.sessions.delete(s);
  }

  private syncTimer(): void {
    const want = !!this.current && this.on && this.o.checkEveryMs > 0;
    if (want && !this.timer) {
      this.timer = setInterval(() => this.check(), this.o.checkEveryMs);
      this.timer.unref?.();
    } else if (!want && this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
