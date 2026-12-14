// Merlin, main process: windows, shortcuts, audio permissions and transcription with Groq.
//   --test-audio=<folder>  plays <folder>/yo.wav and <folder>/ellos.wav instead of the microphone and the call
//   --exit-after-test      prints a summary and quits when the test audio ends
//   --capturable           development only: lets screenshots see the overlay (for documentation)
import { app, BrowserWindow, desktopCapturer, globalShortcut, ipcMain, screen, session, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { BET_SILENCE_MS } from '../audio/segmenter';
import { Bets } from '../stt/bets';
import { echoesOf, isEcho } from '../stt/dedupe';
import { cleanTranscript } from '../stt/filters';
import { checkGroqKey, GroqError, transcribeGroq } from '../stt/groq';
import { words } from '../stt/text';
import { Transcriber } from '../stt/transcriber';
import type { EngineConfig, EngineEvent, Line, OverlayEvent, OverlayState } from '../shared/ipc';
import { readGroqKey, saveGroqKey } from './secrets';
import { fadeIn, makeStealth, STEALTH_OPTIONS } from './stealth';

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const testDir = arg('test-audio');
const exitAfterTest = process.argv.includes('--exit-after-test');
const capturable = process.argv.includes('--capturable') && !app.isPackaged;
const log = (...a: unknown[]) => console.log('[merlin]', ...a);

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
if (!app.requestSingleInstanceLock()) app.quit();

let overlay: BrowserWindow | null = null;
let engine: BrowserWindow | null = null;
const lines: Line[] = [];
let lineId = 0;
let jobId = 0;
const arrivedAt = new Map<number, number>();
const promptOf = new Map<number, string>();
/** The detector closes a phrase after 1 s of silence: that wait is part of what the user feels.
 *  On "Ellos" a bet goes out at BET_SILENCE_MS instead (entry 41 of the bitácora). */
const CLOSE_SILENCE_MS = 1000;
/** Silence that had passed when each job went to transcribe, to log how long the text took to show. */
const silenceOf = new Map<number, number>();
const bets = new Bets();
const state: OverlayState = {
  needsKey: true,
  paused: false,
  startedAt: Date.now(),
  speaking: { yo: false, ellos: false },
  problem: null,
  engine: null,
};

const toOverlay = (e: OverlayEvent) => overlay?.webContents.send('overlay:event', e);
const pushState = () => toOverlay({ type: 'state', state: { ...state, speaking: { ...state.speaking } } });

const transcriber = new Transcriber(null, {
  onResult: ({ job, text, ms }) => {
    const waited = Date.now() - (arrivedAt.get(job.id) ?? Date.now());
    arrivedAt.delete(job.id);
    const silence = silenceOf.get(job.id) ?? CLOSE_SILENCE_MS;
    silenceOf.delete(job.id);
    const prompt = promptOf.get(job.id) ?? '';
    promptOf.delete(job.id);
    const verdict = bets.result(job.id);
    if (!verdict.show) return log(`(apuesta descartada: volvieron a hablar) ${job.speaker} ${job.start.toFixed(1)}s «${text.trim()}»`);
    const clean = cleanTranscript(text);
    if (clean && repeatsContext(clean, prompt, job.end - job.start)) return log(`(repite el contexto) ${job.speaker} ${job.start.toFixed(1)}s «${clean}»`);
    const line: Line = { id: ++lineId, speaker: job.speaker, start: job.start, end: job.end, text: clean, ms };
    if (!clean) return log(`(vacío) ${job.speaker} ${job.start.toFixed(1)}s «${text}»`);
    if (isEcho(line, lines)) return log(`(eco) yo ${job.start.toFixed(1)}s «${clean}»`);
    const late = echoesOf(line, lines);
    if (late.length) {
      for (const l of late) { lines.splice(lines.indexOf(l), 1); log(`(eco retirado) yo ${l.start.toFixed(1)}s «${l.text}»`); }
      toOverlay({ type: 'remove', ids: late.map((l) => l.id) });
    }
    removeLines(verdict.replaces);
    lines.push(line);
    if (verdict.bet) verdict.bet.lineId = line.id;
    const how = verdict.bet ? 'apuesta, ' : '';
    log(`${job.speaker === 'yo' ? 'Yo   ' : 'Ellos'} ${job.start.toFixed(1)}–${job.end.toFixed(1)}s (${how}groq ${ms} ms, visible ${silence + waited} ms tras callar): ${clean}`);
    toOverlay({ type: 'line', line });
  },
  onProblem: (p) => {
    state.problem = p?.message ?? null;
    if (p?.kind === 'key') state.needsKey = true;
    if (p) log('problema:', p.message);
    pushState();
  },
});

function removeLines(ids: number[]) {
  const gone = lines.filter((l) => ids.includes(l.id));
  if (!gone.length) return;
  for (const l of gone) { lines.splice(lines.indexOf(l), 1); log(`(reemplazada) ${l.speaker} ${l.start.toFixed(1)}s «${l.text}»`); }
  toOverlay({ type: 'remove', ids: gone.map((l) => l.id) });
}

/** On noise Whisper sometimes just returns the context it was given: more words than fit in the audio.
 *  People do repeat phrases, so a repeat at a normal speaking pace is kept. */
function repeatsContext(text: string, prompt: string, seconds: number): boolean {
  const w = words(text);
  const tooFast = w.length / Math.max(seconds, 0.3) > 5;
  return tooFast && w.length >= 3 && ` ${words(prompt).join(' ')} `.includes(` ${w.join(' ')} `);
}

/** What was said just before a phrase: Whisper uses it to get names and half sentences right. */
function context(before: number): string {
  const prev = lines.filter((l) => l.end <= before + 0.5).slice(-6).map((l) => l.text).join(' ');
  return prev.length > 400 ? prev.slice(-400).replace(/^\S*\s/, '') : prev;
}

function useKey(k: string | null) {
  state.needsKey = !k;
  transcriber.setTranscribe(
    k
      ? (audio, job) => {
          const prompt = context(job.start);
          promptOf.set(job.id, prompt);
          return transcribeGroq(k, audio, { prompt });
        }
      : null,
  );
  pushState();
}

function onEngine(e: EngineEvent) {
  switch (e.type) {
    case 'ready':
      state.engine = e.mode === 'test' ? 'Audio de prueba' : `${e.mic ?? 'micrófono'} + audio del computador`;
      state.startedAt = Date.now();
      log('motor listo:', state.engine);
      pushState();
      break;
    case 'speaking':
      state.speaking[e.speaker] = e.on;
      pushState();
      break;
    case 'bet': {
      if (state.paused) return;
      const id = ++jobId;
      arrivedAt.set(id, Date.now());
      silenceOf.set(id, BET_SILENCE_MS);
      bets.place(e.speaker, id);
      transcriber.add({ id, speaker: e.speaker, start: e.start, end: e.end, audio: e.audio });
      break;
    }
    case 'resume':
      bets.resume(e.speaker);
      break;
    case 'segment': {
      if (state.paused) return;
      const id = ++jobId;
      const { transcribe, removeNow } = bets.end(e.speaker, id);
      removeLines(removeNow);
      if (!transcribe) break;
      arrivedAt.set(id, Date.now());
      silenceOf.set(id, CLOSE_SILENCE_MS);
      transcriber.add({ id, speaker: e.speaker, start: e.start, end: e.end, audio: e.audio });
      break;
    }
    case 'error':
      state.problem = e.message;
      log('error del motor:', e.message);
      pushState();
      break;
    case 'test-ended':
      log('fin del audio de prueba');
      if (exitAfterTest) void finishTest();
      break;
  }
}

async function finishTest() {
  await transcriber.idle();
  const summary = { lineas: lines.length, yo: lines.filter((l) => l.speaker === 'yo').length, ellos: lines.filter((l) => l.speaker === 'ellos').length, lines };
  const out = path.join(testDir!, 'resultado.json');
  fs.writeFileSync(out, JSON.stringify(summary, null, 2));
  log(`resumen en ${out}`);
  app.quit();
}

function setPaused(p: boolean) {
  state.paused = p;
  engine?.webContents.send('engine:command', p ? 'pause' : 'resume');
  if (p) {
    state.speaking = { yo: false, ellos: false };
    bets.clear();
  }
  log(p ? 'en pausa' : 'escuchando');
  pushState();
}

function toggleOverlay() {
  if (!overlay) return;
  if (overlay.isVisible()) overlay.hide();
  else void fadeIn(overlay);
}

function rendererUrl(page: string) {
  return process.env.ELECTRON_RENDERER_URL ? `${process.env.ELECTRON_RENDERER_URL}/${page}` : null;
}
function load(win: BrowserWindow, page: string) {
  const url = rendererUrl(page);
  return url ? win.loadURL(url) : win.loadFile(path.join(__dirname, '../renderer', page));
}

function createEngine() {
  engine = new BrowserWindow({
    show: false,
    webPreferences: { preload: path.join(__dirname, '../preload/engine.js'), backgroundThrottling: false, contextIsolation: true, sandbox: true },
  });
  void load(engine, 'engine.html');
}

function createOverlay() {
  const { x, y, width } = screen.getPrimaryDisplay().workArea;
  const W = 400;
  overlay = new BrowserWindow({
    ...STEALTH_OPTIONS,
    width: W,
    height: 120,
    x: x + width - W - 24,
    y: y + 24,
    webPreferences: { preload: path.join(__dirname, '../preload/overlay.js'), contextIsolation: true, sandbox: true },
  });
  makeStealth(overlay);
  if (capturable) overlay.setContentProtection(false);
  void load(overlay, 'overlay.html');
}

function wireIpc() {
  ipcMain.handle('engine:config', (): EngineConfig => {
    if (!testDir) return {};
    const read = (n: string) => new Uint8Array(fs.readFileSync(path.join(testDir, n)));
    return { testAudio: { yo: read('yo.wav'), ellos: read('ellos.wav') } };
  });
  ipcMain.on('engine:event', (_e, ev: EngineEvent) => onEngine(ev));
  ipcMain.on('overlay:ready', () => {
    pushState();
    lines.forEach((line) => toOverlay({ type: 'line', line }));
    if (overlay && !overlay.isVisible()) void fadeIn(overlay);
  });
  ipcMain.handle('overlay:set-key', async (_e, k: string) => {
    const clean = String(k ?? '').trim();
    if (!clean) return { ok: false, message: 'Pega la clave primero.' };
    try {
      await checkGroqKey(clean);
      saveGroqKey(clean);
      state.problem = null;
      useKey(clean);
      log('clave de Groq guardada');
      return { ok: true };
    } catch (err) {
      return { ok: false, message: err instanceof GroqError ? err.message : String((err as Error).message) };
    }
  });
  ipcMain.on('overlay:toggle-pause', () => setPaused(!state.paused));
  ipcMain.on('overlay:hide', () => overlay?.hide());
  ipcMain.on('overlay:open-keys', () => void shell.openExternal('https://console.groq.com/keys'));
  ipcMain.on('overlay:resize', (_e, h: number) => {
    if (!overlay) return;
    const [w] = overlay.getSize();
    overlay.setSize(w, Math.max(60, Math.min(640, Math.ceil(h))));
  });
}

function wirePermissions() {
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === 'media' || perm === 'display-capture'));
  // The computer's audio comes with a screen source; the engine drops the video right away.
  ses.setDisplayMediaRequestHandler(async (_req, cb) => {
    const [screenSource] = await desktopCapturer.getSources({ types: ['screen'] });
    cb({ video: screenSource, audio: 'loopback' });
  });
}

function wireShortcuts() {
  const keys: [string, () => void][] = [
    ['CommandOrControl+Alt+H', toggleOverlay],
    ['CommandOrControl+Alt+M', () => setPaused(!state.paused)],
  ];
  for (const [acc, fn] of keys) if (!globalShortcut.register(acc, fn)) log(`no pude registrar el atajo ${acc}`);
}

app.whenReady().then(() => {
  wirePermissions();
  wireIpc();
  useKey(readGroqKey() ?? process.env.MERLIN_GROQ_KEY?.trim() ?? null);
  createOverlay();
  createEngine();
  wireShortcuts();
});

app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => app.quit());
