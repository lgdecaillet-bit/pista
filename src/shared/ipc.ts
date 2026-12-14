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

export interface OverlayState {
  needsKey: boolean;
  paused: boolean;
  startedAt: number;
  speaking: Record<Speaker, boolean>;
  problem: string | null;
  engine: string | null;
}

export type OverlayEvent = { type: 'state'; state: OverlayState } | { type: 'line'; line: Line } | { type: 'remove'; ids: number[] };

export interface OverlayApi {
  onEvent(cb: (e: OverlayEvent) => void): void;
  ready(): void;
  setKey(key: string): Promise<{ ok: boolean; message?: string }>;
  togglePause(): void;
  hide(): void;
  resize(height: number): void;
  openKeys(): void;
}

export interface EngineApi {
  config(): Promise<EngineConfig>;
  send(e: EngineEvent): void;
  onCommand(cb: (c: 'pause' | 'resume') => void): void;
}
