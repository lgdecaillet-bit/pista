// AudioWorklet que copia sus entradas (0: llamada, 1: micrófono, 2: micrófono tras la compuerta)
// al hilo principal en trozos de ~100 ms, en mono. Su salida es silencio.
class Tap extends AudioWorkletProcessor {
  constructor() {
    super();
    this.n = 0;
    this.buf = [[], [], []];
  }
  process(inputs) {
    for (let k = 0; k < 3; k++) {
      const chans = inputs[k] || [];
      const len = chans[0]?.length || 128;
      const mono = new Float32Array(len);
      for (const ch of chans) for (let i = 0; i < len; i++) mono[i] += ch[i] / chans.length;
      this.buf[k].push(mono);
    }
    if (++this.n % 38 === 0) {
      this.port.postMessage(this.buf);
      this.buf = [[], [], []];
    }
    return true;
  }
}
registerProcessor('tap', Tap);
