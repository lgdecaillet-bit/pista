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

export interface OverlayState {
  needsKey: boolean;
  paused: boolean;
  startedAt: number;
  speaking: Record<Speaker, boolean>;
  problem: string | null;
  /** Groq said its free limit is used up: the settings offer to change the key right there. */
  groqLimit: boolean;
  engine: string | null;
  brain: BrainStatus;
  brainProblem: string | null;
  /** The «Respuestas» switch: off, the brain is not asked and its card is not shown (entry 62). */
  answers: boolean;
}

/** The suggested answer on screen. */
export interface ShownAnswer {
  id: number;
  /** What "Ellos" had said when it was requested. */
  question: string;
  text: string;
  /** Text is still arriving. */
  writing: boolean;
  /** False while "Ellos" may still be talking: it may still change. */
  settled: boolean;
}

export type OverlayEvent =
  | { type: 'state'; state: OverlayState }
  | { type: 'line'; line: Line }
  | { type: 'remove'; ids: number[] }
  | { type: 'answer'; answer: ShownAnswer | null };

export type KeyResult = { ok: boolean; message?: string };

export interface OverlayApi {
  onEvent(cb: (e: OverlayEvent) => void): void;
  ready(): void;
  setKey(key: string): Promise<KeyResult>;
  setBrainKey(key: string): Promise<KeyResult>;
  skipBrain(): void;
  togglePause(): void;
  hide(): void;
  resize(height: number): void;
  openKeys(): void;
  openBrainKeys(): void;
  /** Turn the answers on or off. On, with the brain turned down for now, asks for its key again. */
  setAnswers(on: boolean): void;
  /** Put a text on the clipboard (the overlay window never takes focus, so it goes through the main process). */
  copy(text: string): void;
  /** Open the welcome again. */
  showWelcome(): void;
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

export interface EngineApi {
  config(): Promise<EngineConfig>;
  send(e: EngineEvent): void;
  onCommand(cb: (c: 'pause' | 'resume') => void): void;
}
