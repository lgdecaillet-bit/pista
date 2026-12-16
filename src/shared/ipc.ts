// Messages between the main process, the hidden audio engine window and the overlay.
import type { Brand, BrandFont } from './brand';
import type { Profile } from './profile';
import type { MeetingMode, ModeContexts } from './modes';
export type Speaker = 'yo' | 'ellos';

export interface EngineConfig {
  /** Test mode: two WAV files played instead of the microphone and the call. */
  testAudio?: { yo: Uint8Array; ellos: Uint8Array };
}

export type EngineEvent =
  | { type: 'ready'; mode: 'live' | 'test'; mic?: string; call?: string }
  | { type: 'speaking'; speaker: Speaker; on: boolean }
  | { type: 'segment'; speaker: Speaker; start: number; end: number; audio: Float32Array }
  /** A short pause: the phrase so far, sent ahead in case the pause is the end. */
  | { type: 'bet'; speaker: Speaker; start: number; end: number; audio: Float32Array }
  /** They spoke again after a bet. */
  | { type: 'resume'; speaker: Speaker }
  | { type: 'levels'; yo: number; ellos: number }
  | { type: 'test-ended' }
  /** The phrases in progress were closed, as the 'flush' command asked (each one already went as 'segment').
   *  `open`: channels whose phrase had just started and stays open, not to lose its first words. */
  | { type: 'flushed'; open: Speaker[] }
  | { type: 'error'; message: string };

export interface Line {
  id: number;
  speaker: Speaker;
  start: number;
  end: number;
  text: string;
  ms: number;
}

/** The brain that suggests what to say: ready, waiting for its key, or turned down by the user for this session. */
export type BrainStatus = 'ready' | 'needs-key' | 'skipped';

/** The meeting in progress (entry 81): it starts with ▶ and ends with «Terminar». */
export interface MeetingNow {
  id: number;
  title: string;
  /** ms since 1970: the clock of the bar counts from here. */
  startedAt: number;
  /** What «Yo» wants to get out of it (Phase 10a); '' if they skipped it. */
  goal: string;
  /** Its mode (Phase 10c), chosen on the card of ▶; it does not change during the meeting. */
  mode: MeetingMode;
  /** The copy of the context of its mode it started with (entry 129): Sugerir and the note-taker read this one, not
   *  modos.json. '' if none. */
  modeContext: string;
}

/** The meeting that just ended, for the «Reunión guardada» card. */
export interface SavedMeeting extends MeetingNow {
  endedAt: number;
  lines: number;
  suggestions: number;
  /** Notes with something written (mine, Pista's, or both). */
  notes: number;
}

export interface OverlayState {
  needsKey: boolean;
  /** null: no meeting, Pista neither hears nor sends anything. */
  meeting: MeetingNow | null;
  /** The meeting is paused: nothing is heard, but it goes on. */
  paused: boolean;
  /** «Terminar» was confirmed and the last phrase is being saved. */
  ending: boolean;
  /** The last meeting that ended, until the next one starts. */
  saved: SavedMeeting | null;
  /** The meetings could not be saved on this computer, in words for the user. */
  storeProblem: string | null;
  speaking: Record<Speaker, boolean>;
  problem: string | null;
  /** Groq said its free limit is used up: the settings offer to change the key right there. */
  groqLimit: boolean;
  engine: string | null;
  brain: BrainStatus;
  brainProblem: string | null;
  /** «Sugerir» was pressed without the brain's key: the overlay shows the key card (entry 80). */
  askKey: boolean;
  /** The switch «Anotador IA» (Phase 7): remembered for the next meetings, off the first time (entry 96). */
  annotator: boolean;
  /** The last pass of the note-taker failed, in words for the user; null when it did not. */
  notesProblem: string | null;
  /** The module the settings open on: the last one used (Phase 8). */
  module: SettingsModule;
}

/** The modules of the settings that the sphere opens (entries 82, 119 and 129): the meetings, the profile, the modes,
 *  and the keys with the rest. */
export type SettingsModule = 'central' | 'perfil' | 'modos' | 'conexiones';
export type KeyName = 'groq' | 'anthropic';

/** A meeting in the list of the Central (Phase 8). */
export interface MeetingSummary {
  id: number;
  title: string;
  /** ms since 1970. */
  startedAt: number;
  /** null while it is in progress. */
  endedAt: number | null;
  guests: string[];
  /** Its mode (Phase 10c); the old meetings are of Consultoría. */
  mode: MeetingMode;
  lines: number;
  suggestions: number;
  /** Notes with something written: mine, Pista's, or both. */
  notes: number;
  /** It is the meeting in progress. */
  live: boolean;
  /** Searching: the line where the words were found, with them between «[» and «]». null when the title or a guest
   *  matched, or with no search. */
  hit: string | null;
}

/** A meeting opened in the Central, with everything kept in it: the lists instead of their counts. */
export interface MeetingDetail extends Omit<MeetingSummary, 'lines' | 'suggestions'> {
  transcript: { id: number; speaker: Speaker; start: number; text: string }[];
  suggestions: { id: number; at: number; question: string; text: string; model: string | null }[];
  /** What «Yo» wanted to get out of it (Phase 10a); '' if none. */
  goal: string;
  /** «Mis notas» ('' if none). */
  mine: string;
  /** «Notas de Pista», as kept (shared/notes.ts); '' if none. */
  ai: string;
  /** The last brief made for it (Phase 9), as kept (shared/brief.ts); null if none yet. */
  brief: { text: string; model: string | null; costUsd: number; at: number } | null;
  /** What main knows of the brief right now: it is being made, the last try failed, or there is no key of Claude. */
  briefWork: { making: boolean; problem: string | null; needsKey: boolean };
}

/** What may change of a meeting from the Central. */
export interface MeetingPatch {
  title?: string;
  guests?: string[];
  goal?: string;
}

export type CentralResult = { ok: true } | { ok: false; message: string };
export type ExportResult = { ok: true; file: string; name: string; folder: string } | { ok: false; message: string };

/** The handlers of the Central, through window.overlay (main calls src/store/central.ts). */
export interface CentralApi {
  list(): Promise<MeetingSummary[]>;
  search(text: string): Promise<MeetingSummary[]>;
  get(id: number): Promise<MeetingDetail | null>;
  update(id: number, patch: MeetingPatch): Promise<CentralResult>;
  delete(id: number): Promise<CentralResult>;
  /** Writes the meeting as .md in the Downloads folder, without a dialog (a dialog would show in a shared screen). */
  export(id: number): Promise<ExportResult>;
  /** «Exportar PDF» (Phase 10b): the sheet of the brief, with the brand, as a PDF in Downloads. Nothing is sent. */
  exportPdf(id: number): Promise<ExportResult>;
  /** «Generar brief» or «Regenerar» (entry 108): only now does the meeting go to Claude. ok means it started; the brief
   *  arrives later, with `central-changed`. */
  brief(id: number): Promise<CentralResult>;
}

/** What «Sugerir» produced (entry 80 of the bitácora). */
export interface Suggestion {
  id: number;
  /** What "Ellos" asked, in a few words: null while it is still being thought, '' when they asked nothing. */
  question: string | null;
  /** What to say: the first line, then up to two supports starting with «- ». */
  text: string;
  /** Still being thought or written. */
  writing: boolean;
  /** When «Sugerir» was pressed (ms since 1970). */
  at: number;
  /** How long after the press the answer started to show, in ms; null until it does. */
  ms: number | null;
  /** The model that wrote it, by its name for people («Claude Haiku 5.5»). */
  model: string;
  /** The parts of the profile it seems to have used, for «Usó tu perfil: …» (Phase 10a); absent or [] if none. */
  fromProfile?: string[];
  /** Why it failed, in words for the user; null when it did not. */
  error: string | null;
}

export type OverlayEvent =
  | { type: 'state'; state: OverlayState }
  | { type: 'line'; line: Line }
  | { type: 'remove'; ids: number[] }
  /** One suggestion changed. */
  | { type: 'suggestion'; suggestion: Suggestion }
  /** The suggestions of the meeting, oldest first, to go through them with ‹ ›. */
  | { type: 'suggestions'; list: Suggestion[] }
  /** «Sugerir» was pressed: show the live view with the suggestion card. */
  | { type: 'open-live' }
  /** «Sugerir» was pressed with no meeting: say that ▶ comes first (entry 93). */
  | { type: 'need-meeting' }
  /** A meeting started or ended: the transcript and the suggestions start empty. */
  | { type: 'reset' }
  /** «Mis notas» to show: on opening, and empty when a meeting ends (they stay with it). */
  | { type: 'my-notes'; text: string }
  /** «Notas de Pista» of the meeting in progress, as kept (see shared/notes.ts); '' with no meeting. `fresh`: the
   *  note-taker just wrote them, so the tab shows its dot if nobody is looking at it. */
  | { type: 'ai-notes'; text: string; fresh: boolean }
  /** Something saved changed (a line, a suggestion, notes, a title, a meeting started, ended or deleted): the Central,
   *  if open, reads again. */
  | { type: 'central-changed' }
  /** Open the settings (the tray's «Abrir la Central», the test mode): on a module, a meeting or a key. */
  | { type: 'open-settings'; module?: SettingsModule; meetingId?: number; key?: KeyName }
  /** Ctrl+Alt+M or the tray with no meeting: the card «¿Qué quieres lograr?» (entry 116). If it is already open, the
   *  meeting starts with what is written. */
  | { type: 'ask-goal' }
  /** The profile changed (a summary arrived, or failed): the module Perfil reads again. */
  | { type: 'profile-changed' }
  | { type: 'close-settings' };

export type KeyResult = { ok: boolean; message?: string };

/** The profile as the module Perfil shows it (Phase 10a). */
export interface ProfileView {
  profile: Profile;
  /** Documents being summarized right now. */
  busy: string[];
  /** Why the last «Resumir» of a document failed, by its id. */
  problems: Record<string, string>;
  /** There is a key of Claude: «Resumir» works. */
  hasBrain: boolean;
  /** The brand of the briefs (Phase 10b), without the logo's bytes (those come with logo()). */
  brand: Brand;
}

export type ProfileResult = { ok: true } | { ok: false; message: string };

/** The handlers of the module Modos (Phase 10c), through window.overlay. */
export interface ModesApi {
  /** The context of each mode. */
  get(): Promise<ModeContexts>;
  /** A context, saved as typed (cut at 2.000 characters); the renderer waits a moment after the last key. */
  setContext(mode: MeetingMode, text: string): Promise<ProfileResult>;
  /** «Borrar contexto»: the mode stays as it comes. */
  clear(mode: MeetingMode): Promise<ProfileResult>;
}

/** The handlers of the module Perfil, through window.overlay. */
export interface ProfileApi {
  get(): Promise<ProfileView>;
  /** «Tú»: saved as typed (main keeps it ~instantly; the renderer waits a moment after the last key). */
  save(fields: Omit<Profile, 'docs'>): Promise<ProfileResult>;
  /** A file dropped or chosen: its bytes. A short .txt or .md is used as it is; the rest waits for «Resumir». */
  addDoc(name: string, data: Uint8Array): Promise<ProfileResult>;
  /** «Resumir» or «Volver a resumir»: Claude reads the file once. ok means it started; profile-changed says when it
   *  is done. */
  summarize(id: string): Promise<ProfileResult>;
  /** The summary, fixed by the user. */
  setSummary(id: string, text: string): Promise<ProfileResult>;
  removeDoc(id: string): Promise<ProfileResult>;
  /** «Borrar mi perfil», already confirmed: the brand and its logo go too. */
  clear(): Promise<ProfileResult>;
  /** Marca (Phase 10b): the colors and the font. */
  setBrand(patch: { main?: string; accent?: string; font?: BrandFont }): Promise<ProfileResult>;
  /** A logo dropped or chosen: its bytes; main checks that it is a PNG or an SVG. */
  setLogo(name: string, data: Uint8Array): Promise<ProfileResult>;
  /** «Quitar logo». */
  removeLogo(): Promise<ProfileResult>;
  /** The logo as a data: URL, to show it with <img>; null if there is none. */
  logo(): Promise<string | null>;
}

export interface OverlayApi {
  onEvent(cb: (e: OverlayEvent) => void): void;
  ready(): void;
  setKey(key: string): Promise<KeyResult>;
  setBrainKey(key: string): Promise<KeyResult>;
  skipBrain(): void;
  /** ▶ during the meeting: pauses and resumes (entry 81). With no meeting, the card «¿Qué quieres lograr?» shows
   *  first, and «Empezar» calls startMeeting. */
  togglePause(): void;
  /** «Empezar» on the card (Phase 10a): the meeting starts with its goal ('' to skip it) and the mode chosen on the
   *  card (Phase 10c). */
  startMeeting(goal: string, mode: MeetingMode): void;
  /** The goal changed during the meeting («Cambiar»). */
  setGoal(goal: string): void;
  profile: ProfileApi;
  modes: ModesApi;
  /** «Terminar», already confirmed in the panel. */
  endMeeting(): void;
  hide(): void;
  /** The size the content needs. The width grows with the settings open; main keeps it on the screen. */
  resize(size: { width: number; height: number }): void;
  /** The settings moved to this module: they open on it next time. */
  setModule(m: SettingsModule): void;
  central: CentralApi;
  openKeys(): void;
  openBrainKeys(): void;
  /** «Sugerir»: what to say now, thought at this moment (entry 80). */
  suggest(): void;
  /** Put a text on the clipboard (the overlay window never takes focus, so it goes through the main process). */
  copy(text: string): void;
  /** Open the welcome again. */
  showWelcome(): void;
  /** «Mis notas» changed: main keeps them at once (for «Sugerir») and saves them ~500 ms after the last change. */
  setNotes(text: string): void;
  /** The switch «Anotador IA». */
  setAnnotator(on: boolean): void;
}

/** What the welcome window needs to guide the first launch (entry 60 of the bitácora). */
export interface WelcomeState {
  /** The transcription key is saved. */
  groq: boolean;
  brain: BrainStatus;
  /** Which microphone and computer audio are being heard, once the audio started. */
  engine: string | null;
  /** An audio problem, in words for the user. */
  problem: string | null;
  /** The voice detector hears someone on that channel. */
  speaking: Record<Speaker, boolean>;
  /** Loudness of each channel (RMS, 0 to 1), for the meters. */
  levels: Record<Speaker, number>;
}

export type WelcomePage = 'groq-keys' | 'anthropic-keys' | 'anthropic-billing';

export interface WelcomeApi {
  onState(cb: (s: WelcomeState) => void): void;
  ready(): void;
  setKey(key: string): Promise<KeyResult>;
  setBrainKey(key: string): Promise<KeyResult>;
  skipBrain(): void;
  open(page: WelcomePage): void;
  /** The user finished (or closed) the welcome: the overlay takes over. */
  done(): void;
}

/** 'restart': a meeting starts, the phrases count their seconds from zero (entry 81). */
export type EngineCommand = 'pause' | 'resume' | 'flush' | 'restart';

export interface EngineApi {
  config(): Promise<EngineConfig>;
  send(e: EngineEvent): void;
  /** 'flush' closes the phrases in progress, so they are transcribed now (for «Sugerir»). */
  onCommand(cb: (c: EngineCommand) => void): void;
}
