// Candidato B: Whisper con WebGPU dentro de Electron (transformers.js + onnxruntime-web, sin binarios nativos).
//   electron stt/whisper-b/main.js [--model=onnx-community/whisper-large-v3-turbo]
// El detector de voz (Silero, @fugood/whisper.node en CPU) corre aquí; Whisper corre en la ventana con WebGPU.
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const { initWhisperVad } = require('@fugood/whisper.node');
const { AUDIOS, frases, leerWav, recortar } = require('../comun');

app.commandLine.appendSwitch('force_high_performance_gpu');
const arg = (k) => process.argv.find((a) => a.startsWith(k + '='))?.slice(k.length + 1);
const model = arg('--model') || 'onnx-community/whisper-large-v3-turbo';

async function prepararClips() {
  const vad = await initWhisperVad({ filePath: path.join(__dirname, '..', 'models', 'ggml-silero-v6.2.0.bin') }, 'default');
  const opts = { threshold: 0.5, minSpeechDurationMs: 250, minSilenceDurationMs: 500, speechPadMs: 100 };
  const seg = async (a) => (await vad.detectSpeechData(a, opts)).map((s) => ({ t0: s.t0 / 100, t1: s.t1 / 100 }));
  const clips = [];
  for (let i = 0; i < frases.length; i++) {
    const a = leerWav(path.join(AUDIOS, `frase${String(i + 1).padStart(2, '0')}.wav`));
    clips.push({ n: i + 1, ref: frases[i], audio: Array.from(recortar(a, await seg(a))) });
  }
  const libre = leerWav(path.join(AUDIOS, 'libre.wav'));
  const libreClips = (await seg(libre)).map((s) => ({ desde: s.t0, hasta: s.t1,
    audio: Array.from(libre.subarray(Math.floor(s.t0 * 16000), Math.ceil(s.t1 * 16000))) }));
  await vad.release();
  return { clips, libreClips };
}

app.whenReady().then(async () => {
  const datos = await prepararClips();
  ipcMain.handle('datos', () => ({ model, ...datos }));
  ipcMain.on('resultado', (_e, out) => {
    const file = path.join(__dirname, '..', 'resultados', `b-webgpu-${model.split('/').pop()}.json`);
    fs.writeFileSync(file, JSON.stringify(out, null, 2));
    console.log(JSON.stringify(out, null, 2));
    app.quit();
  });
  ipcMain.on('log', (_e, s) => console.log(s));
  const win = new BrowserWindow({ width: 900, height: 600, title: 'Merlin: Whisper B',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false } });
  win.loadFile(path.join(__dirname, 'index.html'));
});
