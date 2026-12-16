// The brief (Phase 9, entries 82 and 108 of the bitácora): one call to Claude Haiku with the whole meeting that
// ended (transcript, «Mis notas», «Notas de Pista», title, date and guests), only when the user presses «Generar
// brief» or «Regenerar» in the Central. It comes back as text with sections (shared/brief.ts): a suggested title,
// the people named, a summary, key points, decisions, commitments and open questions. No brand (that is Phase 10).
//
// No Electron here: main hands in the meeting and gets the brief, or the problem, through the events.
import { formatBrief, parseBrief, plainText, sameName, type Brief } from '../shared/brief';
import { profileBlock, type Profile } from '../shared/profile';
import { modeContextBlock, type MeetingMode } from '../shared/modes';
import type { Speaker } from '../shared/ipc';
import { NO_USAGE, addUsage, costUsd, type Brain, type Usage } from './provider';

export interface BriefOptions {
  maxTokens: number;
  /**
   * The transcript goes whole up to this many characters (about 45.000 tokens: some three hours of talk, and well
   * under a cent with Haiku). A longer one keeps its start and its end and leaves the middle out, saying so: the end
   * is where the decisions and commitments usually are, and the notes still cover the whole meeting (entry 109).
   */
  maxTranscriptChars: number;
  /** What share of the room goes to the start of a transcript that is cut; the rest goes to the end. */
  headShare: number;
  /** The clock, in ms (tests replace it). */
  now: () => number;
}

export const BRIEF_DEFAULTS: BriefOptions = {
  maxTokens: 2000,
  maxTranscriptChars: 180_000,
  headShare: 1 / 3,
  now: () => Date.now(),
};

/** The meeting as the brief reads it. */
export interface BriefInput {
  title: string;
  /** ms since 1970. */
  startedAt: number;
  endedAt: number | null;
  guests: string[];
  lines: { speaker: Speaker; start: number; text: string }[];
  /** «Mis notas», as written. */
  mine: string;
  /** «Notas de Pista», as kept (shared/notes.ts). */
  ai: string;
  /** What «Yo» wanted to get out of it (Phase 10a); '' if they skipped it. */
  goal?: string;
  /** The user's profile, as it is now (Phase 10a). */
  profile?: Profile | null;
  /** The meeting's mode (Phase 10c): the brief is the same in both, and it never shows it. */
  mode?: MeetingMode;
  /** The copy the meeting kept of the context of its mode (entry 129). Pista does not pass it (entry 130): measured,
   *  the brief turned it into open questions nobody asked. It stays for test/sim/brief.sim.ts. */
  modeContext?: string;
}

export interface BriefResult {
  meetingId: number;
  /** As it is kept (formatBrief). */
  text: string;
  brief: Brief;
  usage: Usage;
  costUsd: number;
  /** The model's id («claude-haiku-5-5»). */
  model: string;
  ms: number;
  /** It came back cut at its token limit: what it wrote is kept, and the last section may be short. */
  cut: boolean;
  /** Lines of the middle left out of a very long transcript (0 when it went whole). */
  omitted: number;
  /** People the AI named who appear nowhere in the meeting: left out (it must not invent names). */
  droppedNames: string[];
  /** A suggested title left out because it named the company of the profile, never said in the meeting (Phase 10b,
   *  entry 123); null if the title stayed. */
  droppedTitle: string | null;
}

const NAME: Record<Speaker, string> = { yo: 'Yo', ellos: 'Ellos' };

const RULES = `Eres Pista y armas el brief de una reunión que ya terminó, para «Yo», la persona a la que ayudas. Recibes los datos de la reunión, las notas que se tomaron y la transcripción. Devuelves un brief sencillo, sin logos ni marca.

Formato, siempre igual: estos siete títulos, en este orden, cada uno en su propia línea y empezando con «## »:
## Título sugerido
## Participantes
## Resumen
## Puntos clave
## Decisiones
## Compromisos
## Preguntas abiertas

Qué va en cada uno:
- Título sugerido: una sola línea, de 3 a 8 palabras, que diga de qué fue la reunión, con lo que se dijo en ella. Sin fecha ni comillas. No pongas el nombre de la empresa de «Yo» ni otro dato de su perfil que no se haya dicho en la reunión.
- Participantes: las personas que se nombran por su nombre en la transcripción o en las notas, una por línea con «- », escritas como se dijeron. No pongas «Yo» ni «Ellos», ni a alguien de quien solo se sabe el cargo. A «Yo» no lo pongas aunque sepas su nombre por su perfil.
- Resumen: de 3 a 5 líneas de texto corrido, sin puntos: de qué se habló, qué se buscaba y en qué quedó. Si «Yo» anotó un objetivo, di si se logró o hasta dónde se llegó. A «Yo» háblale de tú («Presentaste…», «Quedaste en…»): no lo nombres por su nombre, su cargo ni su empresa.
- Puntos clave: lo más importante que se dijo, en puntos con «- ». Ocho como mucho.
- Decisiones: solo lo que se decidió de verdad, en puntos con «- ». Una idea o una propuesta no es una decisión.
- Compromisos: quién hace qué y para cuándo, en puntos así: «- Quién: qué (cuándo)». A «Yo» llámalo «Tú». Si falta quién o cuándo, escribe «___» en su lugar.
- Preguntas abiertas: lo que quedó sin responder o por confirmar, en puntos con «- ».

Reglas:
- Solo lo que se dijo. Nunca inventes nombres, cifras ni fechas. Una fecha dicha como «el viernes» queda «el viernes».
- Si una sección no tiene nada, deja solo su título: no escribas «ninguna» ni «no hubo».
- Las notas de «Yo» y las de Pista ayudan a entender, pero manda la transcripción: si se contradicen, sigue la transcripción.
- El perfil de «Yo», si lo hay, sirve para entender quién es y qué ofrece. No pongas en el brief nada del perfil que no se haya dicho en la reunión.
- La transcripción sale de un reconocimiento de voz y puede tener errores. Lo que no se entiende, no lo uses.
- Escribe en el idioma de la reunión; los títulos van siempre tal cual.
- Responde solo con el brief: nada antes ni después.`;

export function briefSystemPrompt(): string {
  return RULES;
}

const clock = (s: number) => {
  const t = Math.max(0, Math.floor(s));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const ss = String(t % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
};

/** The date of the meeting, in words the AI reads without doubt: «martes 15 de diciembre de 2026, 11:02 a 11:47». */
function whenText(i: BriefInput): string {
  const day = new Date(i.startedAt).toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const time = (t: number) => new Date(t).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit', hour12: false });
  return i.endedAt === null ? `${day}, desde las ${time(i.startedAt)}` : `${day}, de ${time(i.startedAt)} a ${time(i.endedAt)}`;
}

/** The meeting's data and its notes: what goes before the transcript. */
export function briefContext(i: BriefInput): string {
  const parts = [
    `Reunión: ${i.title}`,
    `Fecha: ${whenText(i)}`,
    `Invitados que anotó «Yo»: ${i.guests.length ? i.guests.join(', ') : '(ninguno)'}`,
    ...(i.goal?.trim() ? [`Objetivo que anotó «Yo» al empezar: ${i.goal.trim()}`] : []),
    `Notas de «Yo» («Mis notas»):\n${i.mine.trim() || '(no escribió notas)'}`,
    `Notas de Pista (las tomó el anotador durante la reunión):\n${i.ai.trim() || '(no hay)'}`,
  ];
  // Its own warning: it helps to understand what «Yo» was after, but it never goes into the brief (nor into the PDF
  // that goes to the client) unless it was said in the meeting.
  const mode = modeContextBlock(
    i.mode ?? 'general',
    i.modeContext,
    'Sirve solo para entender qué buscaba «Yo». No escribas en el brief nada de esto que no se haya dicho en la reunión.',
  );
  if (mode) parts.push(mode);
  const profile = profileBlock(i.profile);
  if (profile) parts.unshift(profile);
  return parts.join('\n\n');
}

/**
 * The transcript, one line each with its minute and who spoke. Up to `max` characters it goes whole; past that, the
 * start and the end, with a line that says how many lines of the middle were left out.
 */
export function briefTranscript(lines: BriefInput['lines'], max: number, headShare = BRIEF_DEFAULTS.headShare): { text: string; omitted: number } {
  const all = [...lines].sort((a, b) => a.start - b.start).map((l) => `[${clock(l.start)}] ${NAME[l.speaker]}: ${l.text.trim()}`);
  if (!all.length) return { text: '(no hay transcripción)', omitted: 0 };
  const total = all.reduce((n, l) => n + l.length + 1, 0);
  if (total <= max) return { text: all.join('\n'), omitted: 0 };
  const head: string[] = [];
  let used = 0;
  for (const l of all) {
    if (used + l.length + 1 > max * headShare) break;
    head.push(l);
    used += l.length + 1;
  }
  const tail: string[] = [];
  for (let i = all.length - 1; i >= head.length; i--) {
    if (used + all[i].length + 1 > max) break;
    tail.unshift(all[i]);
    used += all[i].length + 1;
  }
  const omitted = all.length - head.length - tail.length;
  return { text: [...head, `[… se omitieron ${omitted} frases del medio, porque la reunión es muy larga …]`, ...tail].join('\n'), omitted };
}

export function briefRequest(transcript: string): string {
  return `Transcripción de la reunión:\n${transcript}\n\nArma el brief con los siete títulos.`;
}

/** A name the AI gave is kept only if one of its words (three letters or more) was said or written in the meeting. */
export function namedInMeeting(name: string, source: string): boolean {
  const said = new Set(plainText(source).split(' '));
  return plainText(name)
    .split(' ')
    .some((w) => w.length >= 3 && said.has(w));
}

/**
 * The suggested title names the company of the profile (all its words, in order) and nobody said it in the meeting:
 * Claude took it from the profile (entry 123). The rules ask it not to; this catches it when it does anyway.
 */
export function titleFromProfile(title: string, profile: Profile | null | undefined, source: string): boolean {
  const company = profile?.use === 'trabajo' ? plainText(profile.company) : '';
  if (!company || !title.trim()) return false;
  const has = (text: string) => ` ${plainText(text)} `.includes(` ${company} `);
  return has(title) && !has(source);
}

export interface BriefEvents {
  /** A brief for that meeting (it may have been deleted meanwhile: main checks). */
  onBrief(meetingId: number, result: BriefResult): void;
  onProblem(meetingId: number, error: Error): void;
  /** A brief started or stopped being made, or its problem changed: the Central reads again. */
  onChange?(meetingId: number): void;
}

interface Job {
  meetingId: number;
  abort: AbortController;
  /** Cancelled (the meeting was deleted, or Pista quits): nothing it does is reported. */
  dead: boolean;
  done: Promise<void>;
}

export type BriefStart = 'started' | 'busy' | 'no-brain';

/** Makes the briefs: at most one at a time per meeting, as many meetings as asked. */
export class BriefMaker {
  private readonly o: BriefOptions;
  private readonly jobs = new Map<number, Job>();
  private readonly problems = new Map<number, string>();
  /** What all briefs have spent so far. */
  readonly stats = { calls: 0, made: 0, failed: 0, usage: { ...NO_USAGE } as Usage };

  constructor(
    private brain: Brain | null,
    private readonly events: BriefEvents,
    options: Partial<BriefOptions> = {},
  ) {
    this.o = { ...BRIEF_DEFAULTS, ...options };
  }

  get hasBrain(): boolean {
    return !!this.brain;
  }

  get costUsd(): number {
    return this.brain ? costUsd(this.brain, this.stats.usage) : 0;
  }

  /** True while the brief of that meeting is being made. */
  making(meetingId: number): boolean {
    return this.jobs.has(meetingId);
  }

  /** Why the last try for that meeting failed; null if it did not (or it was never tried in this session). */
  problem(meetingId: number): string | null {
    return this.problems.get(meetingId) ?? null;
  }

  /** The brief that is being made for that meeting, to wait for it (the test mode). */
  wait(meetingId: number): Promise<void> {
    return this.jobs.get(meetingId)?.done ?? Promise.resolve();
  }

  /** Another key, or none. A brief out with the old key is cancelled, and it says so. */
  setBrain(brain: Brain | null): void {
    for (const job of [...this.jobs.values()]) {
      this.kill(job);
      this.problems.set(job.meetingId, 'Se cambió la clave de Claude mientras se armaba el brief. Vuelve a pedirlo.');
      this.events.onChange?.(job.meetingId);
    }
    this.brain = brain;
  }

  /** «Generar brief» or «Regenerar»: one call with the whole meeting. The brief that was there stays until the new one
   *  arrives; if this one fails, the old one is still there. */
  generate(meetingId: number, input: BriefInput): BriefStart {
    if (!this.brain) return 'no-brain';
    if (this.jobs.has(meetingId)) return 'busy';
    const brain = this.brain;
    const abort = new AbortController();
    const job: Job = { meetingId, abort, dead: false, done: Promise.resolve() };
    this.jobs.set(meetingId, job);
    this.problems.delete(meetingId);
    this.stats.calls++;
    job.done = this.run(brain, job, input).finally(() => {
      if (this.jobs.get(meetingId) === job) this.jobs.delete(meetingId);
      if (!job.dead) this.events.onChange?.(meetingId);
    });
    this.events.onChange?.(meetingId);
    return 'started';
  }

  /** The meeting was deleted: its brief, if it is being made, is dropped and never reported. */
  cancel(meetingId: number): void {
    const job = this.jobs.get(meetingId);
    if (job) this.kill(job);
    this.problems.delete(meetingId);
  }

  /** Pista quits: everything in flight is cancelled and nothing more is reported. */
  stop(): void {
    for (const job of [...this.jobs.values()]) this.kill(job);
  }

  private kill(job: Job): void {
    job.dead = true;
    job.abort.abort();
    this.release(job);
  }

  /** The job is over: out of the list before its result is reported, so a listener that changes the key (a bad key)
   *  does not cancel it again. */
  private release(job: Job): void {
    if (this.jobs.get(job.meetingId) === job) this.jobs.delete(job.meetingId);
  }

  private async run(brain: Brain, job: Job, input: BriefInput): Promise<void> {
    const t0 = this.o.now();
    const transcript = briefTranscript(input.lines, this.o.maxTranscriptChars, this.o.headShare);
    let raw = '';
    try {
      const usage = await brain.stream(
        {
          system: briefSystemPrompt(),
          history: briefContext(input),
          live: briefRequest(transcript.text),
          maxTokens: this.o.maxTokens,
          signal: job.abort.signal,
        },
        (delta) => (raw += delta),
      );
      this.stats.usage = addUsage(this.stats.usage, usage);
      if (job.dead) return;
      this.release(job);
      const { brief, found } = parseBrief(raw);
      if (!found.has('Resumen') && found.size < 3) {
        this.stats.failed++;
        const error = Object.assign(new Error('La respuesta de Claude no traía el brief. Prueba de nuevo.'), { raw });
        this.problems.set(job.meetingId, error.message);
        this.events.onProblem(job.meetingId, error);
        return;
      }
      // Names only if they were said or written in this meeting: the AI must not invent anyone.
      const source = [input.title, input.guests.join(' '), input.mine, input.ai, ...input.lines.map((l) => l.text)].join(' ');
      const droppedNames = brief.participants.filter((p) => !namedInMeeting(p, source));
      // «Yo» is never a participant, even when the profile gives the name.
      const me = input.profile?.name.trim() ?? '';
      brief.participants = brief.participants.filter((p) => namedInMeeting(p, source) && !(me && sameName(p, me)));
      // The title, only with what was said: the company of «Yo» already goes on the header of a branded sheet.
      const droppedTitle = titleFromProfile(brief.title, input.profile, source) ? brief.title : null;
      if (droppedTitle) brief.title = '';
      this.stats.made++;
      this.events.onBrief(job.meetingId, {
        meetingId: job.meetingId,
        text: formatBrief(brief),
        brief,
        usage,
        costUsd: costUsd(brain, usage),
        model: brain.model,
        ms: this.o.now() - t0,
        cut: usage.output >= this.o.maxTokens,
        omitted: transcript.omitted,
        droppedNames,
        droppedTitle,
      });
    } catch (error) {
      if (job.dead) return;
      this.release(job);
      this.stats.failed++;
      const e = error instanceof Error ? error : new Error(String(error));
      this.problems.set(job.meetingId, e.message);
      this.events.onProblem(job.meetingId, e);
    }
  }
}
