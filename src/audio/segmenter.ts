// Turns a stream of 32 ms frames plus their speech probability (Silero) into phrases.
// This is the part that failed in PATCH, so every rule lives here, in plain code with tests:
//  - a phrase starts on the first frame that is clearly speech, with a little audio from before it;
//  - it closes after `closeSilenceMs` of clear silence (a breath mid-sentence is shorter than that);
//  - past `softMaxMs` it closes at the first short pause, and at `hardMaxMs` no matter what,
//    so a monologue still reaches the screen in pieces;
//  - phrases with too little speech (a cough, a click) are dropped;
//  - with `betSilenceMs` set, a short pause already hands out the phrase as a bet ('bet'), so it can be
//    transcribed while we wait to see if the pause is the end. If they speak again before the phrase closes,
//    'resume' says the bet is off; the phrase then goes on and closes as usual with all its audio.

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
  /** Silence after which the phrase is handed out as a bet. 0 = no bets. */
  betSilenceMs: number;
}

/** The pause at which the "Ellos" channel bets that the phrase is over (entry 41 of the bitácora). */
export const BET_SILENCE_MS = 350;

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
  betSilenceMs: 0,
};

export interface Segment {
  /** Seconds since the stream started. */
  start: number;
  end: number;
  audio: Float32Array;
  reason: 'silence' | 'soft-max' | 'hard-max' | 'flush' | 'bet';
}

export type SegmenterEvent =
  | { type: 'start'; start: number }
  | { type: 'end'; segment: Segment }
  /** A pause long enough to bet on: the phrase so far. The phrase stays open. */
  | { type: 'bet'; segment: Segment }
  /** They spoke again after a bet: the bet is off. */
  | { type: 'resume' }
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
  private betOpen = false;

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
      if (this.betOpen) {
        this.betOpen = false;
        return { type: 'resume' };
      }
    } else if (prob < this.o.negative) {
      this.silence++;
    }

    const lengthMs = this.frames.length * this.frameMs;
    const silenceMs = this.silence * this.frameMs;
    if (silenceMs >= this.o.closeSilenceMs) return this.close('silence');
    if (lengthMs >= this.o.softMaxMs && silenceMs >= this.o.shortPauseMs) return this.close('soft-max');
    if (lengthMs >= this.o.hardMaxMs) return this.close('hard-max');
    if (this.o.betSilenceMs > 0 && !this.betOpen && silenceMs >= this.o.betSilenceMs && this.enoughSpeech()) {
      this.betOpen = true;
      return { type: 'bet', segment: this.segment('bet') };
    }
    return null;
  }

  /** Closes whatever is open (end of stream or pause). */
  flush(): SegmenterEvent | null {
    return this.active ? this.close('flush') : null;
  }

  /**
   * «Sugerir» (entry 80 of the bitácora): closes the phrase in progress so it is transcribed now, but only when it
   * already has enough speech. A phrase that just started stays open: closing it would drop its first words.
   */
  cut(): SegmenterEvent | null {
    return this.active && this.enoughSpeech() ? this.close('flush') : null;
  }

  /** A frame that was heard but not listened to (pause): time goes on, so the next phrases keep the meeting's clock. */
  skip(): void {
    this.index++;
  }

  /** A new meeting: the clock goes back to zero and whatever was open is dropped. */
  restart(): void {
    this.reset();
    this.index = 0;
  }

  reset(): void {
    this.active = false;
    this.frames = [];
    this.preRoll = [];
    this.silence = 0;
    this.speech = 0;
    this.betOpen = false;
  }

  private close(reason: Segment['reason']): SegmenterEvent {
    const enough = this.enoughSpeech();
    const segment = enough ? this.segment(reason) : null;
    this.reset();
    return segment ? { type: 'end', segment } : { type: 'discard' };
  }

  private enoughSpeech(): boolean {
    return this.speech * this.frameMs >= this.o.minSpeechMs;
  }

  /** The phrase so far, without the silence at the end beyond a short tail. */
  private segment(reason: Segment['reason']): Segment {
    const tailFrames = Math.round(this.o.tailMs / this.frameMs);
    const drop = Math.max(0, this.silence - tailFrames);
    const frames = this.frames.slice(0, this.frames.length - drop);
    const start = this.seconds(this.startIndex);
    const audio = new Float32Array(frames.length * this.o.frameSamples);
    frames.forEach((f, k) => audio.set(f, k * this.o.frameSamples));
    return { start, end: start + audio.length / this.o.sampleRate, audio, reason };
  }

  private seconds(frameIndex: number): number {
    return (frameIndex * this.o.frameSamples) / this.o.sampleRate;
  }
}
