// Silero VAD v6 (2 MB, MIT) on onnxruntime-web: 512-sample frames at 16 kHz with 64 samples of context.
// One ONNX session is shared by both channels; each channel keeps its own recurrent state.
import type * as Ort from 'onnxruntime-web';

type OrtModule = typeof Ort;
const CONTEXT = 64;

export class SileroSession {
  private queue: Promise<unknown> = Promise.resolve();
  private constructor(readonly ort: OrtModule, readonly session: Ort.InferenceSession) {}

  static async create(ort: OrtModule, model: Uint8Array | string): Promise<SileroSession> {
    const session = await ort.InferenceSession.create(model as Uint8Array, { executionProviders: ['wasm'] });
    return new SileroSession(ort, session);
  }

  /** ONNX Runtime Web runs one inference at a time; calls are queued. */
  run(feeds: Record<string, Ort.Tensor>): Promise<Ort.InferenceSession.OnnxValueMapType> {
    const next = this.queue.then(() => this.session.run(feeds));
    this.queue = next.catch(() => undefined);
    return next;
  }

  channel(): SileroChannel {
    return new SileroChannel(this);
  }
}

export class SileroChannel {
  private state: Ort.Tensor;
  private context = new Float32Array(CONTEXT);
  private readonly sr: Ort.Tensor;

  constructor(private readonly s: SileroSession) {
    this.state = this.zero();
    this.sr = new s.ort.Tensor('int64', BigInt64Array.from([16000n]), []);
  }

  async prob(frame: Float32Array): Promise<number> {
    const input = new Float32Array(CONTEXT + frame.length);
    input.set(this.context, 0);
    input.set(frame, CONTEXT);
    this.context = frame.slice(-CONTEXT);
    const out = await this.s.run({
      input: new this.s.ort.Tensor('float32', input, [1, input.length]),
      state: this.state,
      sr: this.sr,
    });
    this.state = out.stateN as Ort.Tensor;
    return (out.output as Ort.Tensor).data[0] as number;
  }

  reset(): void {
    this.state = this.zero();
    this.context = new Float32Array(CONTEXT);
  }

  private zero(): Ort.Tensor {
    return new this.s.ort.Tensor('float32', new Float32Array(2 * 128), [2, 1, 128]);
  }
}
