// Pista, main process: windows, shortcuts, audio permissions, transcription with Groq and the
// answer with Claude.
//   --test-audio=<folder>  plays <folder>/yo.wav and <folder>/ellos.wav instead of the microphone and the call
//   --exit-after-test      prints a summary and quits when the test audio ends
//   --capturable           development only: lets screenshots see the overlay (for documentation)
//   --bienvenida           opens the welcome again, even if it was already done
//   --al-iniciar           Windows opened it at sign-in: starts hidden and paused (tray.ts)
// Keys: the ones saved from the overlay; in development PISTA_KEY_GROQ and PISTA_KEY_ANTHROPIC also work
// (scripts/con-claves.ps1 loads them for one command).
import { app, BrowserWindow, clipboard, desktopCapturer, globalShortcut, ipcMain, screen, session, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { BET_SILENCE_MS } from '../audio/segmenter';
import { anthropicBrain, checkAnthropicKey } from '../brain/anthropic';
import { Feed } from '../brain/feed';
import { BrainError, costUsd, type Brain } from '../brain/provider';
import { Speculator, type Answer } from '../brain/speculator';
import { Warmer } from '../brain/warm';
import { Bets } from '../stt/bets';
import { echoesOf, isEcho } from '../stt/dedupe';
import { cleanTranscript } from '../stt/filters';
import { checkGroqKey, GROQ_WARM_URL, GroqError, transcribeGroq } from '../stt/groq';
import { words } from '../stt/text';
import { Transcriber } from '../stt/transcriber';
import type { EngineConfig, EngineEvent, KeyResult, Line, OverlayEvent, OverlayState, Speaker, WelcomePage, WelcomeState } from '../shared/ipc';
import { readKey, saveKey } from './secrets';
import { fadeIn, makeStealth, STEALTH_OPTIONS } from './stealth';
import { createTray, refreshTray, STARTUP_ARG } from './tray';

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const testDir = arg('test-audio');
const exitAfterTest = process.argv.includes('--exit-after-test');
const capturable = process.argv.includes('--capturable') && !app.isPackaged;
/** Opened by Windows at sign-in: nothing shows and nothing is heard until the user asks (entry 70). */
let startHidden = process.argv.includes(STARTUP_ARG);
const log = (...a: unknown[]) => console.log('[pista]', ...a);

// The saved keys live in %APPDATA%\pista, pinned so that packaging the app under another product name never loses
// them. Until entry 65 of the bitácora it was %APPDATA%\merlin: the first launch moves that folder whole, and the keys
// keep working because safeStorage's own key travels in the same folder. If it cannot be moved (an older copy of the
// app is open), this launch uses it where it is and the next one tries again.
const dataDir = path.join(app.getPath('appData'), 'pista');
const oldDataDir = path.join(app.getPath('appData'), 'merlin');
if (!fs.existsSync(dataDir) && fs.existsSync(oldDataDir)) {
  try {
    fs.renameSync(oldDataDir, dataDir);
    log('datos movidos de %APPDATA%\\merlin a %APPDATA%\\pista');
  } catch {
    log('no pude mover %APPDATA%\\merlin; esta vez la uso donde está');
  }
}
app.setPath('userData', fs.existsSync(dataDir) || !fs.existsSync(oldDataDir) ? dataDir : oldDataDir);
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
if (!app.requestSingleInstanceLock()) app.quit();

let overlay: BrowserWindow | null = null;
let engine: BrowserWindow | null = null;
/** The welcome of the first launch (entry 60). While it is open nothing is transcribed. */
let welcome: BrowserWindow | null = null;
const WELCOME_FLAG = () => path.join(app.getPath('userData'), 'bienvenida.json');
const levels: Record<Speaker, number> = { yo: 0, ellos: 0 };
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
  paused: startHidden,
  startedAt: Date.now(),
  speaking: { yo: false, ellos: false },
  problem: null,
  groqLimit: false,
  engine: null,
  brain: 'needs-key',
  brainProblem: null,
  answers: true,
};

const toOverlay = (e: OverlayEvent) => overlay?.webContents.send('overlay:event', e);
const welcomeState = (): WelcomeState => ({
  groq: !state.needsKey,
  brain: state.brain,
  engine: state.engine,
  problem: state.problem,
  speaking: { ...state.speaking },
  levels: { ...levels },
});
const toWelcome = () => welcome?.webContents.send('welcome:state', welcomeState());
const pushState = () => {
  toOverlay({ type: 'state', state: { ...state, speaking: { ...state.speaking } } });
  toWelcome();
};

// ---- The brain: what to say, written when "Ellos" stop talking (entries 35 and 41 of the bitácora). ----
let brain: Brain | null = null;
let speculator: Speculator | null = null;
let answer: Answer | null = null;
/** When "Ellos" last stopped talking, to log how long the answer took to show. Null while they talk. */
let ellosStoppedAt: number | null = null;
/** Answers that reached the screen, for the summary of the test mode. */
const answers: { id: number; question: string; text: string; visibleMs: number | null; settled: boolean }[] = [];

/** Keep the connections to the brain's provider and to the ear's open while the meeting is heard
 *  (entries 49 and 54 of the bitácora). PISTA_SIN_CONEXION_ABIERTA=1 turns both off, to measure the difference. */
const warmer = new Warmer();
const earWarmer = new Warmer();
let hasEarKey = false;
const warmOff = process.env.PISTA_SIN_CONEXION_ABIERTA === '1';
const syncWarmer = () => {
  const on = !warmOff && !state.paused;
  warmer.keep(on && state.answers && brain ? (brain.warmUrl ?? null) : null);
  earWarmer.keep(on && hasEarKey ? GROQ_WARM_URL : null);
};

const feed = new Feed({
  partial: (s, t) => state.answers && speculator?.partial(s, t),
  final: (s, t) => state.answers && speculator?.final(s, t),
});

function onAnswer(a: Answer | null) {
  answer = a;
  toOverlay({ type: 'answer', answer: a });
  if (!a?.text) return;
  const seen = answers.find((x) => x.id === a.id);
  if (seen) {
    seen.text = a.text;
    seen.settled = a.settled;
    if (!a.writing && a.settled) log(`respuesta completa: ${a.text.replace(/\s*\n\s*/g, ' / ')}`);
    return;
  }
  const visibleMs = ellosStoppedAt === null ? null : Date.now() - ellosStoppedAt;
  answers.push({ id: a.id, question: a.question, text: a.text, visibleMs, settled: a.settled });
  log(`respuesta (${visibleMs === null ? 'mientras hablan' : `visible ${visibleMs} ms tras callar`}) a «${a.question}»`);
}

function useBrainKey(k: string | null) {
  speculator?.stop();
  speculator = null;
  brain = null;
  if (k) {
    brain = anthropicBrain(k);
    // The AI is asked when a bet comes back (two words are enough), not on every word: the drafts stay off.
    speculator = new Speculator(
      brain,
      {
        onAnswer,
        onProblem: (e: BrainError) => {
          state.brainProblem = e.message;
          if (e.kind === 'key') useBrainKey(null);
          log('problema del cerebro:', e.message);
          pushState();
        },
      },
      undefined,
      { minWords: 2 },
    );
    state.brain = 'ready';
    state.brainProblem = null;
  } else if (state.brain !== 'skipped') {
    state.brain = 'needs-key';
  }
  feed.clear();
  syncWarmer();
  pushState();
}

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
    // From here on the brain hears what reached the screen: nothing, when the text is dropped below.
    const nothing = (why: string) => {
      feed.heard(job.speaker, job.id, '');
      log(why);
    };
    const clean = cleanTranscript(text);
    if (clean && repeatsContext(clean, prompt, job.end - job.start)) return nothing(`(repite el contexto) ${job.speaker} ${job.start.toFixed(1)}s «${clean}»`);
    const line: Line = { id: ++lineId, speaker: job.speaker, start: job.start, end: job.end, text: clean, ms };
    if (!clean) return nothing(`(vacío) ${job.speaker} ${job.start.toFixed(1)}s «${text}»`);
    if (isEcho(line, lines)) return nothing(`(eco) yo ${job.start.toFixed(1)}s «${clean}»`);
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
    feed.heard(job.speaker, job.id, clean);
  },
  onProblem: (p) => {
    state.problem = p?.message ?? null;
    state.groqLimit = p?.kind === 'limit';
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
  hasEarKey = !!k;
  syncWarmer();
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
  // During the welcome only the audio test runs: no phrase goes out to be transcribed.
  if (welcome && (e.type === 'segment' || e.type === 'bet')) return;
  switch (e.type) {
    case 'levels':
      levels.yo = e.yo;
      levels.ellos = e.ellos;
      toWelcome();
      break;
    case 'ready':
      state.engine = e.mode === 'test' ? 'Audio de prueba' : `${e.mic ?? 'micrófono'} + audio del computador`;
      state.startedAt = Date.now();
      log('motor listo:', state.engine);
      if (state.paused) engine?.webContents.send('engine:command', 'pause');
      pushState();
      break;
    case 'speaking':
      state.speaking[e.speaker] = e.on;
      pushState();
      break;
    case 'bet': {
      if (state.paused) return;
      if (e.speaker === 'ellos') ellosStoppedAt = Date.now() - BET_SILENCE_MS;
      const id = ++jobId;
      arrivedAt.set(id, Date.now());
      silenceOf.set(id, BET_SILENCE_MS);
      bets.place(e.speaker, id);
      transcriber.add({ id, speaker: e.speaker, start: e.start, end: e.end, audio: e.audio });
      break;
    }
    case 'resume':
      if (e.speaker === 'ellos') ellosStoppedAt = null;
      bets.resume(e.speaker);
      break;
    case 'segment': {
      if (state.paused) return;
      if (e.speaker === 'ellos' && ellosStoppedAt === null) ellosStoppedAt = Date.now() - CLOSE_SILENCE_MS;
      const id = ++jobId;
      const { transcribe, removeNow, stands } = bets.end(e.speaker, id);
      removeLines(removeNow);
      feed.closed(e.speaker, { job: transcribe ? id : undefined, stands });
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
  const deadline = Date.now() + 15_000;
  while (speculator?.busy && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
  const stats = speculator?.stats;
  const brainSummary =
    brain && stats ? { modelo: brain.model, llamadas: stats.calls, costoUsd: +costUsd(brain, stats.usage).toFixed(4), respuestas: answers } : null;
  warmer.stop();
  earWarmer.stop();
  const summary = {
    lineas: lines.length,
    yo: lines.filter((l) => l.speaker === 'yo').length,
    ellos: lines.filter((l) => l.speaker === 'ellos').length,
    lines,
    cerebro: brainSummary,
    conexionAbierta: warmOff ? 'apagada' : { cerebro: warmer.sent, oido: earWarmer.sent },
  };
  const out = path.join(testDir!, 'resultado.json');
  fs.writeFileSync(out, JSON.stringify(summary, null, 2));
  const shown = answers.map((a) => a.visibleMs).filter((n): n is number => n !== null).sort((a, b) => a - b);
  if (brainSummary) log(`cerebro: ${answers.length} respuestas, mediana ${shown[Math.floor(shown.length / 2)] ?? '—'} ms tras callar, ${stats!.calls} llamadas, ${brainSummary.costoUsd} USD`);
  log(`resumen en ${out}`);
  app.quit();
}

function setPaused(p: boolean) {
  state.paused = p;
  engine?.webContents.send('engine:command', p ? 'pause' : 'resume');
  if (p) {
    state.speaking = { yo: false, ellos: false };
    bets.clear();
    // Nothing is heard while paused: the answers in flight stop.
    speculator?.stop();
    ellosStoppedAt = null;
  }
  syncWarmer();
  log(p ? 'en pausa' : 'escuchando');
  pushState();
  refreshTray();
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
  const W = 456;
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
  overlay.on('show', refreshTray);
  overlay.on('hide', refreshTray);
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
    toOverlay({ type: 'answer', answer });
    if (startHidden) startHidden = false;
    else if (overlay && !overlay.isVisible() && !welcome) void fadeIn(overlay);
  });
  ipcMain.handle('overlay:set-key', async (_e, k: string): Promise<KeyResult> => {
    const clean = String(k ?? '').trim();
    if (!clean) return { ok: false, message: 'Pega la clave primero.' };
    try {
      await checkGroqKey(clean);
      saveKey('groq', clean);
      state.problem = null;
      state.groqLimit = false;
      useKey(clean);
      log('clave de Groq guardada');
      return { ok: true };
    } catch (err) {
      return { ok: false, message: err instanceof GroqError ? err.message : String((err as Error).message) };
    }
  });
  ipcMain.handle('overlay:set-brain-key', async (_e, k: string): Promise<KeyResult> => {
    const clean = String(k ?? '').trim();
    if (!clean) return { ok: false, message: 'Pega la clave primero.' };
    if (!clean.startsWith('sk-ant-')) return { ok: false, message: 'Esa no parece una clave de Anthropic: empieza con «sk-ant-».' };
    try {
      await checkAnthropicKey(clean);
      saveKey('anthropic', clean);
      useBrainKey(clean);
      log('clave de Anthropic guardada');
      return { ok: true };
    } catch (err) {
      return { ok: false, message: err instanceof BrainError ? err.message : 'No pude comprobar la clave. Revisa la conexión.' };
    }
  });
  ipcMain.on('overlay:skip-brain', () => {
    state.brain = 'skipped';
    pushState();
  });
  ipcMain.on('overlay:toggle-pause', () => setPaused(!state.paused));
  ipcMain.on('overlay:hide', () => overlay?.hide());
  ipcMain.on('overlay:open-keys', () => void shell.openExternal('https://console.groq.com/keys'));
  ipcMain.on('overlay:open-brain-keys', () => void shell.openExternal('https://console.anthropic.com/settings/keys'));
  ipcMain.on('overlay:set-answers', (_e, on: boolean) => {
    state.answers = !!on;
    if (state.answers && !brain) state.brain = 'needs-key';
    log(state.answers ? 'respuestas encendidas' : 'respuestas apagadas');
    syncWarmer();
    pushState();
  });
  ipcMain.on('overlay:copy', (_e, text: string) => clipboard.writeText(String(text ?? '')));
  ipcMain.on('overlay:show-welcome', () => {
    if (welcome) return welcome.focus();
    overlay?.hide();
    createWelcome();
  });
  ipcMain.on('welcome:ready', () => toWelcome());
  ipcMain.on('welcome:open', (_e, page: WelcomePage) => {
    const urls: Record<WelcomePage, string> = {
      'groq-keys': 'https://console.groq.com/keys',
      'anthropic-keys': 'https://console.anthropic.com/settings/keys',
      'anthropic-billing': 'https://console.anthropic.com/settings/billing',
    };
    if (urls[page]) void shell.openExternal(urls[page]);
  });
  ipcMain.on('welcome:done', () => welcome?.close());
  ipcMain.on('overlay:resize', (_e, h: number) => {
    if (!overlay) return;
    const [w] = overlay.getSize();
    overlay.setSize(w, Math.max(60, Math.min(640, Math.ceil(h))));
  });
}

function needsWelcome(): boolean {
  if (testDir) return false;
  if (process.argv.includes('--bienvenida')) return true;
  return !fs.existsSync(WELCOME_FLAG());
}

function createWelcome() {
  welcome = new BrowserWindow({
    width: 560,
    height: 780,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    autoHideMenuBar: true,
    backgroundColor: '#f8f6f3',
    title: 'Bienvenida a Pista',
    show: false,
    webPreferences: { preload: path.join(__dirname, '../preload/welcome.js'), contextIsolation: true, sandbox: true },
  });
  welcome.once('ready-to-show', () => welcome?.show());
  // Closing it, with the last button or with the X, ends the welcome: the overlay takes over and asks for
  // whatever key is still missing.
  welcome.on('closed', () => {
    welcome = null;
    try {
      fs.writeFileSync(WELCOME_FLAG(), JSON.stringify({ hecha: new Date().toISOString() }));
    } catch (err) {
      log('no pude guardar que la bienvenida terminó:', (err as Error).message);
    }
    log('bienvenida terminada');
    if (overlay && !overlay.isVisible()) void fadeIn(overlay);
  });
  void load(welcome, 'welcome.html');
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
  const env = (n: string) => process.env[n]?.trim() || null;
  useKey(readKey('groq') ?? env('PISTA_KEY_GROQ'));
  useBrainKey(readKey('anthropic') ?? env('PISTA_KEY_ANTHROPIC'));
  if (needsWelcome()) createWelcome();
  createOverlay();
  createEngine();
  wireShortcuts();
  createTray({
    isShown: () => !!overlay?.isVisible(),
    toggle: toggleOverlay,
    isPaused: () => state.paused,
    togglePause: () => setPaused(!state.paused),
  });
});

// Opening Pista.exe while it already runs in the background brings the window back.
app.on('second-instance', () => {
  if (welcome) return welcome.focus();
  if (overlay && !overlay.isVisible()) void fadeIn(overlay);
});

app.on('will-quit', () => {
  warmer.stop();
  earWarmer.stop();
  globalShortcut.unregisterAll();
});
app.on('window-all-closed', () => app.quit());
