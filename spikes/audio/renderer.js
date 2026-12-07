const { ipcRenderer } = require('electron');
const fs = require('fs');
const path = require('path');

const q = new URLSearchParams(location.search);
const outDir = q.get('out');
const doPlay = q.get('play') === '1';
const doSpeak = q.get('speak') === '1';
const RATE = 48000;
const $ = (id) => document.getElementById(id);
const log = (s) => { $('log').textContent += s + '\n'; };
const estado = (s) => { $('estado').textContent = s; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const chunks = [[], [], []]; // llamada, micrófono, micrófono tras la compuerta
let samples = 0;
const marks = {};
const mark = (k) => { marks[k] = samples; };

function rms(arr, from, to) {
  let s = 0, n = 0;
  for (let i = from; i < to; i++) { s += arr[i] * arr[i]; n++; }
  return n ? Math.sqrt(s / n) : 0;
}
const db = (x) => (x > 0 ? 20 * Math.log10(x) : -Infinity);
const r2 = (x) => Math.round(x * 100) / 100;

function flat(list) {
  const out = new Float32Array(list.reduce((a, b) => a + b.length, 0));
  let o = 0;
  for (const b of list) { out.set(b, o); o += b.length; }
  return out;
}

function wav(file, data) {
  const buf = Buffer.alloc(44 + data.length * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + data.length * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(RATE, 24); buf.writeUInt32LE(RATE * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(data.length * 2, 40);
  for (let i = 0; i < data.length; i++) buf.writeInt16LE(Math.max(-1, Math.min(1, data[i])) * 32767 | 0, 44 + i * 2);
  fs.writeFileSync(path.join(outDir, file), buf);
}

// Energía en bloques de 20 ms donde la llamada suena (para medir eco solo cuando hay voz de Ellos).
function echoStats(tab, mic, gated, from, to) {
  const B = RATE / 50;
  let eMic = 0, eGated = 0, eTab = 0, blocks = 0;
  for (let i = from; i + B <= to; i += B) {
    if (rms(tab, i, i + B) < 0.003) continue;
    eTab += rms(tab, i, i + B) ** 2; eMic += rms(mic, i, i + B) ** 2; eGated += rms(gated, i, i + B) ** 2;
    blocks++;
  }
  if (!blocks) return { bloquesConVoz: 0 };
  return {
    bloquesConVoz: blocks,
    llamadaDb: r2(db(Math.sqrt(eTab / blocks))),
    micDb: r2(db(Math.sqrt(eMic / blocks))),
    compuertaDb: r2(db(Math.sqrt(eGated / blocks))),
    ecoQuitadoDb: r2(db(Math.sqrt(eMic / blocks)) - db(Math.sqrt(eGated / blocks))),
  };
}

async function main() {
  const result = { fecha: new Date().toISOString(), electron: process.versions.electron };
  try {
    estado('Pidiendo audio del computador…');
    const display = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
    const vt = display.getVideoTracks();
    const at = display.getAudioTracks();
    result.pistasAlPedir = { video: vt.length, audio: at.length, audioLabel: at[0]?.label };
    vt.forEach((t) => { t.stop(); display.removeTrack(t); });
    log(`pantalla: ${vt.length} video (soltado), ${at.length} audio`);
    if (!at.length) throw new Error('getDisplayMedia no devolvió pista de audio');

    estado('Pidiendo micrófono…');
    const mic = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
    });
    result.micLabel = mic.getAudioTracks()[0]?.label;
    log(`micrófono: ${result.micLabel}`);

    const ctx = new AudioContext({ sampleRate: RATE });
    await ctx.audioWorklet.addModule('compuerta-mic.js');
    await ctx.audioWorklet.addModule('tap.js');
    const tabSrc = ctx.createMediaStreamSource(new MediaStream(at));
    const micSrc = ctx.createMediaStreamSource(mic);
    const gate = new AudioWorkletNode(ctx, 'compuerta-mic', { numberOfInputs: 2, numberOfOutputs: 1, outputChannelCount: [1] });
    const tap = new AudioWorkletNode(ctx, 'tap', { numberOfInputs: 3, numberOfOutputs: 1, outputChannelCount: [1] });
    tabSrc.connect(gate, 0, 0); micSrc.connect(gate, 0, 1);
    tabSrc.connect(tap, 0, 0); micSrc.connect(tap, 0, 1); gate.connect(tap, 0, 2);
    tap.connect(ctx.destination); // la salida de tap es silencio: nada vuelve a los parlantes

    tap.port.onmessage = (e) => {
      e.data.forEach((list, k) => {
        chunks[k].push(...list);
        const last = list.length ? list[list.length - 1] : new Float32Array(1);
        $('m' + k).style.width = Math.min(100, Math.max(0, (db(rms(last, 0, last.length)) + 60) * 100 / 60)) + '%';
      });
      samples += e.data[0].reduce((a, b) => a + b.length, 0);
    };

    estado('Silencio de referencia (3 s)…');
    mark('inicio');
    await wait(3000);
    mark('finSilencio');

    if (doPlay) {
      estado('Ellos hablan por los parlantes (no hables)…');
      mark('inicioEllos');
      const t0 = performance.now();
      result.reproduccion = await ipcRenderer.invoke('play');
      result.reproduccionSegundos = r2((performance.now() - t0) / 1000);
      await wait(800); // cola del eco
      mark('finEllos');
    }

    if (doSpeak) {
      estado('HABLA AHORA: di una frase en voz alta (6 s)');
      mark('inicioYo');
      await wait(6000);
      mark('finYo');
    }

    await wait(300);
    result.pistaAudioTrasSoltarVideo = at[0].readyState;
    estado('Guardando…');
    ctx.close();
    display.getTracks().forEach((t) => t.stop());
    mic.getTracks().forEach((t) => t.stop());

    const [tab, micRaw, gated] = chunks.map(flat);
    result.segundosGrabados = r2(tab.length / RATE);
    result.silencio = {
      llamadaDb: r2(db(rms(tab, marks.inicio, marks.finSilencio))),
      micDb: r2(db(rms(micRaw, marks.inicio, marks.finSilencio))),
    };
    if (doPlay) result.eco = echoStats(tab, micRaw, gated, marks.inicioEllos, marks.finEllos);
    if (doSpeak) {
      result.vozPropia = {
        micDb: r2(db(rms(micRaw, marks.inicioYo, marks.finYo))),
        compuertaDb: r2(db(rms(gated, marks.inicioYo, marks.finYo))),
      };
    }
    wav('ellos.wav', tab); wav('yo.wav', micRaw); wav('yo-compuerta.wav', gated);
    result.ok = true;
  } catch (err) {
    result.ok = false;
    result.error = String(err && err.stack || err);
    log(result.error);
  }
  fs.writeFileSync(path.join(outDir, 'resultado.json'), JSON.stringify(result, null, 2));
  estado(result.ok ? 'Listo' : 'Error');
  log(JSON.stringify(result, null, 2));
  await wait(1500);
  ipcRenderer.send('done');
}

main();
