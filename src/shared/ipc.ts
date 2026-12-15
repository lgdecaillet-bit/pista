// Messages between the main process, the hidden audio engine window and the overlay.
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
  | { type: 'ai-notes'; text: string; fresh: boolean };

export type KeyResult = { ok: boolean; message?: string };

export interface OverlayApi {
  onEvent(cb: (e: OverlayEvent) => void): void;
  ready(): void;
  setKey(key: string): Promise<KeyResult>;
  setBrainKey(key: string): Promise<KeyResult>;
  skipBrain(): void;
  /** ▶: with no meeting it starts one; during the meeting it pauses and resumes (entry 81). */
  togglePause(): void;
  /** «Terminar», already confirmed in the panel. */
  endMeeting(): void;
  hide(): void;
  resize(height: number): void;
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
