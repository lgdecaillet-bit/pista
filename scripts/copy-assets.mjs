// Copies the voice detector model and the ONNX Runtime WebAssembly files next to the renderer.
// They come from npm packages, so they are not committed.
import fs from 'node:fs';
import path from 'node:path';

const pub = 'src/renderer/public';
const copies = [
  ['node_modules/@ricky0123/vad-web/dist/silero_vad_v6.onnx', 'models/silero_vad_v6.onnx'],
  ['node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm', 'ort/ort-wasm-simd-threaded.wasm'],
  ['node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs', 'ort/ort-wasm-simd-threaded.mjs'],
];
for (const [from, to] of copies) {
  const dest = path.join(pub, to);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(from, dest);
}
console.log(`assets: ${copies.length} archivos en ${pub}`);
