// Alternativa Groq: el mismo Whisper (large-v3-turbo) en la nube, con la clave de cada usuario.
//   GROQ_API_KEY=... ELECTRON_RUN_AS_NODE=1 electron stt/groq.js
// La clave llega solo por variable de entorno; nunca se escribe ni se imprime.
const path = require('path');
const fs = require('fs');
const { initWhisperVad } = require('@fugood/whisper.node');
const { AUDIOS, frases, leerWav, recortar, wer, mediana, r2 } = require('./comun');

const URL = 'https://api.groq.com/openai/v1/audio/transcriptions';
const clave = process.env.GROQ_API_KEY;
if (!clave) { console.error('Falta GROQ_API_KEY'); process.exit(1); }

function wav(f32) {
  const b = Buffer.alloc(44 + f32.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + f32.length * 2, 4); b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(16000, 24);
  b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(f32.length * 2, 40);
  for (let i = 0; i < f32.length; i++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(f32[i] * 32767))), 44 + i * 2);
  return b;
}

let limites = null;
async function transcribir(audio) {
  for (;;) {
    const form = new FormData();
    form.append('file', new Blob([wav(audio)], { type: 'audio/wav' }), 'frase.wav');
    form.append('model', 'whisper-large-v3-turbo');
    form.append('language', 'es');
    form.append('response_format', 'json');
    form.append('temperature', '0');
    const t0 = performance.now();
    const r = await fetch(URL, { method: 'POST', headers: { Authorization: `Bearer ${clave}` }, body: form });
    const ms = Math.round(performance.now() - t0);
    limites = Object.fromEntries([...r.headers].filter(([k]) => k.startsWith('x-ratelimit')));
    if (r.status === 429) {
      const espera = Number(r.headers.get('retry-after') || 5);
      console.log(`429: espero ${espera} s`); await new Promise((res) => setTimeout(res, espera * 1000)); continue;
    }
    if (!r.ok) throw new Error(`Groq ${r.status}: ${(await r.text()).slice(0, 200)}`);
    return { texto: (await r.json()).text.trim(), ms };
  }
}

(async () => {
  const out = { candidato: 'Groq whisper-large-v3-turbo', electron: process.versions.electron };
  const vad = await initWhisperVad({ filePath: path.join(__dirname, 'models', 'ggml-silero-v6.2.0.bin') }, 'default');
  const vadOpts = { threshold: 0.5, minSpeechDurationMs: 250, minSilenceDurationMs: 500, speechPadMs: 100 };
  const seg = async (a) => (await vad.detectSpeechData(a, vadOpts)).map((s) => ({ t0: s.t0 / 100, t1: s.t1 / 100 }));

  const warm = leerWav(path.join(AUDIOS, 'frase01.wav'));
  out.primeraConexionMs = (await transcribir(recortar(warm, await seg(warm)))).ms;

  out.frases = [];
  for (let i = 0; i < frases.length; i++) {
    const a = leerWav(path.join(AUDIOS, `frase${String(i + 1).padStart(2, '0')}.wav`));
    const clip = recortar(a, await seg(a));
    const r = await transcribir(clip);
    out.frases.push({ n: i + 1, segundosVoz: r2(clip.length / 16000), ms: r.ms, wer: r2(wer(frases[i], r.texto)), ref: frases[i], texto: r.texto });
  }
  out.medianaMs = mediana(out.frases.map((f) => f.ms));
  out.maxMs = Math.max(...out.frases.map((f) => f.ms));
  out.werMedio = r2(out.frases.reduce((a, f) => a + f.wer, 0) / out.frases.length);

  const libre = leerWav(path.join(AUDIOS, 'libre.wav'));
  out.libre = { duracion: r2(libre.length / 16000), frases: [] };
  for (const s of await seg(libre)) {
    const clip = libre.subarray(Math.floor(s.t0 * 16000), Math.ceil(s.t1 * 16000));
    const r = await transcribir(clip);
    out.libre.frases.push({ desde: r2(s.t0), hasta: r2(s.t1), ms: r.ms, texto: r.texto });
  }
  const todo = await transcribir(libre);
  out.libre.deCorrido = todo;
  out.limites = limites;
  await vad.release();
  fs.writeFileSync(path.join(__dirname, 'resultados', 'groq.json'), JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
})().catch((e) => { console.error('ERROR', e.message); process.exit(1); });
