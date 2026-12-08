// Slow automatic gain for a channel. The laptop microphone delivers speech around -36 dBFS, too quiet for the
// detector and for Whisper. The level is learned only from frames that carry sound, and the gain never goes
// below 1 (it does not turn loud audio down) or above `maxGain`.
export class Agc {
  private level = 0;
  constructor(
    private readonly target = 0.08,
    private readonly maxGain = 12,
    private readonly floor = 0.004,
  ) {}

  get gain(): number {
    if (this.level <= 0) return 1;
    return Math.min(this.maxGain, Math.max(1, this.target / this.level));
  }

  process(frame: Float32Array): Float32Array {
    let s = 0;
    for (let i = 0; i < frame.length; i++) s += frame[i] * frame[i];
    const rms = Math.sqrt(s / frame.length);
    if (rms > this.floor) this.level = this.level === 0 ? rms : this.level + (rms - this.level) * 0.02;
    const g = this.gain;
    if (g === 1) return frame;
    const out = new Float32Array(frame.length);
    for (let i = 0; i < frame.length; i++) out[i] = Math.max(-1, Math.min(1, frame[i] * g));
    return out;
  }
}
