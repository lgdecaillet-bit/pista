// Hidden window that hears the meeting: my microphone ("yo") and the computer's audio ("ellos").
// Both go through the echo gate and the tap worklet, then through the voice detector, which cuts phrases
// and hands them to the main process for transcription. Nothing here talks to the internet.
import * as ort from 'onnxruntime-web/wasm';
import { Agc } from '../../audio/agc';
import { BET_SILENCE_MS, Segmenter } from '../../audio/segmenter';
import { SileroChannel, SileroSession } from '../../audio/silero';
import type { EngineApi, EngineEvent, Speaker } from '../../shared/ipc';

declare global {
  interface Window {
    engine: EngineApi;
  }
}

const api = window.engine;
const send = (e: EngineEvent) => api.send(e);
const SPEAKERS: Speaker[] = ['yo', 'ellos'];

interface ChannelState {
  speaker: Speaker;
  silero: SileroChannel;
  segmenter: Segmenter;
  agc: Agc;
  level: number;
}

async function main() {
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = new URL('./ort/', location.href).href;
  const model = new Uint8Array(await (await fetch('./models/silero_vad_v6.onnx')).arrayBuffer());
  const silero = await SileroSession.create(ort as never, model);
  const channels: ChannelState[] = SPEAKERS.map((speaker) => ({
    speaker,
    silero: silero.channel(),
    // Only "Ellos" bets on short pauses: it is the channel the answer depends on, and it keeps Groq under its limit.
    segmenter: new Segmenter(speaker === 'ellos' ? { betSilenceMs: BET_SILENCE_MS } : {}),
    agc: new Agc(),
    level: 0,
  }));

  const config = await api.config();
  const ctx = new AudioContext({ latencyHint: 'playback', sampleRate: 16000 });
  await ctx.audioWorklet.addModule('./worklets/compuerta-mic.js');
  await ctx.audioWorklet.addModule('./worklets/tap.js');
  const gate = new AudioWorkletNode(ctx, 'compuerta-mic', { numberOfInputs: 2, numberOfOutputs: 1, outputChannelCount: [1] });
  const tap = new AudioWorkletNode(ctx, 'tap', { numberOfInputs: 2, numberOfOutputs: 1, outputChannelCount: [1] });
  const mute = ctx.createGain();
  mute.gain.value = 0;
  gate.connect(tap, 0, 0);
  tap.connect(mute).connect(ctx.destination);

  let ellos: AudioNode, yo: AudioNode;
  if (config.testAudio) {
    const [y, e] = await Promise.all([config.testAudio.yo, config.testAudio.ellos].map((b) => ctx.decodeAudioData(b.slice().buffer)));
    const ys = ctx.createBufferSource(), es = ctx.createBufferSource();
    ys.buffer = y;
    es.buffer = e;
    yo = ys;
    ellos = es;
    let ended = 0;
    const done = () => { if (++ended === 2) setTimeout(() => finish(), 1500); };
    ys.onended = done;
    es.onended = done;
    const at = ctx.currentTime + 0.2;
    ys.start(at);
    es.start(at);
    send({ type: 'ready', mode: 'test' });
  } else {
    const display = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
    display.getVideoTracks().forEach((t) => t.stop());
    const callTrack = display.getAudioTracks()[0];
    if (!callTrack) throw new Error('No llegó el audio del computador.');
    const mic = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    });
    ellos = ctx.createMediaStreamSource(new MediaStream([callTrack]));
    yo = ctx.createMediaStreamSource(mic);
    send({ type: 'ready', mode: 'live', mic: mic.getAudioTracks()[0]?.label, call: callTrack.label });
  }
  ellos.connect(gate, 0, 0);
  yo.connect(gate, 0, 1);
  ellos.connect(tap, 0, 1);

  let paused = false;
  api.onCommand((c) => {
    if (c === 'flush') {
      // «Sugerir»: close the phrase in progress on both channels once the frames already heard are processed, so
      // its transcription starts now instead of after the silence that would close it. A phrase that just started
      // stays open (Segmenter.cut) and the reply says so.
      if (paused) return send({ type: 'flushed', open: [] });
      flushWanted.fill(true);
      void process(0);
      void process(1);
      return;
    }
    if (c === 'restart') {
      // A new meeting (entry 81): the phrases count their seconds from here.
      for (const ch of channels) {
        if (ch.segmenter.speaking) send({ type: 'speaking', speaker: ch.speaker, on: false });
        ch.segmenter.restart();
        ch.silero.reset();
      }
      return;
    }
    paused = c === 'pause';
    if (paused)
      for (const ch of channels) {
        if (ch.segmenter.speaking) send({ type: 'speaking', speaker: ch.speaker, on: false });
        ch.segmenter.reset();
        ch.silero.reset();
      }
  });

  // Frames are processed in order, one at a time per channel.
  const queues: Float32Array[][] = [[], []];
  const busy = [false, false];
  const flushWanted = [false, false];
  const process = async (k: number) => {
    if (busy[k]) return;
    busy[k] = true;
    const ch = channels[k];
    while (queues[k].length) {
      const raw = queues[k].shift()!;
      // In pause nothing is listened to, but the clock goes on, like the one of the bar.
      if (paused) {
        ch.segmenter.skip();
        continue;
      }
      let s = 0;
      for (let i = 0; i < raw.length; i++) s += raw[i] * raw[i];
      ch.level = Math.max(Math.sqrt(s / raw.length), ch.level * 0.9);
      const ev = ch.segmenter.push(raw, await ch.silero.prob(ch.agc.process(raw)));
      if (ev) handle(ch, ev);
    }
    if (flushWanted[k]) {
      flushWanted[k] = false;
      handle(ch, ch.segmenter.cut());
      if (!flushWanted.some(Boolean)) send({ type: 'flushed', open: channels.filter((c) => c.segmenter.speaking).map((c) => c.speaker) });
    }
    busy[k] = false;
  };
  const handle = (ch: ChannelState, ev: ReturnType<Segmenter['push']>) => {
    if (!ev) return;
    if (ev.type === 'start') send({ type: 'speaking', speaker: ch.speaker, on: true });
    else if (ev.type === 'bet') send({ type: 'bet', speaker: ch.speaker, start: ev.segment.start, end: ev.segment.end, audio: ev.segment.audio });
    else if (ev.type === 'resume') send({ type: 'resume', speaker: ch.speaker });
    else {
      send({ type: 'speaking', speaker: ch.speaker, on: false });
      if (ev.type === 'end') send({ type: 'segment', speaker: ch.speaker, start: ev.segment.start, end: ev.segment.end, audio: ev.segment.audio });
    }
  };
  tap.port.onmessage = (m: MessageEvent<{ ch: number; frame: Float32Array }>) => {
    queues[m.data.ch].push(m.data.frame);
    void process(m.data.ch);
  };

  // Often enough for the meters of the welcome window.
  setInterval(() => send({ type: 'levels', yo: channels[0].level, ellos: channels[1].level }), 150);

  const finish = async () => {
    while (queues.some((q) => q.length) || busy.some(Boolean)) await new Promise((r) => setTimeout(r, 50));
    for (const ch of channels) handle(ch, ch.segmenter.flush());
    send({ type: 'test-ended' });
  };
}

main().catch((e) => send({ type: 'error', message: String(e?.message ?? e) }));
