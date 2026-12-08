// AudioWorklet: takes the two channels (0 = my microphone after the echo gate, 1 = the call),
// brings each down to 16 kHz and posts 512-sample frames (32 ms) to the engine.
// It outputs silence; it is connected only so the graph keeps running.
const OUT_RATE = 16000;
const FRAME = 512;

class Channel {
  constructor(id, port) {
    this.id = id;
    this.port = port;
    this.step = sampleRate / OUT_RATE;
    this.acc = 0;
    this.sum = 0;
    this.n = 0;
    this.buf = new Float32Array(FRAME);
    this.fill = 0;
  }
  push(input) {
    for (let i = 0; i < input.length; i++) {
      this.sum += input[i];
      this.n++;
      this.acc += 1;
      if (this.acc >= this.step) {
        this.acc -= this.step;
        this.buf[this.fill++] = this.sum / this.n;
        this.sum = 0;
        this.n = 0;
        if (this.fill === FRAME) {
          this.port.postMessage({ ch: this.id, frame: this.buf }, [this.buf.buffer]);
          this.buf = new Float32Array(FRAME);
          this.fill = 0;
        }
      }
    }
  }
}

const mono = (inp) => {
  if (!inp || !inp.length) return null;
  if (inp.length === 1) return inp[0];
  const out = new Float32Array(inp[0].length);
  for (const c of inp) for (let i = 0; i < out.length; i++) out[i] += c[i] / inp.length;
  return out;
};

class Tap extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ch = [new Channel(0, this.port), new Channel(1, this.port)];
  }
  process(inputs) {
    for (let k = 0; k < 2; k++) {
      const m = mono(inputs[k]);
      // An unconnected or silent-ended input still has to advance time so both channels stay aligned.
      this.ch[k].push(m || new Float32Array(128));
    }
    return true;
  }
}

registerProcessor('tap', Tap);
