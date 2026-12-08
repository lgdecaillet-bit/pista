// Builds a two-channel test conversation from recorded phrases (16 kHz mono WAV):
//   test/fixtures/yo.wav     my microphone, with a little of the call leaking in (no headphones)
//   test/fixtures/ellos.wav  the computer's audio
//   test/fixtures/guion.json who says what and when
// The voices are personal, so the WAV files stay out of git.
//   node scripts/make-fixtures.mjs [folder with frase01..08.wav and libre.wav]
import fs from 'node:fs';
import path from 'node:path';

const src = process.argv[2] ?? 'spikes/stt/audios';
const frases = JSON.parse(fs.readFileSync('spikes/stt/frases.json', 'utf8'));
const RATE = 16000;
const ECHO = 0.06; // ~-24 dB of the call reaching the microphone through the speakers
const ECHO_DELAY = Math.round(0.04 * RATE);

const read = (f) => {
  const b = fs.readFileSync(path.join(src, f));
  const out = new Float32Array((b.length - 44) / 2);
  for (let i = 0; i < out.length; i++) out[i] = b.readInt16LE(44 + i * 2) / 32768;
  return out;
};
const write = (f, a) => {
  const b = Buffer.alloc(44 + a.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + a.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 2, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(a.length * 2, 40);
  for (let i = 0; i < a.length; i++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(a[i] * 32767))), 44 + i * 2);
  fs.writeFileSync(f, b);
};

// Turns: who speaks each recorded phrase. The free speech goes to "ellos" at the end.
const turns = [['yo', 1], ['ellos', 2], ['yo', 3], ['ellos', 4], ['ellos', 5], ['yo', 6], ['ellos', 7], ['yo', 8]];
const clips = turns.map(([who, n]) => ({ who, n, audio: read(`frase${String(n).padStart(2, '0')}.wav`), ref: frases[n - 1] }));
clips.push({ who: 'ellos', n: 'libre', audio: read('libre.wav'), ref: null });

const GAP = Math.round(0.6 * RATE);
let t = RATE; // 1 s of silence first
const guion = [];
for (const c of clips) { c.at = t; guion.push({ quien: c.who, desde: +(t / RATE).toFixed(2), hasta: +((t + c.audio.length) / RATE).toFixed(2), frase: c.n, texto: c.ref }); t += c.audio.length + GAP; }
const total = t + RATE;
const yo = new Float32Array(total), ellos = new Float32Array(total);
for (const c of clips) (c.who === 'yo' ? yo : ellos).set(c.audio, c.at);
for (let i = 0; i + ECHO_DELAY < total; i++) yo[i + ECHO_DELAY] += ECHO * ellos[i];

fs.mkdirSync('test/fixtures', { recursive: true });
write('test/fixtures/yo.wav', yo);
write('test/fixtures/ellos.wav', ellos);
fs.writeFileSync('test/fixtures/guion.json', JSON.stringify(guion, null, 2));
console.log(`${(total / RATE).toFixed(1)} s, ${clips.length} turnos → test/fixtures`);
