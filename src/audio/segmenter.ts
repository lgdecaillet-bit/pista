// Turns a stream of 32 ms frames plus their speech probability (Silero) into phrases.
// This is the part that failed in PATCH, so every rule lives here, in plain code with tests:
//  - a phrase starts on the first frame that is clearly speech, with a little audio from before it;
//  - it closes after `closeSilenceMs` of clear silence (a breath mid-sentence is shorter than that);
//  - past `softMaxMs` it closes at the first short pause, and at `hardMaxMs` no matter what,
//    so a monologue still reaches the screen in pieces;
//  - phrases with too little speech (a cough, a click) are dropped.

export interface SegmenterOptions {
  sampleRate: number;
  frameSamples: number;
  positive: number;
  negative: number;
  closeSilenceMs: number;
  softMaxMs: number;
  shortPauseMs: number;
  hardMaxMs: number;
  preRollMs: number;
  tailMs: number;
  minSpeechMs: number;
}

export const DEFAULT_SEGMENTER: SegmenterOptions = {
  sampleRate: 16000,
  frameSamples: 512,
  positive: 0.5,
  negative: 0.35,
  closeSilenceMs: 1000,
  softMaxMs: 15000,
  shortPauseMs: 250,
  hardMaxMs: 25000,
  preRollMs: 300,
  tailMs: 200,
  minSpeechMs: 400,
};

export interface Segment {
  /** Seconds since the stream started. */
  start: number;
  end: number;
  audio: Float32Array;
  reason: 'silence' | 'soft-max' | 'hard-max' | 'flush';
}

export type SegmenterEvent =
  | { type: 'start'; start: number }
  | { type: 'end'; segment: Segment }
  | { type: 'discard' };

export class Segmenter {
  private readonly o: SegmenterOptions;
  private readonly frameMs: number;
  private index = 0;
  private preRoll: Float32Array[] = [];
  private frames: Float32Array[] = [];
  private startIndex = 0;
  private active = false;
  private silence = 0;
  private speech = 0;

  constructor(options: Partial<SegmenterOptions> = {}) {
    this.o = { ...DEFAULT_SEGMENTER, ...options };
    this.frameMs = (this.o.frameSamples / this.o.sampleRate) * 1000;
  }

  get speaking(): boolean {
    return this.active;
  }

  push(frame: Float32Array, prob: number): SegmenterEvent | null {
    const i = this.index++;
    if (!this.active) {
      this.preRoll.push(frame);
      const keep = Math.max(1, Math.round(this.o.preRollMs / this.frameMs) + 1);
      if (this.preRoll.length > keep) this.preRoll.shift();
      if (prob < this.o.positive) return null;
      this.active = true;
      this.frames = this.preRoll;
      this.preRoll = [];
      this.startIndex = i - (this.frames.length - 1);
      this.speech = 1;
      this.silence = 0;
      return { type: 'start', start: this.seconds(this.startIndex) };
    }

    this.frames.push(frame);
    if (prob >= this.o.positive) {
      this.speech++;
      this.silence = 0;
    } else if (prob < this.o.negative) {
      this.silence++;
    }

    const lengthMs = this.frames.length * this.frameMs;
    const silenceMs = this.silence * this.frameMs;
    if (silenceMs >= this.o.closeSilenceMs) return this.close('silence');
    if (lengthMs >= this.o.softMaxMs && silenceMs >= this.o.shortPauseMs) return this.close('soft-max');
    if (lengthMs >= this.o.hardMaxMs) return this.close('hard-max');
    return null;
  }

  /** Closes whatever is open (end of stream or pause). */
  flush(): SegmenterEvent | null {
    return this.active ? this.close('flush') : null;
  }

  reset(): void {
    this.active = false;
    this.frames = [];
    this.preRoll = [];
    this.silence = 0;
    this.speech = 0;
  }

  private close(reason: Segment['reason']): SegmenterEvent {
    const tailFrames = Math.round(this.o.tailMs / this.frameMs);
    const drop = Math.max(0, this.silence - tailFrames);
    const frames = this.frames.slice(0, this.frames.length - drop);
    const enoughSpeech = this.speech * this.frameMs >= this.o.minSpeechMs;
    const start = this.seconds(this.startIndex);
    this.reset();
    if (!enoughSpeech) return { type: 'discard' };
    const audio = new Float32Array(frames.length * this.o.frameSamples);
    frames.forEach((f, k) => audio.set(f, k * this.o.frameSamples));
    return { type: 'end', segment: { start, end: start + audio.length / this.o.sampleRate, audio, reason } };
  }

  private seconds(frameIndex: number): number {
    return (frameIndex * this.o.frameSamples) / this.o.sampleRate;
  }
}
