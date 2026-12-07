// Candidato A: whisper.cpp nativo (@fugood/whisper.node) dentro de electron.exe.
//   ELECTRON_RUN_AS_NODE=1 electron stt/whisper-a.js <variante: vulkan|cuda|default> <modelo.bin>
const path = require('path');
const fs = require('fs');
const { initWhisper, initWhisperVad } = require('@fugood/whisper.node');
const { AUDIOS, frases, leerWav, recortar, wer, mediana, r2 } = require('./comun');

const variante = process.argv[2] || 'vulkan';
const modelo = process.argv[3];
const ms = (t0) => Number(process.hrtime.bigint() - t0) / 1e6;

(async () => {
  const out = { candidato: 'A whisper.cpp', variante, modelo: path.basename(modelo), electron: process.versions.electron };
  const vad = await initWhisperVad({ filePath: path.join(__dirname, 'models', 'ggml-silero-v6.2.0.bin') }, 'default');
  const vadOpts = { threshold: 0.5, minSpeechDurationMs: 250, minSilenceDurationMs: 500, speechPadMs: 100 };
  const seg = async (audio) => (await vad.detectSpeechData(audio, vadOpts)).map((s) => ({ t0: s.t0 / 100, t1: s.t1 / 100 }));

  let t = process.hrtime.bigint();
  const ctx = await initWhisper({ filePath: modelo, useGpu: variante !== 'default' }, variante);
  out.cargaMs = Math.round(ms(t));
  out.gpu = ctx.gpu; out.razonSinGpu = ctx.reasonNoGPU;

  const opts = { language: 'es', temperature: 0, maxThreads: 8 };
  const transcribir = async (audio) => {
    const t0 = process.hrtime.bigint();
    const { result } = await ctx.transcribeData(audio, opts).promise;
    return { texto: result.trim(), ms: Math.round(ms(t0)) };
  };

  // Calentamiento: la primera pasada compila/reserva en la GPU.
  const warm = leerWav(path.join(AUDIOS, 'frase01.wav'));
  out.calentamientoMs = (await transcribir(recortar(warm, await seg(warm)))).ms;

  out.frases = [];
  for (let i = 0; i < frases.length; i++) {
    const audio = leerWav(path.join(AUDIOS, `frase${String(i + 1).padStart(2, '0')}.wav`));
    const s = await seg(audio);
    const clip = recortar(audio, s);
    const r = await transcribir(clip);
    out.frases.push({ n: i + 1, segundosVoz: r2(clip.length / 16000), ms: r.ms, wer: r2(wer(frases[i], r.texto)), texto: r.texto });
  }
  out.medianaMs = mediana(out.frases.map((f) => f.ms));
  out.msPor5s = Math.round(mediana(out.frases.map((f) => f.ms * 5 / f.segundosVoz)));
  out.werMedio = r2(out.frases.reduce((a, f) => a + f.wer, 0) / out.frases.length);

  // Habla libre: el detector parte en frases y cada una se transcribe.
  const libre = leerWav(path.join(AUDIOS, 'libre.wav'));
  t = process.hrtime.bigint();
  const ls = await seg(libre);
  out.libre = { vadMs: Math.round(ms(t)), frases: [] };
  for (const s of ls) {
    const clip = libre.subarray(Math.floor(s.t0 * 16000), Math.ceil(s.t1 * 16000));
    const r = await transcribir(clip);
    out.libre.frases.push({ desde: r2(s.t0), hasta: r2(s.t1), ms: r.ms, texto: r.texto });
  }

  await ctx.release(); await vad.release();
  const file = path.join(__dirname, 'resultados', `a-${variante}-${path.basename(modelo, '.bin')}.json`);
  fs.writeFileSync(file, JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
})().catch((e) => { console.error('ERROR', e); process.exit(1); });
