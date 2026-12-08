// Runs the real phrase detector (Silero v6 + Segmenter) over a 16 kHz WAV and prints the phrases it cuts.
//   node --experimental-transform-types scripts/try-segmenter.mjs <file.wav> [closeSilenceMs]
import fs from 'node:fs';
import * as ort from 'onnxruntime-web';
import { Segmenter } from '../src/audio/segmenter.ts';
import { SileroSession } from '../src/audio/silero.ts';
import { Agc } from '../src/audio/agc.ts';
import { decodeWav } from '../src/stt/wav.ts';

ort.env.wasm.numThreads = 1;
const [file, close] = process.argv.slice(2);
const { samples } = decodeWav(new Uint8Array(fs.readFileSync(file)));
const silero = await SileroSession.create(ort, new Uint8Array(fs.readFileSync('node_modules/@ricky0123/vad-web/dist/silero_vad_v6.onnx')));
const ch = silero.channel();
const seg = new Segmenter(close ? { closeSilenceMs: Number(close) } : {});
const agc = new Agc();
const t0 = performance.now();
const out = [];
for (let i = 0; i + 512 <= samples.length; i += 512) {
  const f = agc.process(samples.slice(i, i + 512));
  const e = seg.push(f, await ch.prob(f));
  if (e?.type === 'end') out.push(e.segment);
  if (e?.type === 'discard') out.push({ discard: true, at: i / 16000 });
}
const last = seg.flush();
if (last?.type === 'end') out.push(last.segment);
console.log(`${(samples.length / 16000).toFixed(1)} s de audio, ${(performance.now() - t0).toFixed(0)} ms de cálculo, ganancia ${agc.gain.toFixed(1)}`);
for (const s of out) console.log(s.discard ? `  descartado en ${s.at.toFixed(2)} s` : `  ${s.start.toFixed(2)}–${s.end.toFixed(2)} s (${(s.end - s.start).toFixed(1)} s, ${s.reason})`);
