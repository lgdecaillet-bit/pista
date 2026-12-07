// Utilidades compartidas por los dos candidatos de Whisper.
const fs = require('fs');
const path = require('path');

const AUDIOS = path.join(__dirname, 'audios');
const frases = JSON.parse(fs.readFileSync(path.join(__dirname, 'frases.json'), 'utf8'));

function leerWav(file) {
  const b = fs.readFileSync(file);
  const n = (b.length - 44) / 2;
  const a = new Float32Array(n);
  for (let i = 0; i < n; i++) a[i] = b.readInt16LE(44 + i * 2) / 32768;
  return a;
}

// Recorta al tramo con voz (de la primera a la última detección) con 300 ms de margen.
function recortar(audio, segs, rate = 16000) {
  if (!segs.length) return audio;
  const pad = 0.3 * rate;
  const from = Math.max(0, Math.floor(segs[0].t0 * rate) - pad);
  const to = Math.min(audio.length, Math.ceil(segs[segs.length - 1].t1 * rate) + pad);
  return audio.subarray(from, to);
}

const UNIDADES = { cero: 0, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10,
  once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, veinte: 20, treinta: 30, cuarenta: 40, cincuenta: 50 };

function normalizar(t) {
  return t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9ñ ]+/g, ' ').split(/\s+/).filter(Boolean)
    .map((w) => (w in UNIDADES ? String(UNIDADES[w]) : w));
}

// Tasa de error por palabra (WER): ediciones mínimas / palabras de la referencia.
function wer(ref, hyp) {
  const r = normalizar(ref), h = normalizar(hyp);
  const d = Array.from({ length: r.length + 1 }, (_, i) => [i, ...Array(h.length).fill(0)]);
  for (let j = 1; j <= h.length; j++) d[0][j] = j;
  for (let i = 1; i <= r.length; i++)
    for (let j = 1; j <= h.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (r[i - 1] === h[j - 1] ? 0 : 1));
  return d[r.length][h.length] / r.length;
}

const mediana = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };
const r2 = (x) => Math.round(x * 100) / 100;

module.exports = { AUDIOS, frases, leerWav, recortar, wer, mediana, r2 };
