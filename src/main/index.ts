// Pista, main process: windows, shortcuts, audio permissions, transcription with Groq and the
// answer with Claude.
//   --test-audio=<folder>  plays <folder>/yo.wav and <folder>/ellos.wav instead of the microphone and the call
//   --exit-after-test      prints a summary and quits when the test audio ends
//   --sugerir-en=12,30,48  with --test-audio: presses «Sugerir» at those seconds of the test audio
//   --reunion              with --test-audio: the meeting is saved in <folder>/pista-prueba.db (new each run),
//                          not in the user's base; without it, in memory. In the test mode the meeting starts by itself.
//   --terminar-en=40       with --test-audio: «Terminar» at that second, and a new meeting 2 s later
//   --salir-en=70          with --test-audio: quits Pista at that second, with the meeting open
//   --anotador             with --test-audio: the AI note-taker on (Phase 7); without it, off, as the first time
//   --anotar-cada=30       with --test-audio: a pass of the note-taker every 30 s with new lines (90 s otherwise)
//   --mis-notas="texto"    with --test-audio: «Mis notas» written before ▶; they move into the meeting when it starts
//   --probar-foco=20       with --test-audio: at that second, writes in «Mis notas» with the overlay focused and sends a
//                          real Ctrl+Alt+Enter from Windows, to check the global shortcuts while the notebook has focus
//   --probar-central=30    with --test-audio: at that second, opens the settings on the Central (Phase 8), checks that
//                          the window widened inside the screen and stays out of a screen capture, and closes them
//   --perfil=perfil.json   with --test-audio: the profile of that file (Phase 10a), in memory; the user's is not read
//   --objetivo="texto"     with --test-audio: the goal the meeting starts with (Phase 10a)
//   --modo=consultoria     with --test-audio: the mode the meeting starts with, general or consultoria (Phase 10c);
//                          without it, General, as on the card of ▶. To compare with the runs before Phase 10c, use
//                          --modo=consultoria
//   --contexto-modo="…"    with --test-audio: the context of that mode (Phase 10c), in memory; modos.json is not read
//   --brief                with --test-audio --reunion: when the meeting ends, presses «Generar brief» (Phase 9) and
//                          waits for it, before the export; the summary says what it cost and what it found
//   --exportar-pdf         with --brief: then «Exportar PDF» (Phase 10b), to <folder>/descargas; the summary gives the
//                          file, its size and its pages
//   --logo=archivo.png     with --test-audio or --pdf-de-prueba: the logo of the brand (PNG or SVG), in memory; the
//                          colors and the font go in the profile of --perfil, under «marca»
//   --pdf-de-prueba=<folder>  only «Exportar PDF», with no audio, Groq or Claude: the newest meeting with a brief of a
//                          copy of <folder>/pista-prueba.db (an earlier run), to <folder>/descargas; the summary goes to
//                          <folder>/resultado-pdf.json. It does not take the single-instance lock nor read the user's
//                          files, so it runs with Pista open
//   --capturable         development only: lets screenshots see the overlay (for documentation)
//   --bienvenida           opens the welcome again, even if it was already done
//   --al-iniciar           Windows opened it at sign-in: starts hidden, with no meeting (tray.ts)
// Pista opens with no meeting and hears nothing until ▶ (entry 81). Each meeting is saved in %APPDATA%\pista\pista.db.
// Keys: the ones saved from the overlay; in development PISTA_KEY_GROQ and PISTA_KEY_ANTHROPIC also work
// (scripts/con-claves.ps1 loads them for one command).
import { app, BrowserWindow, clipboard, desktopCapturer, globalShortcut, ipcMain, screen, session, shell } from 'electron';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { BET_SILENCE_MS } from '../audio/segmenter';
import { anthropicBrain, checkAnthropicKey } from '../brain/anthropic';
import { Asker } from '../brain/ask';
import { BriefMaker, type BriefResult } from '../brain/brief';
import { DocError, directText, summarizeDoc } from '../brain/docs';
import { Notetaker, type PassInfo } from '../brain/notetaker';
import type { Turn } from '../brain/prompt';
import { BrainError, costUsd, type Brain } from '../brain/provider';
import { Warmer } from '../brain/warm';
import { Bets } from '../stt/bets';
import { echoesOf, isEcho } from '../stt/dedupe';
import { cleanTranscript } from '../stt/filters';
import { checkGroqKey, GROQ_WARM_URL, GroqError, transcribeGroq } from '../stt/groq';
import { words } from '../stt/text';
import { Transcriber } from '../stt/transcriber';
import {
  briefInput,
  cleanGoal,
  deleteMeeting,
  exportMeeting,
  exportName,
  listMeetings,
  meetingDetail,
  saveExport,
  searchMeetings,
  updateMeeting,
} from '../store/central';
import { carryDraft, ModesFile, NotesDraft, PrefsFile, ProfileFile, type BrandPatch, type ProfileFields } from '../store/local';
import { DEFAULT_MODE, isMode, MODE_LABEL, type MeetingMode } from '../shared/modes';
import { logoDataUrl } from '../shared/brand';
import { sheetHtml, sheetModel } from '../shared/sheet';
import { docKind, profileChars, usedProfile } from '../shared/profile';
import { Store } from '../store/store';
import { countNotes, emptyNotes, parseNotes, sectionsOf } from '../shared/notes';
import { parseBrief, participantOffers, SHEET_SECTIONS, sheetSection } from '../shared/brief';
import type {
  CentralResult,
  EngineCommand,
  ExportResult,
  EngineConfig,
  EngineEvent,
  KeyResult,
  Line,
  MeetingDetail,
  MeetingNow,
  MeetingPatch,
  OverlayEvent,
  OverlayState,
  ProfileResult,
  ProfileView,
  SettingsModule,
  Speaker,
  Suggestion,
  WelcomePage,
  WelcomeState,
} from '../shared/ipc';
import { readKey, saveKey } from './secrets';
import { fadeIn, makeStealth, STEALTH_OPTIONS } from './stealth';
import { createTray, refreshTray, STARTUP_ARG } from './tray';

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const testDir = arg('test-audio');
/** --pdf-de-prueba: only «Exportar PDF» from the base of an earlier run (Phase 10b). */
const pdfTestDir = testDir ? undefined : arg('pdf-de-prueba');
/** A test of either kind: it never reads nor writes the user's files. */
const isolated = !!testDir || !!pdfTestDir;
const exitAfterTest = process.argv.includes('--exit-after-test');
/** Test mode: the seconds of the test audio at which «Sugerir» is pressed. */
const suggestAt = (arg('sugerir-en') ?? '')
  .split(/[\s,]+/) // PowerShell turns «12,30,48» into «12 30 48»
  .filter(Boolean)
  .map(Number)
  .filter((n) => Number.isFinite(n) && n >= 0);
const meetingTest = !!testDir && process.argv.includes('--reunion');
const testSecond = (k: string) => {
  const n = Number(arg(k));
  return testDir && Number.isFinite(n) && n > 0 ? n : null;
};
const endAt = testSecond('terminar-en');
const quitAt = testSecond('salir-en');
const annotateEvery = testSecond('anotar-cada');
const focusAt = testSecond('probar-foco');
const centralAt = testSecond('probar-central');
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
// The PDF test touches nothing of the user's, so it runs beside the Pista that is open.
if (!pdfTestDir && !app.requestSingleInstanceLock()) app.quit();

// Next to pista.db (Phase 7): the switch of the note-taker and the draft of «Mis notas» before ▶. The test mode keeps
// both in memory, so it never touches the user's files.
const prefs = new PrefsFile(isolated ? null : path.join(app.getPath('userData'), 'preferencias.json'));
if (testDir) prefs.set({ annotator: process.argv.includes('--anotador') });
const draft = new NotesDraft(isolated ? null : path.join(app.getPath('userData'), 'borrador-notas.json'));
if (testDir && arg('mis-notas')) draft.set(arg('mis-notas')!);

// The profile (Phase 10a): perfil.json and the folder «perfil» with the copies of its documents. The test mode keeps it
// in memory, starting from --perfil=archivo.json if given (with its brand under «marca», and --logo).
function testProfile(): unknown {
  const file = isolated ? arg('perfil') : undefined;
  if (!file) return undefined;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    console.log('[pista]', `no pude leer el perfil de prueba ${file}:`, (err as Error).message);
    return undefined;
  }
}
const profileFile = isolated
  ? new ProfileFile(null, null, testProfile())
  : new ProfileFile(path.join(app.getPath('userData'), 'perfil.json'), path.join(app.getPath('userData'), 'perfil'));
if (isolated && arg('logo')) {
  try {
    const r = profileFile.setLogo(arg('logo')!, new Uint8Array(fs.readFileSync(arg('logo')!)), Date.now());
    console.log('[pista]', r.ok ? `logo de prueba: ${r.logo.kind}, ${r.logo.bytes} bytes` : `logo de prueba rechazado: ${r.message}`);
  } catch (err) {
    console.log('[pista]', `no pude leer el logo de prueba:`, (err as Error).message);
  }
}

// The contexts of the modes (Phase 10c): modos.json. The test mode keeps them in memory, with --contexto-modo= for the
// mode of --modo=.
const testMode: MeetingMode = isMode(arg('modo')) ? (arg('modo') as MeetingMode) : DEFAULT_MODE;
if (testDir && arg('modo') && !isMode(arg('modo'))) console.log('[pista]', `--modo=${arg('modo')} no existe: uso ${DEFAULT_MODE}`);
const modesFile = isolated
  ? new ModesFile(null, arg('contexto-modo') ? { [testMode]: arg('contexto-modo') } : undefined)
  : new ModesFile(path.join(app.getPath('userData'), 'modos.json'));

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
  meeting: null,
  paused: false,
  ending: false,
  saved: null,
  storeProblem: null,
  speaking: { yo: false, ellos: false },
  problem: null,
  groqLimit: false,
  engine: null,
  brain: 'needs-key',
  brainProblem: null,
  askKey: false,
  annotator: prefs.get().annotator,
  notesProblem: null,
  module: prefs.get().module,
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

// ---- The meeting and where it is kept (entry 81 of the bitácora). ----
let store: Store | null = null;
/** Line of the overlay → its row in the base, to delete it if it turns out to be an echo or a replaced bet. */
const rowOf = new Map<number, number>();
/** Transcription job → the meeting it was heard in: a late result of an ended meeting is not shown in the next one. */
const meetingOf = new Map<number, number>();
/** What the meeting had spent when the last suggestion was saved, to save each one with its own cost. */
let spentSaved = 0;

function openStore() {
  const file = !testDir ? path.join(app.getPath('userData'), 'pista.db') : meetingTest ? path.join(testDir, 'pista-prueba.db') : ':memory:';
  if (meetingTest) for (const f of [file, `${file}-wal`, `${file}-shm`]) fs.rmSync(f, { force: true });
  try {
    store = new Store(file);
    const closed = store.endOrphans();
    if (closed) log(`${closed} reunión(es) que quedaron abiertas se cerraron en su última frase`);
    log('reuniones en', file);
  } catch (err) {
    // Pista still works, but nothing is saved: the overlay says so.
    log('no pude abrir la base de reuniones:', (err as Error).message);
    store = new Store(':memory:');
    state.storeProblem = 'No pude abrir la base de reuniones: esta vez no se guardan.';
  }
}

/** A write to the base that fails must not stop the meeting: it is logged and the overlay warns. */
function save<T>(what: string, fn: (s: Store) => T): T | null {
  if (!store) return null;
  try {
    return fn(store);
  } catch (err) {
    log(`no pude guardar ${what}:`, (err as Error).message);
    if (!state.storeProblem) {
      state.storeProblem = 'No pude guardar parte de la reunión en este computador.';
      pushState();
    }
    return null;
  }
}

// ---- The Central (Phase 8): the overlay reads the base again when something saved changes. ----
let centralTimer: ReturnType<typeof setTimeout> | null = null;
/** Something saved changed: the Central, if open, reads again (at most every 400 ms, not on every line). */
function notifyCentral() {
  if (centralTimer) return;
  centralTimer = setTimeout(() => {
    centralTimer = null;
    toOverlay({ type: 'central-changed' });
  }, 400);
}
/** Meetings deleted from the Central in this session: a late line or a late pass of the note-taker is dropped, not
 *  saved into a meeting that is no longer there (the base would refuse it and the overlay would warn for nothing). */
const deleted = new Set<number>();

// ---- Notes (Phase 7, entry 82): «Mis notas» and «Notas de Pista». ----

/** «Mis notas» as the notebook shows them now: the draft before ▶, or the notes of the meeting in progress. «Sugerir»
 *  reads them from here, so they count even before they are saved. */
let myNotes = draft.get();
let myNotesTimer: ReturnType<typeof setTimeout> | null = null;
/** Saved this long after the last change in the notebook. */
const MY_NOTES_SAVE_MS = 500;
/** Generous for a notebook; it only keeps a pasted novel from growing the base and the prompt without end. */
const MY_NOTES_MAX = 20_000;

function setMyNotes(text: string) {
  myNotes = text.slice(0, MY_NOTES_MAX);
  if (myNotesTimer) clearTimeout(myNotesTimer);
  myNotesTimer = setTimeout(saveMyNotes, MY_NOTES_SAVE_MS);
}

/** Saves «Mis notas» where they belong now: with the meeting in progress, or in the draft before ▶. */
function saveMyNotes() {
  if (myNotesTimer) clearTimeout(myNotesTimer);
  myNotesTimer = null;
  const m = state.meeting;
  if (m) {
    if (m.id > 0) save('tus notas', (s) => s.setNote(m.id, 'mias', myNotes, Date.now()));
    notifyCentral();
    return;
  }
  try {
    draft.set(myNotes);
  } catch (err) {
    log('no pude guardar el borrador de tus notas:', (err as Error).message);
  }
}

/** «Notas de Pista» of the meeting in progress, as kept; '' with no meeting. */
let aiNotes = '';
/** The note-taker's passes, for the summary of the test mode. */
const notePasses: (PassInfo & { costUsd: number })[] = [];

const notetaker = new Notetaker(
  null,
  {
    onNotes: (meetingId, notes, text) => {
      if (deleted.has(meetingId)) return log(`(notas tardías de la reunión ${meetingId}, que se borró: descartadas)`);
      if (meetingId > 0) save('las notas de Pista', (s) => s.setNote(meetingId, 'ia', text, Date.now()));
      notifyCentral();
      if (state.meeting?.id === meetingId) {
        aiNotes = text;
        toOverlay({ type: 'ai-notes', text, fresh: true });
        if (state.notesProblem) {
          state.notesProblem = null;
          pushState();
        }
        log(`anotador: ${countNotes(notes)} notas`);
        return;
      }
      // A late pass of a meeting that already ended: saved with it, not shown in the next one (like keepLate).
      log(`(notas tardías, guardadas en la reunión ${meetingId}) ${countNotes(notes)} notas`);
      if (meetingId > 0 && state.saved?.id === meetingId) {
        const notesNow = save('el resumen', (s) => s.counts(meetingId).notes);
        if (notesNow !== null) state.saved = { ...state.saved, notes: notesNow };
        pushState();
      }
    },
    onPass: (p) => {
      const cost = brain ? costUsd(brain, p.usage) : 0;
      notePasses.push({ ...p, costUsd: cost });
      log(`anotador: pasada con ${p.lines} frases nuevas, ${p.ms} ms, ${cost.toFixed(5)} USD${p.cut ? ' (cortada en su tope)' : ''}`);
    },
    onProblem: (e, meetingId) => {
      log('problema del anotador:', e.message);
      const raw = (e as Error & { raw?: string }).raw;
      if (testDir && raw !== undefined) log(`  respuesta del anotador (${raw.length} caracteres): ${JSON.stringify(raw.slice(0, 600))}`);
      if (e instanceof BrainError && e.kind === 'key') {
        state.brainProblem = e.message;
        useBrainKey(null);
      }
      if (state.meeting?.id === meetingId) {
        state.notesProblem = e.message;
        pushState();
      }
    },
  },
  annotateEvery ? { everyMs: annotateEvery * 1000 } : {},
);
notetaker.setOn(state.annotator);

// ---- The brief (Phase 9, entry 108): made only when «Generar brief» or «Regenerar» is pressed in the Central. ----

/** The briefs made and the problems, for the summary of the test mode. */
const briefRuns: BriefResult[] = [];
const briefProblems: { meetingId: number; message: string }[] = [];

const briefMaker = new BriefMaker(null, {
  onBrief: (meetingId, r) => {
    briefRuns.push(r);
    if (deleted.has(meetingId)) return log(`(brief tardío de la reunión ${meetingId}, que se borró: descartado)`);
    // «Regenerar» replaces the one that was there (entry 109).
    save('el brief', (s) => s.replaceDocument(meetingId, { kind: 'brief', body: r.text, model: r.model, costUsd: r.costUsd, at: Date.now() }));
    log(
      `brief de la reunión ${meetingId}: ${r.ms} ms, ${r.costUsd.toFixed(5)} USD` +
        (r.omitted ? `, sin ${r.omitted} frases del medio` : '') +
        (r.cut ? ' (cortado en su tope)' : '') +
        (r.droppedNames.length ? `; nombres que no se dijeron, descartados: ${r.droppedNames.join(', ')}` : '') +
        (r.droppedTitle ? `; título con la empresa del perfil, descartado: «${r.droppedTitle}»` : ''),
    );
    notifyCentral();
  },
  onProblem: (meetingId, e) => {
    briefProblems.push({ meetingId, message: e.message });
    log(`problema del brief (reunión ${meetingId}):`, e.message);
    const raw = (e as Error & { raw?: string }).raw;
    if (testDir && raw !== undefined) log(`  respuesta del brief (${raw.length} caracteres): ${JSON.stringify(raw.slice(0, 600))}`);
    if (e instanceof BrainError && e.kind === 'key') {
      state.brainProblem = e.message;
      useBrainKey(null);
    }
    notifyCentral();
  },
  onChange: () => notifyCentral(),
});

/** «Generar brief» or «Regenerar» for a meeting that ended: checked here, then the meeting goes to Claude. */
function requestBrief(id: number): CentralResult {
  if (!store) return { ok: false, message: 'No pude leer la base de reuniones.' };
  let r: ReturnType<typeof briefInput>;
  try {
    r = briefInput(store, id, state.meeting?.id ?? null);
  } catch (err) {
    log('brief: no pude leer la reunión:', (err as Error).message);
    return { ok: false, message: 'No pude leer la reunión.' };
  }
  if (!r.ok) return r;
  // The profile as it is now (Phase 10a): it goes when something of it is written.
  const started = briefMaker.generate(id, { ...r.input, profile: profileFile.get() });
  if (started === 'no-brain') return { ok: false, message: 'Para armar el brief, conecta Claude.' };
  log(
    started === 'busy'
      ? `brief de la reunión ${id}: ya se está armando`
      : `brief de la reunión ${id}: pedido (${r.input.lines.length} frases a Claude)`,
  );
  return { ok: true };
}

/** The detail of a meeting with what main knows of its brief right now. */
function withBriefWork(d: MeetingDetail | null): MeetingDetail | null {
  return d && { ...d, briefWork: { making: briefMaker.making(d.id), problem: briefMaker.problem(d.id), needsKey: !briefMaker.hasBrain } };
}

/** The switch «Anotador IA»: remembered for the next meetings, and kept with the meeting in progress. */
function setAnnotator(on: boolean) {
  state.annotator = on;
  try {
    prefs.set({ annotator: on });
  } catch (err) {
    log('no pude guardar el interruptor del anotador:', (err as Error).message);
  }
  notetaker.setOn(on);
  const m = state.meeting;
  if (m && m.id > 0) save('el anotador', (s) => s.setAnnotator(m.id, on));
  if (!on) state.notesProblem = null;
  log(on ? 'anotador prendido' : 'anotador apagado');
  pushState();
}

/** Pista hears the meeting: there is one and it is not paused. While «Terminar» saves the last phrase it still
 *  listens, so that phrase can be closed and transcribed. */
const listening = () => !!state.meeting && !state.paused;
/** What the engine was last told; it starts listening until the first command. */
let engineOn = true;

/** Tells the engine whether to listen: during the meeting without pause, and while the welcome is open (for its
 *  meters; main drops its phrases). Everything that hangs on that follows: the open connections and the tray. */
function syncListening() {
  // While «Terminar» waits for the last transcriptions nothing new is heard.
  const on = !!welcome || (listening() && !state.ending);
  if (on !== engineOn) {
    engineOn = on;
    command(on ? 'resume' : 'pause');
    if (!on) {
      state.speaking = { yo: false, ellos: false };
      bets.clear();
      // The engine drops the phrase in progress: nothing to wait for.
      flushed?.([]);
      flushed = null;
      ellosPhrase?.();
      ellosPhrase = null;
    }
  }
  syncWarmer();
  pushState();
  refreshTray();
}

/** The transcript and the suggestions start empty, for a new meeting or after one ends. */
function clearMeetingView() {
  lines.length = 0;
  rowOf.clear();
  bets.clear();
  asker?.reset();
  fromProfileOf.clear();
  spentSaved = 0;
  toOverlay({ type: 'reset' });
}

/** «Empezar» on the card «¿Qué quieres lograr?» (entry 116), with the mode chosen on it (Phase 10c), or the test mode.
 *  Without a mode, General (entry 129). */
function startMeeting(goalAsked = '', modeAsked: unknown = DEFAULT_MODE) {
  if (state.meeting) return;
  const goal = cleanGoal(goalAsked);
  const mode: MeetingMode = isMode(modeAsked) ? modeAsked : DEFAULT_MODE;
  // The meeting keeps a copy of the context of its mode as it is now (entry 129): Sugerir reads the copy, so it does
  // not change if the module Modos does, and the prompt's cache stays put. Only Sugerir: measured, the note-taker and
  // the brief wrote down things of the context that nobody said (entry 130).
  const modeContext = modesFile.get()[mode];
  // The draft of «Mis notas» is saved as it is now, before it moves into the meeting.
  saveMyNotes();
  const startedAt = Date.now();
  const m = save('la reunión', (s) => s.startMeeting({ startedAt, annotator: state.annotator, mode }));
  // Even if the base failed, the meeting goes on: it is only not saved.
  const meeting: MeetingNow = m
    ? { id: m.id, title: m.title, startedAt, goal, mode, modeContext }
    : { id: -startedAt, title: 'Reunión', startedAt, goal, mode, modeContext };
  if (m && goal) save('el objetivo', (s) => s.setNote(m.id, 'objetivo', goal, startedAt));
  if (m && modeContext) save('el contexto del modo', (s) => s.setNote(m.id, 'contexto', modeContext, startedAt));
  // What was written before ▶ becomes the notes of this meeting (entry 89); the notebook keeps showing it.
  const carried = m ? save('tus notas', (s) => carryDraft(draft, s, m.id, startedAt)) : null;
  if (carried) log(`tus notas de antes del ▶ pasan a la reunión (${carried.length} caracteres)`);
  state.meeting = meeting;
  state.paused = false;
  state.saved = null;
  state.askKey = false;
  state.notesProblem = null;
  suggestAfterKey = false;
  clearMeetingView();
  aiNotes = '';
  toOverlay({ type: 'ai-notes', text: '', fresh: false });
  notetaker.start(meeting.id, emptyNotes(), { mode, profile: profileFile.get(), goal });
  // The phrases count their seconds from here, like the clock of the bar.
  command('restart');
  log(
    `reunión ${meeting.id} empezada en modo ${MODE_LABEL[mode]}${modeContext ? ` (con su contexto, ${modeContext.length} caracteres)` : ''}: ${meeting.title}${goal ? ` (objetivo: ${goal})` : ''}`,
  );
  syncListening();
  notifyCentral();
}

/** «Terminar» (confirmed in the panel), the tray, or quitting Pista. The phrase in progress is transcribed and saved
 *  first, up to FLUSH_WAIT_MS; then the meeting closes with the time it was asked to end. */
/** How long «Terminar» waits for the transcriptions still on their way; quitting Pista waits less. */
const END_WAIT_MS = 9000;
const END_WAIT_QUIT_MS = 3000;
/** How long «Terminar» waits for the note-taker's last pass; what comes later is still saved with the meeting. */
const END_NOTES_WAIT_MS = 8000;
const END_NOTES_WAIT_QUIT_MS = 3000;
let endingNow: Promise<void> | null = null;
function endMeeting(): Promise<void> {
  // Asked twice (the panel and quitting at once): both wait for the same close.
  endingNow ??= closeMeeting().finally(() => (endingNow = null));
  return endingNow;
}
async function closeMeeting(): Promise<void> {
  const m = state.meeting;
  if (!m) return;
  const endedAt = Date.now();
  state.ending = true;
  pushState();
  // The phrase in progress is closed and goes out to be transcribed; then Pista stops hearing and waits for what is
  // still queued, so it is saved. Whatever Groq returns later (no network, its free limit) still goes to this
  // meeting in the base: see the transcriber's onResult.
  await catchUp();
  syncListening();
  await Promise.race([transcriber.idle(), new Promise((r) => setTimeout(r, quitting ? END_WAIT_QUIT_MS : END_WAIT_MS))]);
  save('el fin de la reunión', (s) => s.endMeeting(m.id, endedAt));
  // The note-taker's last pass, with the lines it had not seen yet.
  await notetaker.finish(quitting ? END_NOTES_WAIT_QUIT_MS : END_NOTES_WAIT_MS);
  saveMyNotes();
  const counts = save('el resumen', (s) => s.counts(m.id)) ?? {
    lines: lines.length,
    suggestions: asker?.suggestions.length ?? 0,
    notes: (myNotes.trim() ? 1 : 0) + (aiNotes ? 1 : 0),
  };
  state.saved = { ...m, endedAt, ...counts };
  state.meeting = null;
  state.paused = false;
  state.ending = false;
  clearMeetingView();
  // «Mis notas» stay with the meeting; the notebook starts empty for the next one.
  myNotes = '';
  aiNotes = '';
  toOverlay({ type: 'my-notes', text: '' });
  toOverlay({ type: 'ai-notes', text: '', fresh: false });
  log(
    `reunión ${m.id} terminada: ${counts.lines} frases, ${counts.suggestions} sugerencias y ${counts.notes} notas, ${Math.round((endedAt - m.startedAt) / 1000)} s`,
  );
  syncListening();
  notifyCentral();
}

/** ▶ in the bar, Ctrl+Alt+M and the tray: with no meeting, the card «¿Qué quieres lograr?» (entry 116), which starts
 *  it; during the meeting, pause and resume. */
function playPause() {
  // During the welcome its phrases are dropped: a meeting there would be silent.
  if (welcome) return;
  if (!state.meeting) askGoal();
  else if (!state.ending) setPaused(!state.paused);
}

/** The card «¿Qué quieres lograr?». The overlay takes the focus so the goal can be typed and Enter starts: the shortcut
 *  was pressed to start a meeting, so it is fine to leave the call's window for a moment. */
function askGoal() {
  if (!overlay) return;
  if (!overlay.isVisible()) void fadeIn(overlay).then(() => overlay?.focus());
  else overlay.focus();
  toOverlay({ type: 'ask-goal' });
}

/** «Cambiar» the goal during the meeting, here or in the Central: the next Sugerir and the next pass already know it. */
function setGoal(goalAsked: string) {
  const m = state.meeting;
  if (!m) return;
  const goal = cleanGoal(goalAsked);
  if (goal === m.goal) return;
  if (m.id > 0) save('el objetivo', (s) => s.setNote(m.id, 'objetivo', goal, Date.now()));
  liveGoal(goal);
  notifyCentral();
}

/** The goal of the meeting in progress changed (already saved). */
function liveGoal(goal: string) {
  if (!state.meeting) return;
  state.meeting = { ...state.meeting, goal };
  notetaker.setContext({ profile: profileFile.get(), goal });
  log(goal ? `objetivo: ${goal}` : 'sin objetivo');
  pushState();
}

// ---- The brain: what to say, thought when the user presses «Sugerir» (entry 80 of the bitácora). ----
let brain: Brain | null = null;
let asker: Asker | null = null;
/** «Sugerir» was pressed without the key: suggest as soon as it is saved. */
let suggestAfterKey = false;
/** Presses of the test mode, for the summary: when, how long the transcription wait took, and what came out. */
const presses: { en: number; esperaMs: number; sugerencia: Suggestion | null }[] = [];

/** Keep the connections to the brain's provider and to the ear's open while the meeting is heard
 *  (entries 49 and 54 of the bitácora). PISTA_SIN_CONEXION_ABIERTA=1 turns both off, to measure the difference. */
const warmer = new Warmer();
const earWarmer = new Warmer();
let hasEarKey = false;
const warmOff = process.env.PISTA_SIN_CONEXION_ABIERTA === '1';
const syncWarmer = () => {
  const on = !warmOff && listening();
  warmer.keep(on && brain ? (brain.warmUrl ?? null) : null);
  earWarmer.keep(on && hasEarKey ? GROQ_WARM_URL : null);
};

function useBrainKey(k: string | null) {
  asker?.stop();
  brain = null;
  if (k) {
    brain = anthropicBrain(k);
    // One Asker for the whole session: a new key keeps the suggestions already made.
    if (asker) asker.setBrain(brain);
    else asker = new Asker(brain, {
      onSuggestion: (s) => {
        // «Usó tu perfil: …» (entry 119): a guess made here, with no call, once the suggestion is complete.
        if (!s.writing && !s.error && !fromProfileOf.has(s.id)) {
          const conversation = turns().map((t) => t.text).join('\n');
          fromProfileOf.set(s.id, usedProfile(`${s.question ?? ''}\n${s.text}`, profileFile.get(), conversation));
        }
        toOverlay({ type: 'suggestion', suggestion: withProfile(s) });
        if (s.writing || s.error) return;
        log(`sugerencia completa: ${s.question ? `«${s.question}» → ` : ''}${s.text.replace(/\s*\n\s*/g, ' / ')}`);
        const m = state.meeting;
        if (!m || !asker) return;
        // Its own cost: what the meeting spent since the last one saved. A press cancelled after the AI reported its
        // usage counts in the next one; with Anthropic a cancelled stream usually reports nothing and stays unmeasured.
        const spent = asker.costUsd;
        save('la sugerencia', (st) =>
          st.addSuggestion(m.id, { at: s.at, question: s.question ?? '', text: s.text, model: s.model, costUsd: Math.max(0, spent - spentSaved) }),
        );
        spentSaved = spent;
        notifyCentral();
      },
      onList: (list) => toOverlay({ type: 'suggestions', list: list.map(withProfile) }),
      onProblem: (e: BrainError) => {
        state.brainProblem = e.message;
        log('problema del cerebro:', e.message);
        if (e.kind === 'key') {
          useBrainKey(null);
          state.askKey = true;
        }
        pushState();
      },
    });
    state.brain = 'ready';
    state.brainProblem = null;
    state.askKey = false;
  } else if (state.brain !== 'skipped') {
    state.brain = 'needs-key';
  }
  // The note-taker and the brief use the same key; without one they make no call.
  notetaker.setBrain(brain);
  briefMaker.setBrain(brain);
  notifyCentral();
  // «Resumir» needs the key too.
  toOverlay({ type: 'profile-changed' });
  syncWarmer();
  pushState();
}

/** What each suggestion seems to have taken from the profile, by its id. */
const fromProfileOf = new Map<number, string[]>();
const withProfile = (s: Suggestion): Suggestion => {
  const used = fromProfileOf.get(s.id);
  return used?.length ? { ...s, fromProfile: used } : s;
};

/** The meeting so far, as the brain reads it. */
const turns = (): Turn[] => [...lines].sort((a, b) => a.start - b.start).map((l) => ({ speaker: l.speaker, text: l.text }));

/** How long «Sugerir» waits for the phrase in progress to be transcribed (entry 80). */
const FLUSH_WAIT_MS = 1500;
let flushed: ((open: Speaker[]) => void) | null = null;
/** Waiting for the next phrase (or bet) of "Ellos" to go out to be transcribed. */
let ellosPhrase: (() => void) | null = null;

/** Closes the phrases in progress and waits for what is still being transcribed, up to FLUSH_WAIT_MS. If "Ellos"
 *  had just started a phrase, it stays open and the wait includes its bet or its end. */
async function catchUp(): Promise<void> {
  const ack =
    !listening() || !engine
      ? Promise.resolve<Speaker[]>([])
      : new Promise<Speaker[]>((r) => {
          flushed?.([]);
          flushed = r;
          command('flush');
        });
  const all = ack
    .then((open) => (open.includes('ellos') ? new Promise<void>((r) => (ellosPhrase = r)) : undefined))
    .then(() => transcriber.idle());
  await Promise.race([all, new Promise((r) => setTimeout(r, FLUSH_WAIT_MS))]);
  ellosPhrase = null;
}

/** «Sugerir»: the button, Ctrl+Alt+Enter or the test mode. `onWait` gets how long the transcription took to catch up.
 *  Resolves with the finished suggestion; null without the key or when a newer press cancelled it. */
async function suggest(from: string, onWait?: (ms: number) => void): Promise<Suggestion | null> {
  log(`sugerir (${from})`);
  if (overlay && !overlay.isVisible() && !welcome) void fadeIn(overlay);
  toOverlay({ type: 'open-live' });
  // Before ▶ there is nothing to read: «Sugerir» is off and says why (entry 93).
  if (state.ending) return null;
  if (!state.meeting) {
    toOverlay({ type: 'need-meeting' });
    log('sugerir: no hay reunión');
    return null;
  }
  if (!asker || !brain) {
    suggestAfterKey = true;
    state.askKey = true;
    log('sugerir: falta la clave de Claude');
    pushState();
    return null;
  }
  const t0 = Date.now();
  const history = catchUp().then(() => {
    const waited = Date.now() - t0;
    log(`sugerir: transcripción al día en ${waited} ms`);
    onWait?.(waited);
    return turns();
  });
  // «Mis notas» go as context (entry 82), as the notebook says them at this moment; the profile and the goal too
  // (Phase 10a), when something of them is written.
  const notes = myNotes.trim();
  const profile = profileFile.get();
  const { goal, mode, modeContext } = state.meeting;
  if (notes) log(`sugerir: con tus notas (${notes.length} caracteres)`);
  const chars = profileChars(profile);
  if (chars) log(`sugerir: con tu perfil (${chars} caracteres)`);
  if (modeContext) log(`sugerir: con el contexto del modo ${MODE_LABEL[mode]} (${modeContext.length} caracteres)`);
  return asker.ask(history, { notes, profile, goal, mode, modeContext }).then((s) => s && withProfile(s));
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
    const heardIn = meetingOf.get(job.id);
    meetingOf.delete(job.id);
    const m = state.meeting;
    if (!m || heardIn !== m.id) return keepLate(heardIn, job, text, verdict.show);
    if (!verdict.show) return log(`(apuesta descartada: volvieron a hablar) ${job.speaker} ${job.start.toFixed(1)}s «${text.trim()}»`);
    const nothing = (why: string) => log(why);
    const clean = cleanTranscript(text);
    if (clean && repeatsContext(clean, prompt, job.end - job.start)) return nothing(`(repite el contexto) ${job.speaker} ${job.start.toFixed(1)}s «${clean}»`);
    const line: Line = { id: ++lineId, speaker: job.speaker, start: job.start, end: job.end, text: clean, ms };
    if (!clean) return nothing(`(vacío) ${job.speaker} ${job.start.toFixed(1)}s «${text}»`);
    if (isEcho(line, lines)) return nothing(`(eco) yo ${job.start.toFixed(1)}s «${clean}»`);
    const late = echoesOf(line, lines);
    if (late.length) {
      for (const l of late) { lines.splice(lines.indexOf(l), 1); log(`(eco retirado) yo ${l.start.toFixed(1)}s «${l.text}»`); }
      forget(late.map((l) => l.id));
      toOverlay({ type: 'remove', ids: late.map((l) => l.id) });
    }
    removeLines(verdict.replaces);
    lines.push(line);
    const row = save('la frase', (st) => st.addLine(m.id, line));
    if (row !== null) rowOf.set(line.id, row);
    notifyCentral();
    notetaker.add({ id: line.id, speaker: line.speaker, text: line.text });
    if (verdict.bet) verdict.bet.lineId = line.id;
    const how = verdict.bet ? 'apuesta, ' : '';
    log(`${job.speaker === 'yo' ? 'Yo   ' : 'Ellos'} ${job.start.toFixed(1)}–${job.end.toFixed(1)}s (${how}groq ${ms} ms, visible ${silence + waited} ms tras callar): ${clean}`);
    toOverlay({ type: 'line', line });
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
  forget(gone.map((l) => l.id));
  toOverlay({ type: 'remove', ids: gone.map((l) => l.id) });
}

/** A transcription of a meeting that already ended (Groq was slow, out of network or at its free limit): it is not
 *  shown, but it is saved in its own meeting, as the overlay promises («se transcriben al volver»). */
function keepLate(heardIn: number | undefined, job: { speaker: Speaker; start: number; end: number }, text: string, show: boolean) {
  const clean = cleanTranscript(text);
  if (heardIn === undefined || heardIn < 0 || !show || !clean || deleted.has(heardIn))
    return log(`(llegó tarde, descartada) ${job.speaker} ${job.start.toFixed(1)}s «${text.trim()}»`);
  save('la frase tardía', (st) => st.addLine(heardIn, { speaker: job.speaker, start: job.start, end: job.end, text: clean }));
  notifyCentral();
  if (state.saved?.id === heardIn) {
    state.saved = { ...state.saved, lines: state.saved.lines + 1 };
    pushState();
  }
  log(`(llegó tarde, guardada en la reunión ${heardIn}) ${job.speaker} ${job.start.toFixed(1)}s «${clean}»`);
}

/** Lines that leave the overlay leave the base too, and the note-taker's queue if they were still waiting there. */
function forget(ids: number[]) {
  notetaker.remove(ids);
  const rows = ids.flatMap((id) => {
    const row = rowOf.get(id);
    rowOf.delete(id);
    return row === undefined ? [] : [row];
  });
  save('el borrado de frases', (st) => st.removeLines(rows));
  if (rows.length) notifyCentral();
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
      log('motor listo:', state.engine);
      // The engine starts listening: from here on it does only when there is a meeting (or the welcome is open).
      engineOn = true;
      if (e.mode === 'test') startMeeting(arg('objetivo') ?? '', testMode);
      else syncListening();
      // The test audio starts 0.2 s after 'ready' (engine/main.ts).
      if (e.mode === 'test') {
        for (const at of suggestAt) setTimeout(() => void pressForTest(at), at * 1000 + 200);
        if (endAt)
          setTimeout(() => {
            log(`terminar (prueba) a los ${endAt} s`);
            void endMeeting().then(() => setTimeout(() => startMeeting('', testMode), 2000));
          }, endAt * 1000 + 200);
        if (quitAt)
          setTimeout(() => {
            log(`salir (prueba) a los ${quitAt} s, con la reunión abierta`);
            app.quit();
          }, quitAt * 1000 + 200);
        if (focusAt) setTimeout(() => void probeFocus(), focusAt * 1000 + 200);
        if (centralAt) setTimeout(() => void probeCentral(), centralAt * 1000 + 200);
      }
      break;
    case 'flushed':
      flushed?.(e.open);
      flushed = null;
      break;
    case 'speaking':
      state.speaking[e.speaker] = e.on;
      pushState();
      break;
    case 'bet': {
      if (!listening()) return;
      const id = ++jobId;
      meetingOf.set(id, state.meeting!.id);
      arrivedAt.set(id, Date.now());
      silenceOf.set(id, BET_SILENCE_MS);
      bets.place(e.speaker, id);
      transcriber.add({ id, speaker: e.speaker, start: e.start, end: e.end, audio: e.audio });
      if (e.speaker === 'ellos') phraseOut();
      break;
    }
    case 'resume':
      bets.resume(e.speaker);
      break;
    case 'segment': {
      if (!listening()) return;
      const id = ++jobId;
      const { transcribe, removeNow } = bets.end(e.speaker, id);
      removeLines(removeNow);
      if (!transcribe) {
        if (e.speaker === 'ellos') phraseOut();
        break;
      }
      meetingOf.set(id, state.meeting!.id);
      arrivedAt.set(id, Date.now());
      silenceOf.set(id, CLOSE_SILENCE_MS);
      transcriber.add({ id, speaker: e.speaker, start: e.start, end: e.end, audio: e.audio });
      if (e.speaker === 'ellos') phraseOut();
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

/** Test mode: presses «Sugerir» at second `at` of the test audio and logs when the answer started to show. */
async function pressForTest(at: number) {
  let wait = 0;
  const s = await suggest(`prueba, a los ${at} s`, (ms) => (wait = ms));
  presses.push({ en: at, esperaMs: wait, sugerencia: s });
  if (s?.error) log(`sugerencia a los ${at} s falló: ${s.error}`);
  else if (s) log(`sugerencia visible ${s.ms ?? '—'} ms tras pulsar (a los ${at} s; transcripción al día en ${wait} ms)`);
  else if (!brain) log(`sugerencia a los ${at} s: falta la clave de Claude`);
  else log(`sugerencia a los ${at} s: la canceló una pulsación más nueva`);
}

/** How many times the global Ctrl+Alt+Enter fired (the focus probe counts on it). */
let shortcutHits = 0;
/** What the focus probe found, for the summary. */
let focusProbe: Record<string, unknown> | null = null;

/** Test mode: «Mis notas» get the focus and some text, and Windows sends a real Ctrl+Alt+Enter. The global shortcut
 *  must still win while the notebook is focused, and the overlay must stay out of captures. */
async function probeFocus() {
  if (!overlay) return;
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const js = <T>(code: string) => overlay!.webContents.executeJavaScript(code) as Promise<T>;
  log('probar foco: escribo en «Mis notas» y pulso Ctrl+Alt+Enter de verdad');
  overlay.show();
  overlay.focus();
  await wait(300);
  await js(`document.querySelector('[role=tab][data-tab=notes]')?.click()`);
  await wait(300);
  await js(`document.querySelector('[role=tab][data-seg=mine]')?.click()`);
  await wait(300);
  const hasNotebook = await js<boolean>(`(() => { const t = document.querySelector('textarea.notebook'); t?.focus(); return !!t; })()`);
  const before = myNotes;
  overlay.webContents.insertText(' Probando el foco.');
  await wait(MY_NOTES_SAVE_MS + 400);
  const focused = overlay.isFocused();
  const typed = myNotes !== before && myNotes.endsWith('Probando el foco.');
  const hits = shortcutHits;
  // SendKeys: ^ is Ctrl and % is Alt. A hotkey of Windows: whatever window has the focus, Pista gets it first.
  await new Promise<void>((r) =>
    execFile(
      'powershell.exe',
      ['-NoProfile', '-Command', "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('^%{ENTER}')"],
      () => r(),
    ),
  );
  await wait(600);
  const value = await js<string>(`document.querySelector('textarea.notebook')?.value ?? ''`);
  focusProbe = {
    cuaderno: hasNotebook,
    ventanitaConFoco: focused,
    textoLlegoAMain: typed,
    atajoFunciono: shortcutHits > hits,
    // The Enter of the shortcut must not reach the notebook.
    cuadernoSinSaltoNuevo: !value.endsWith('\n'),
    invisibleEnCapturas: !capturable && (overlay.isContentProtected?.() ?? null),
  };
  log('probar foco:', JSON.stringify(focusProbe));
}

/** What the Central probe found, for the summary. */
let centralProbe: Record<string, unknown> | null = null;

/** Test mode (Phase 8): opens the settings on the Central with the meeting in progress, checks that the window widened
 *  inside the screen with the column in place, compares a real capture of the screen with the overlay shown and hidden
 *  (if it stays out of captures, both are the same), and closes the settings: the window must go back to its width. */
async function probeCentral() {
  if (!overlay) return;
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const js = <T>(code: string) => overlay!.webContents.executeJavaScript(code) as Promise<T>;
  log('probar central: abro los ajustes en la Central');
  if (!overlay.isVisible()) await fadeIn(overlay);
  const before = overlay.getBounds();
  toOverlay({ type: 'open-settings', module: 'central' });
  await wait(1500);
  const open = overlay.getBounds();
  const display = screen.getDisplayMatching(open);
  const wa = display.workArea;
  const page = await js<{ meets: number; live: boolean; title: string | null; width: number }>(
    `({ meets: document.querySelectorAll('.meet').length, live: !!document.querySelector('.meet.is-live'),
        title: document.querySelector('.s-body h3')?.textContent ?? null, width: innerWidth })`,
  );
  // The same piece of the screen, captured as a call app would, with the overlay shown and then hidden.
  const grab = async () => {
    const scale = display.scaleFactor;
    const size = { width: Math.round(display.size.width * scale), height: Math.round(display.size.height * scale) };
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size });
    const src = sources.find((s) => s.display_id === String(display.id)) ?? sources[0];
    const rect = {
      x: Math.round((open.x - display.bounds.x) * scale),
      y: Math.round((open.y - display.bounds.y) * scale),
      width: Math.round(open.width * scale),
      height: Math.round(open.height * scale),
    };
    return src.thumbnail.resize(size).crop(rect).toBitmap();
  };
  const shown = await grab();
  overlay.hide();
  await wait(500);
  const hidden = await grab();
  overlay.showInactive();
  await wait(300);
  // Positive control: for an instant the protection goes off, so a capture must see the Central. Without it a
  // black capture would also give 0 and pass for «invisible».
  const wasProtected = overlay.isContentProtected?.() ?? false;
  overlay.setContentProtection(false);
  await wait(400);
  const bare = await grab();
  if (wasProtected) overlay.setContentProtection(true);
  const meanDiff = (a: Buffer, b: Buffer) => {
    const n = Math.min(a.length, b.length);
    let d = 0;
    for (let i = 0; i < n; i += 4) d += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
    return n ? +(d / ((n / 4) * 3)).toFixed(2) : null;
  };
  const withProtection = meanDiff(shown, hidden);
  const withoutProtection = meanDiff(bare, hidden);
  toOverlay({ type: 'close-settings' });
  await wait(1200);
  const after = overlay.getBounds();
  centralProbe = {
    antes: before,
    abierta: open,
    despues: after,
    seEnsancho: open.width > before.width,
    dentroDeLaPantalla: open.x >= wa.x && open.x + open.width <= wa.x + wa.width && open.y >= wa.y && open.y + open.height <= wa.y + wa.height,
    columnaEnSuSitio: open.x + open.width === before.x + before.width || open.x === wa.x,
    volvioASuAncho: after.width === before.width && after.x === before.x,
    central: page,
    // 0 to 255 per channel: near 0 means the capture saw the same with the overlay shown and hidden.
    diferenciaEnCaptura: withProtection,
    // The control: with the protection off for an instant the capture does see it.
    diferenciaSinProteccion: withoutProtection,
    invisibleEnCapturas:
      withProtection !== null && withoutProtection !== null && withProtection < 3 && withoutProtection >= 3 && !capturable,
    protegida: overlay.isContentProtected?.() ?? null,
  };
  log('probar central:', JSON.stringify(centralProbe));
}

/** With Groq at its free limit the queue retries forever: the test stops waiting after this and says so (entry 100). */
const TEST_IDLE_WAIT_MS = 45_000;
/** --brief: «Generar brief» when the test meeting ends, waiting this long at most. */
const wantBrief = process.argv.includes('--brief');
/** --exportar-pdf: «Exportar PDF» after the brief (Phase 10b). */
const wantPdf = wantBrief && process.argv.includes('--exportar-pdf');
const BRIEF_TEST_WAIT_MS = 90_000;

async function finishTest() {
  const idle = await Promise.race([transcriber.idle().then(() => true), new Promise<false>((r) => setTimeout(() => r(false), TEST_IDLE_WAIT_MS))]);
  if (!idle) log(`la transcripción no terminó en ${TEST_IDLE_WAIT_MS / 1000} s (¿Groq sin cupo?): cierro la prueba con lo que hay`);
  const deadline = Date.now() + 15_000;
  while ((asker?.busy || presses.length < suggestAt.length) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
  // A copy: ending the meeting below puts the spending back at zero.
  const stats = asker ? structuredClone(asker.stats) : undefined;
  const shown = presses.map((p) => p.sugerencia?.ms).filter((n): n is number => typeof n === 'number').sort((a, b) => a - b);
  const brainSummary =
    brain && stats
      ? {
          modelo: brain.model,
          llamadas: stats.calls,
          costoUsd: +costUsd(brain, stats.usage).toFixed(4),
          visibleMsMediana: shown[Math.floor(shown.length / 2)] ?? null,
          sugerencias: presses,
        }
      : null;
  const heard = [...lines];
  // The meeting ends like with «Terminar», and the summary says what the base kept.
  await endMeeting();
  const saved = state.saved;
  const kept =
    saved && store && saved.id > 0
      ? {
          lines: store.lines(saved.id),
          suggestions: store.suggestions(saved.id),
          mine: store.note(saved.id, 'mias'),
          ai: store.note(saved.id, 'ia'),
          annotator: store.meeting(saved.id)?.annotator ?? null,
          goal: store.note(saved.id, 'objetivo'),
          mode: store.meeting(saved.id)?.mode ?? null,
          modeContext: store.note(saved.id, 'contexto'),
        }
      : null;
  const aiKept = kept?.ai ? parseNotes(kept.ai).notes : null;
  // The brief (Phase 9): «Generar brief» pressed through the same path as the Central, and awaited before the export,
  // so the .md carries it. Up to BRIEF_TEST_WAIT_MS.
  let briefSummary: Record<string, unknown> | null = null;
  if (wantBrief && saved && store && saved.id > 0) {
    const asked = requestBrief(saved.id);
    log(asked.ok ? 'brief (prueba): pedido' : `brief (prueba): no se pudo pedir: ${asked.message}`);
    const t0 = Date.now();
    if (asked.ok)
      await Promise.race([briefMaker.wait(saved.id), new Promise((r) => setTimeout(r, BRIEF_TEST_WAIT_MS))]);
    const run = briefRuns.find((b) => b.meetingId === saved.id);
    const doc = store.latestDocument(saved.id, 'brief');
    const made = doc ? parseBrief(doc.body).brief : null;
    const guests = store.meeting(saved.id)?.guests ?? [];
    briefSummary = {
      pedido: asked.ok ? true : asked.message,
      esperaMs: Date.now() - t0,
      problema: briefProblems.find((p) => p.meetingId === saved.id)?.message ?? null,
      enLaBase: !!doc,
      // One brief per meeting, however many times it is asked (entry 109).
      filasEnLaBase: store.countDocuments(saved.id, 'brief'),
      modelo: doc?.model ?? null,
      costoUsd: run ? +run.costUsd.toFixed(5) : null,
      ms: run?.ms ?? null,
      tokens: run ? run.usage : null,
      cortado: run?.cut ?? null,
      frasesOmitidas: run?.omitted ?? null,
      tituloSugerido: made?.title ?? null,
      participantes: made?.participants ?? null,
      participantesOfrecidos: made ? participantOffers(made.participants, guests) : null,
      nombresDescartados: run?.droppedNames ?? null,
      tituloDescartado: run?.droppedTitle ?? null,
      secciones: made ? Object.fromEntries(SHEET_SECTIONS.map((s) => [s, sheetSection(made, s).length])) : null,
      texto: doc?.body ?? null,
    };
  }
  // «Exportar PDF» (Phase 10b), after the brief, to the same folder as the .md.
  const pdfSummary =
    wantPdf && saved && saved.id > 0 ? await pdfResult(await exportBriefPdf(saved.id, path.join(testDir!, 'descargas'))) : null;
  // The Central with the meeting just saved (Phase 8): it is in the list, it opens whole, and it exports to .md.
  const exported = saved && store && saved.id > 0 ? exportMeeting(store, saved.id, path.join(testDir!, 'descargas')) : null;
  const md = exported?.ok ? fs.readFileSync(exported.file, 'utf8') : '';
  const listed = saved && store && saved.id > 0 ? listMeetings(store, null).find((m) => m.id === saved.id) : undefined;
  const opened = saved && store && saved.id > 0 ? meetingDetail(store, saved.id, null) : null;
  const centralSummary = saved && store && saved.id > 0
    ? {
        enLaLista: !!listed && listed.lines === kept?.lines.length && listed.endedAt !== null,
        detalleCompleto: !!opened && opened.transcript.length === kept?.lines.length && opened.suggestions.length === kept?.suggestions.length,
        exportada: exported?.ok ? exported.file : exported?.message,
        md: exported?.ok
          ? {
              caracteres: md.length,
              secciones: ['## Brief', '## Mis notas', '## Notas de Pista', '## Sugerencias', '## Transcripción'].filter((h) => md.includes(h)),
              conBrief: md.includes('### Resumen'),
              frases: (md.match(/^\*\*\d+:\d\d · (Yo|Ellos):\*\*/gm) ?? []).length,
            }
          : null,
        prueba: centralProbe,
      }
    : null;
  warmer.stop();
  earWarmer.stop();
  const summary = {
    lineas: heard.length,
    yo: heard.filter((l) => l.speaker === 'yo').length,
    ellos: heard.filter((l) => l.speaker === 'ellos').length,
    lines: heard,
    cerebro: brainSummary,
    conexionAbierta: warmOff ? 'apagada' : { cerebro: warmer.sent, oido: earWarmer.sent },
    reunion:
      saved && kept
        ? {
            base: state.storeProblem ? `en memoria: ${state.storeProblem}` : meetingTest ? path.join(testDir!, 'pista-prueba.db') : 'en memoria (sin --reunion)',
            id: saved.id,
            titulo: saved.title,
            duracionS: Math.round((saved.endedAt - saved.startedAt) / 1000),
            lineasGuardadas: kept.lines.length,
            // Every line of the transcript is in the base, with the same text.
            lineasCoinciden:
              kept.lines.length === heard.length && kept.lines.every((l) => heard.some((h) => h.text === l.text && h.speaker === l.speaker)),
            sugerenciasGuardadas: kept.suggestions.map((x) => ({ pregunta: x.question, texto: x.text, costoUsd: +x.costUsd.toFixed(5) })),
            // One call to Claude per press, and one saved suggestion per call: anything else is a press nobody asked
            // for, or a suggestion saved twice.
            sugerenciasCoinciden:
              (stats?.calls ?? 0) === presses.length && kept.suggestions.length === presses.filter((p) => p.sugerencia && !p.sugerencia.error).length,
            misNotas: kept.mine,
          }
        : null,
    // The AI note-taker (Phase 7): its passes, what they cost, and the «ia» note the base kept.
    anotador: {
      prendido: state.annotator,
      enLaReunion: kept?.annotator ?? null,
      cadaS: annotateEvery ?? 90,
      llamadas: notetaker.stats.calls,
      pasadas: notePasses.map((p) => ({ frases: p.lines, ms: p.ms, costoUsd: +p.costUsd.toFixed(5), cortada: p.cut })),
      fallidas: notetaker.stats.failed,
      sinMedir: notetaker.stats.unmeasured,
      costoUsd: +notetaker.costUsd.toFixed(5),
      notaIa: aiKept
        ? {
            puntos: countNotes(aiKept),
            secciones: Object.fromEntries(sectionsOf(kept?.mode ?? testMode).map((s) => [s, aiKept[s].length])),
            texto: kept!.ai,
          }
        : null,
    },
    // Phase 10a: what of the profile and the goal went with the requests.
    perfil: (() => {
      const p = profileFile.get();
      return { uso: p.use, caracteres: profileChars(p), documentos: p.docs.length, tono: p.tone || null };
    })(),
    objetivo: kept?.goal ?? null,
    // Phase 10c: the mode the meeting started with, and the copy of its context the base kept.
    modo: { pedido: testMode, guardado: kept?.mode ?? null, contexto: kept?.modeContext?.length ?? 0 },
    foco: focusProbe,
    central: centralSummary,
    brief: briefSummary,
    pdf: pdfSummary,
    // false: the test closed with transcriptions still waiting (Groq at its limit, or no network).
    transcripcionAlDia: idle,
  };
  const out = path.join(testDir!, 'resultado.json');
  fs.writeFileSync(out, JSON.stringify(summary, null, 2));
  if (brainSummary)
    log(`cerebro: ${presses.length} pulsaciones, visible ${shown.join(', ') || '—'} ms tras pulsar (mediana ${brainSummary.visibleMsMediana ?? '—'}), ${stats!.calls} llamadas, ${brainSummary.costoUsd} USD`);
  if (summary.reunion)
    log(
      `reunión guardada: ${summary.reunion.lineasGuardadas} frases (${summary.reunion.lineasCoinciden ? 'coinciden' : 'NO coinciden'} con la transcripción) y ${summary.reunion.sugerenciasGuardadas.length} sugerencias (${summary.reunion.sugerenciasCoinciden ? 'una por pulsación' : 'NO coinciden con las pulsaciones'})`,
    );
  const a = summary.anotador;
  log(
    `anotador ${a.prendido ? 'prendido' : 'apagado'}: ${a.llamadas} llamadas, ${a.pasadas.length} pasadas, ${a.costoUsd} USD; nota «ia» en la base: ${a.notaIa ? `${a.notaIa.puntos} puntos` : 'no'}; «Mis notas»: ${summary.reunion?.misNotas ? 'sí' : 'no'}`,
  );
  const c = summary.central;
  if (c)
    log(
      `central: en la lista ${c.enLaLista ? 'sí' : 'NO'}, detalle ${c.detalleCompleto ? 'completo' : 'INCOMPLETO'}, .md ${c.md ? `con ${c.md.frases} frases y ${c.md.secciones.length} secciones` : `no: ${c.exportada}`}`,
    );
  if (briefSummary) {
    const b = briefSummary;
    log(
      b.enLaBase
        ? `brief: ${b.costoUsd} USD en ${b.ms} ms; título «${b.tituloSugerido}»; participantes: ${(b.participantes as string[]).join(', ') || 'ninguno'}; secciones ${JSON.stringify(b.secciones)}`
        : `brief: NO quedó en la base (${b.problema ?? b.pedido})`,
    );
  }
  if (pdfSummary) log(pdfSummary.ok ? `pdf: ${pdfSummary.archivo}, ${pdfSummary.bytes} bytes, ${pdfSummary.paginas} página(s)` : `pdf: NO (${pdfSummary.problema})`);
  log(`resumen en ${out}`);
  app.quit();
}

/** A phrase (or bet) of "Ellos" went out to be transcribed: «Sugerir» may be waiting for it. */
function phraseOut() {
  ellosPhrase?.();
  ellosPhrase = null;
}

function command(c: EngineCommand) {
  engine?.webContents.send('engine:command', c);
}

/** Pause inside the meeting: it does not end it (entry 81). */
function setPaused(p: boolean) {
  if (!state.meeting) return;
  state.paused = p;
  notetaker.setPaused(p);
  log(p ? 'en pausa' : 'escuchando');
  syncListening();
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
    if (asker) toOverlay({ type: 'suggestions', list: asker.suggestions.map(withProfile) });
    toOverlay({ type: 'my-notes', text: myNotes });
    toOverlay({ type: 'ai-notes', text: aiNotes, fresh: false });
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
      if (suggestAfterKey) {
        suggestAfterKey = false;
        void suggest('al guardar la clave');
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, message: err instanceof BrainError ? err.message : 'No pude comprobar la clave. Revisa la conexión.' };
    }
  });
  ipcMain.on('overlay:skip-brain', () => {
    state.brain = 'skipped';
    state.askKey = false;
    suggestAfterKey = false;
    pushState();
  });
  ipcMain.on('overlay:suggest', () => void suggest('botón'));
  ipcMain.on('overlay:toggle-pause', playPause);
  ipcMain.on('overlay:start-meeting', (_e, goal: unknown, mode: unknown) => {
    if (!welcome) startMeeting(typeof goal === 'string' ? goal : '', mode);
  });
  ipcMain.on('overlay:set-goal', (_e, goal: unknown) => setGoal(typeof goal === 'string' ? goal : ''));
  ipcMain.on('overlay:end-meeting', () => void endMeeting());
  ipcMain.on('overlay:hide', () => overlay?.hide());
  ipcMain.on('overlay:open-keys', () => void shell.openExternal('https://console.groq.com/keys'));
  ipcMain.on('overlay:open-brain-keys', () => void shell.openExternal('https://console.anthropic.com/settings/keys'));
  ipcMain.on('overlay:copy', (_e, text: string) => clipboard.writeText(String(text ?? '')));
  ipcMain.on('overlay:set-notes', (_e, text: string) => setMyNotes(String(text ?? '')));
  ipcMain.on('overlay:set-annotator', (_e, on: boolean) => setAnnotator(!!on));
  ipcMain.on('overlay:show-welcome', () => {
    if (welcome) return welcome.focus();
    // Its audio test would otherwise leave a silent gap in the meeting: the meeting pauses, and says so.
    if (state.meeting && !state.paused) setPaused(true);
    overlay?.hide();
    createWelcome();
    syncListening();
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
  ipcMain.on('overlay:resize', (_e, size: { width: number; height: number }) => {
    const w = Number(size?.width),
      h = Number(size?.height);
    if (Number.isFinite(w) && Number.isFinite(h)) fitOverlay(w, h);
  });
  ipcMain.on('overlay:set-module', (_e, m: SettingsModule) => {
    if (m !== 'central' && m !== 'perfil' && m !== 'modos' && m !== 'conexiones') return;
    state.module = m;
    try {
      prefs.set({ module: m });
    } catch (err) {
      log('no pude guardar el módulo de los ajustes:', (err as Error).message);
    }
    pushState();
  });
  wireCentral();
  wireProfile();
  wireModes();
}

// ---- The modes (Phase 10c, entry 129): the context of each one, in the module Modos. ----
/** A meeting already started keeps the copy it took: changing the context here counts from the next ▶. */
function wireModes() {
  const FAIL = (what: string, err: unknown): ProfileResult => {
    log(`modos: no pude ${what}:`, (err as Error).message);
    return { ok: false, message: `No pude ${what} en este computador.` };
  };
  ipcMain.handle('modes:get', () => modesFile.get());
  ipcMain.handle('modes:set-context', (_e, mode: unknown, text: unknown): ProfileResult => {
    if (!isMode(mode)) return { ok: false, message: 'Ese modo no existe.' };
    try {
      modesFile.set(mode, typeof text === 'string' ? text : '');
      return { ok: true };
    } catch (err) {
      return FAIL('guardar el contexto', err);
    }
  });
  ipcMain.handle('modes:clear', (_e, mode: unknown): ProfileResult => {
    if (!isMode(mode)) return { ok: false, message: 'Ese modo no existe.' };
    try {
      modesFile.clear(mode);
      log(`modos: contexto de ${MODE_LABEL[mode]} borrado`);
      return { ok: true };
    } catch (err) {
      return FAIL('borrar el contexto', err);
    }
  });
}

/** How far the settings pushed the window to the right when they widened it against the edge of the screen (or to
 *  the left, against the other edge), to put the column back where it was when they close. */
let pushedRight = 0;

/** The window takes the size its content asks for, inside the screen it is on. The column stays in place: the settings
 *  open and close on its left side (Phase 8). */
function fitOverlay(width: number, height: number) {
  if (!overlay) return;
  const b = overlay.getBounds();
  const wa = screen.getDisplayMatching(b).workArea;
  const w = Math.max(200, Math.min(Math.ceil(width), wa.width));
  const h = Math.max(60, Math.min(Math.ceil(height), wa.height));
  if (w === b.width) {
    if (h !== b.height) overlay.setSize(w, h);
    return;
  }
  const growing = w > b.width;
  // Same right edge as now; shrinking also undoes the push of the last widening.
  let x = b.x + b.width - w;
  if (!growing) x -= pushedRight;
  const fitted = Math.min(Math.max(x, wa.x), wa.x + wa.width - w);
  pushedRight = growing ? fitted - x : 0;
  // Opening, the settings also come down below the screen's edge if the window was low: it moves up to fit.
  const y = growing ? Math.max(wa.y, Math.min(b.y, wa.y + wa.height - h)) : b.y;
  overlay.setBounds({ x: fitted, y, width: w, height: h });
}

/** The handlers of the Central (Phase 8): the logic is in src/store/central.ts; here, only what main knows. */
function wireCentral() {
  const liveId = () => state.meeting?.id ?? null;
  const FAIL: CentralResult = { ok: false, message: 'No pude leer la base de reuniones.' };
  /** A read or a change in the base that fails is logged and answered with `fallback`: the overlay keeps working. */
  const run = <T>(what: string, fn: (s: Store) => T, fallback: T): T => {
    if (!store) return fallback;
    try {
      return fn(store);
    } catch (err) {
      log(`central: no pude ${what}:`, (err as Error).message);
      return fallback;
    }
  };
  const idOf = (v: unknown) => (Number.isInteger(v) ? (v as number) : -1);
  ipcMain.handle('central:list', () => run('listar las reuniones', (s) => listMeetings(s, liveId()), []));
  ipcMain.handle('central:search', (_e, text: unknown) =>
    run('buscar', (s) => searchMeetings(s, String(text ?? '').slice(0, 200), liveId()), []),
  );
  ipcMain.handle('central:get', (_e, id: unknown) =>
    run('leer la reunión', (s) => withBriefWork(meetingDetail(s, idOf(id), liveId())), null),
  );
  // «Generar brief» and «Regenerar» (entry 108): the number is checked like the others; briefInput checks the rest.
  ipcMain.handle('central:brief', (_e, id: unknown) => requestBrief(idOf(id)));
  ipcMain.handle('central:update', (_e, id: unknown, patch: MeetingPatch | undefined) => {
    const n = idOf(id);
    const clean: MeetingPatch = {
      title: typeof patch?.title === 'string' ? patch.title : undefined,
      guests: Array.isArray(patch?.guests) ? patch.guests.map(String) : undefined,
      goal: typeof patch?.goal === 'string' ? patch.goal : undefined,
    };
    const r = run('cambiar la reunión', (s) => updateMeeting(s, n, clean), FAIL);
    if (!r.ok) return r;
    // The bar and the card «Reunión guardada» show the new title too.
    const title = store?.meeting(n)?.title;
    if (title && state.meeting?.id === n) state.meeting = { ...state.meeting, title };
    if (title && state.saved?.id === n) state.saved = { ...state.saved, title };
    // The goal of the meeting in progress, changed from the Central: the live view and the next requests know it.
    if (clean.goal !== undefined && state.meeting?.id === n) liveGoal(cleanGoal(clean.goal));
    pushState();
    notifyCentral();
    return r;
  });
  ipcMain.handle('central:delete', (_e, id: unknown) => {
    const n = idOf(id);
    const r = run('borrar la reunión', (s) => deleteMeeting(s, n, liveId()), FAIL);
    if (!r.ok) return r;
    deleted.add(n);
    // A brief on its way for it is dropped.
    briefMaker.cancel(n);
    log(`reunión ${n} borrada desde la Central`);
    if (state.saved?.id === n) {
      state.saved = null;
      pushState();
    }
    notifyCentral();
    return r;
  });
  // To Downloads with no dialog: a save dialog is a normal window, and it would show in a shared screen. The test mode
  // writes next to its audio instead, never in the user's Downloads.
  ipcMain.handle('central:export', (_e, id: unknown) => {
    const dir = testDir ? path.join(testDir, 'descargas') : app.getPath('downloads');
    const r = run('exportar la reunión', (s) => exportMeeting(s, idOf(id), dir), FAIL);
    if (r.ok) log(`reunión ${idOf(id)} exportada a ${r.file}`);
    return r;
  });
  // «Exportar PDF» (Phase 10b): also to Downloads with no dialog, and nothing is sent anywhere.
  ipcMain.handle('central:export-pdf', async (_e, id: unknown) => {
    const r = await exportBriefPdf(idOf(id), testDir ? path.join(testDir, 'descargas') : app.getPath('downloads'));
    if (r.ok) log(`brief de la reunión ${idOf(id)} exportado a ${r.file}`);
    return r;
  });
}

// ---- «Exportar PDF» (Phase 10b, entry 117): the sheet of the brief with the brand, printed by Chromium. ----

/** One PDF at a time: a second press while one is being made waits for it. */
let pdfQueue: Promise<unknown> = Promise.resolve();

/**
 * The sheet of the brief as a PDF in `dir`, with the name of the .md and «.pdf». A hidden window of its own, with no
 * scripts and no preload, loads the sheet (shared/sheet.ts) from a temporary file and Chromium prints it
 * (webContents.printToPDF): no dependencies, the fonts are the system's and go embedded, and nothing leaves the
 * computer. The window is never shown, so it is not on a shared screen either.
 */
function exportBriefPdf(id: number, dir: string): Promise<ExportResult> {
  const job = pdfQueue.then(() => makeBriefPdf(id, dir));
  pdfQueue = job.catch(() => undefined);
  return job;
}

async function makeBriefPdf(id: number, dir: string): Promise<ExportResult> {
  let m: MeetingDetail | null = null;
  try {
    m = store ? meetingDetail(store, id, state.meeting?.id ?? null) : null;
  } catch (err) {
    log('pdf: no pude leer la reunión:', (err as Error).message);
    return { ok: false, message: 'No pude leer la base de reuniones.' };
  }
  if (!m) return { ok: false, message: 'Esa reunión ya no está en este computador.' };
  if (m.live) return { ok: false, message: 'La reunión sigue en curso: el brief se arma cuando termina.' };
  const brief = m.brief ? parseBrief(m.brief.text).brief : null;
  if (!brief) return { ok: false, message: 'Esta reunión todavía no tiene brief: pulsa «Generar brief».' };
  const logo = profileFile.logoData();
  const html = sheetHtml(sheetModel(m, brief, profileFile.getBrand(), profileFile.get()), logo ? logoDataUrl(logo.kind, logo.data) : null);
  let tmp: string | null = null;
  let win: BrowserWindow | null = null;
  try {
    // A file, not a data: URL: with a logo of 2 MB the page passes the length a URL may have.
    tmp = fs.mkdtempSync(path.join(app.getPath('temp'), 'pista-pdf-'));
    const page = path.join(tmp, 'brief.html');
    fs.writeFileSync(page, html);
    win = new BrowserWindow({
      show: false,
      skipTaskbar: true,
      width: 794,
      height: 1123,
      webPreferences: { javascript: false, sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false },
    });
    // Nothing in the sheet opens or goes anywhere.
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    await win.loadFile(page);
    const pdf = await win.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true });
    return saveExport(dir, exportName(m.title, m.startedAt).replace(/\.md$/, ''), 'pdf', pdf);
  } catch (err) {
    log('pdf: no pude armarlo:', (err as Error).message);
    return { ok: false, message: `No pude armar el PDF: ${(err as Error).message}` };
  } finally {
    win?.destroy();
    if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** What the test summary says of a PDF: the file, its size and its pages (counted in the file, without a reader). */
async function pdfResult(r: ExportResult) {
  if (!r.ok) return { ok: false as const, problema: r.message };
  const bytes = fs.readFileSync(r.file);
  const text = bytes.toString('latin1');
  return {
    ok: true as const,
    archivo: r.file,
    bytes: bytes.length,
    esPdf: text.startsWith('%PDF-'),
    paginas: (text.match(/\/Type\s*\/Page[^s]/g) ?? []).length,
    marca: profileFile.getBrand(),
    // The fonts the PDF carries inside (a subset of each), by their name.
    fuentes: [...new Set((text.match(/\/FontName\s*\/[A-Z]{6}\+([^\s/]+)/g) ?? []).map((f) => f.replace(/.*\+/, '')))],
  };
}

/** --pdf-de-prueba: «Exportar PDF» of the newest meeting with a brief in a copy of an earlier run's base, and quit. */
async function runPdfTest(folder: string) {
  const out = path.join(folder, 'resultado-pdf.json');
  const tmp = fs.mkdtempSync(path.join(app.getPath('temp'), 'pista-pdf-prueba-'));
  let result: unknown;
  try {
    const copy = path.join(tmp, 'pista.db');
    fs.copyFileSync(path.join(folder, 'pista-prueba.db'), copy);
    store = new Store(copy);
    const withBrief = listMeetings(store, null).find((m) => store!.latestDocument(m.id, 'brief'));
    if (!withBrief) result = { ok: false, problema: 'La base no tiene ninguna reunión con brief.' };
    else {
      const t0 = Date.now();
      const r = await exportBriefPdf(withBrief.id, path.join(folder, 'descargas'));
      result = { reunion: withBrief.title, ms: Date.now() - t0, ...(await pdfResult(r)) };
    }
  } catch (err) {
    result = { ok: false, problema: (err as Error).message };
  }
  store?.close();
  store = null;
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.writeFileSync(out, JSON.stringify(result, null, 2));
  log('pdf de prueba:', JSON.stringify(result));
  app.exit(0);
}

// ---- The profile (Phase 10a, entries 115 and 119): the module Perfil, its documents and «Resumir». ----

/** Documents being summarized, with what cancels them. */
const summarizing = new Map<string, AbortController>();
/** Why the last «Resumir» of a document failed. */
const summaryProblems = new Map<string, string>();

const profileView = (): ProfileView => ({
  profile: profileFile.get(),
  busy: [...summarizing.keys()],
  problems: Object.fromEntries(summaryProblems),
  hasBrain: !!brain,
  brand: profileFile.getBrand(),
});

/** The profile changed: the module reads again, and the meeting in progress uses it from the next request. */
function profileChanged() {
  if (state.meeting) notetaker.setContext({ profile: profileFile.get(), goal: state.meeting.goal });
  toOverlay({ type: 'profile-changed' });
}

/** «Resumir»: Claude reads the copy once; its summary becomes what travels (entry 115). */
function summarize(id: string): ProfileResult {
  if (summarizing.has(id)) return { ok: true };
  if (!brain) return { ok: false, message: 'Para resumir, conecta Claude.' };
  const doc = profileFile.get().docs.find((d) => d.id === id);
  const data = doc && profileFile.docData(id);
  if (!doc || !data) return { ok: false, message: 'Ese archivo ya no está. Quítalo y vuelve a agregarlo.' };
  const abort = new AbortController();
  summarizing.set(id, abort);
  summaryProblems.delete(id);
  log(`perfil: resumiendo «${doc.name}» (${doc.kind}, ${Math.round(doc.bytes / 1024)} KB)`);
  void summarizeDoc(brain, { name: doc.name, kind: doc.kind, data }, { signal: abort.signal })
    .then((r) => {
      if (abort.signal.aborted) return;
      if (!profileFile.setSummary(id, r.text)) return;
      log(`perfil: «${doc.name}» resumido en ${r.ms} ms, ${r.text.length} caracteres, ${r.costUsd.toFixed(5)} USD${r.cut ? ' (cortado en su tope)' : ''}`);
    })
    .catch((e: unknown) => {
      if (abort.signal.aborted) return;
      const message =
        e instanceof DocError || e instanceof BrainError
          ? e.message
          : 'No pude resumir ese archivo. Prueba de nuevo.';
      summaryProblems.set(id, message);
      log(`perfil: no pude resumir «${doc.name}»:`, e instanceof Error ? e.message : String(e));
      if (e instanceof BrainError && e.kind === 'key') {
        state.brainProblem = e.message;
        useBrainKey(null);
      }
    })
    .finally(() => {
      if (summarizing.get(id) === abort) summarizing.delete(id);
      profileChanged();
    });
  profileChanged();
  return { ok: true };
}

function wireProfile() {
  const FAIL = (what: string, err: unknown): ProfileResult => {
    log(`perfil: no pude ${what}:`, (err as Error).message);
    return { ok: false, message: `No pude ${what}.` };
  };
  const idOf = (v: unknown) => (typeof v === 'string' ? v : '');
  ipcMain.handle('profile:get', () => profileView());
  ipcMain.handle('profile:save', (_e, fields: Partial<ProfileFields> | undefined): ProfileResult => {
    try {
      profileFile.setFields(fields && typeof fields === 'object' ? fields : {});
      profileChanged();
      return { ok: true };
    } catch (err) {
      return FAIL('guardar tu perfil', err);
    }
  });
  ipcMain.handle('profile:add-doc', (_e, name: unknown, data: unknown): ProfileResult => {
    const n = typeof name === 'string' ? name : '';
    if (!(data instanceof Uint8Array)) return { ok: false, message: 'No pude leer el archivo.' };
    try {
      const kind = docKind(n);
      // A short .txt or .md goes as it is, with no call (entry 119).
      const direct = kind ? directText(kind, data) : null;
      const r = profileFile.addDoc(n, data, direct, Date.now());
      if (!r.ok) return r;
      log(`perfil: «${r.doc.name}» agregado${r.doc.direct ? ' (texto corto, va tal cual)' : ''}`);
      profileChanged();
      return { ok: true };
    } catch (err) {
      return err instanceof DocError ? { ok: false, message: err.message } : FAIL('agregar el archivo', err);
    }
  });
  ipcMain.handle('profile:summarize', (_e, id: unknown) => summarize(idOf(id)));
  ipcMain.handle('profile:set-summary', (_e, id: unknown, text: unknown): ProfileResult => {
    try {
      if (!profileFile.setSummary(idOf(id), typeof text === 'string' ? text : '')) return { ok: false, message: 'Ese archivo ya no está.' };
      profileChanged();
      return { ok: true };
    } catch (err) {
      return FAIL('guardar el resumen', err);
    }
  });
  ipcMain.handle('profile:remove-doc', (_e, id: unknown): ProfileResult => {
    const n = idOf(id);
    summarizing.get(n)?.abort();
    summarizing.delete(n);
    summaryProblems.delete(n);
    try {
      profileFile.removeDoc(n);
      profileChanged();
      return { ok: true };
    } catch (err) {
      return FAIL('quitar el archivo', err);
    }
  });
  // Marca (Phase 10b): kept in perfil.json, apart from the profile. It never goes to Claude.
  ipcMain.handle('profile:set-brand', (_e, patch: BrandPatch | undefined): ProfileResult => {
    try {
      const p = patch && typeof patch === 'object' ? patch : {};
      profileFile.setBrand({
        ...(typeof p.main === 'string' ? { main: p.main } : {}),
        ...(typeof p.accent === 'string' ? { accent: p.accent } : {}),
        ...(typeof p.font === 'string' ? { font: p.font } : {}),
      });
      toOverlay({ type: 'profile-changed' });
      return { ok: true };
    } catch (err) {
      return FAIL('guardar la marca', err);
    }
  });
  ipcMain.handle('profile:set-logo', (_e, name: unknown, data: unknown): ProfileResult => {
    if (!(data instanceof Uint8Array)) return { ok: false, message: 'No pude leer el archivo.' };
    try {
      const r = profileFile.setLogo(typeof name === 'string' ? name : '', data, Date.now());
      if (!r.ok) return r;
      log(`marca: logo ${r.logo.kind}, ${Math.round(r.logo.bytes / 1024)} KB`);
      toOverlay({ type: 'profile-changed' });
      return { ok: true };
    } catch (err) {
      return FAIL('guardar el logo', err);
    }
  });
  ipcMain.handle('profile:remove-logo', (): ProfileResult => {
    try {
      profileFile.removeLogo();
      toOverlay({ type: 'profile-changed' });
      return { ok: true };
    } catch (err) {
      return FAIL('quitar el logo', err);
    }
  });
  ipcMain.handle('profile:logo', (): string | null => {
    const logo = profileFile.logoData();
    return logo ? logoDataUrl(logo.kind, logo.data) : null;
  });
  ipcMain.handle('profile:clear', (): ProfileResult => {
    for (const a of summarizing.values()) a.abort();
    summarizing.clear();
    summaryProblems.clear();
    try {
      profileFile.clear();
      log('perfil borrado');
      profileChanged();
      return { ok: true };
    } catch (err) {
      return FAIL('borrar tu perfil', err);
    }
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
    syncListening();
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
    ['CommandOrControl+Alt+M', playPause],
    // Not Ctrl+Enter: in Teams and Slack that sends the message (entry 80).
    [
      'CommandOrControl+Alt+Enter',
      () => {
        shortcutHits++;
        const s = suggest('atajo');
        // In the test mode a press of the shortcut counts like the others, so «una sugerencia por pulsación» holds.
        if (testDir) void s.then((sugerencia) => presses.push({ en: -1, esperaMs: 0, sugerencia }));
      },
    ],
  ];
  for (const [acc, fn] of keys) if (!globalShortcut.register(acc, fn)) log(`no pude registrar el atajo ${acc}`);
}

app.whenReady().then(() => {
  if (pdfTestDir) return void runPdfTest(pdfTestDir);
  // A second copy only hands over to the first one (second-instance) and quits: it must not touch the base, where
  // closing «orphan» meetings would close the one in progress.
  if (!app.hasSingleInstanceLock()) return;
  wirePermissions();
  openStore();
  wireIpc();
  const env = (n: string) => process.env[n]?.trim() || null;
  // In the test mode the keys of scripts/con-claves.ps1 come first: another Groq key can be used when the saved one
  // has used up its free limit (entry 54).
  const key = (saved: string | null, fromEnv: string | null) => (testDir ? (fromEnv ?? saved) : (saved ?? fromEnv));
  useKey(key(readKey('groq'), env('PISTA_KEY_GROQ')));
  useBrainKey(key(readKey('anthropic'), env('PISTA_KEY_ANTHROPIC')));
  if (needsWelcome()) createWelcome();
  createOverlay();
  createEngine();
  wireShortcuts();
  createTray({
    isShown: () => !!overlay?.isVisible(),
    toggle: toggleOverlay,
    meeting: () => (!state.meeting ? 'none' : state.paused ? 'paused' : 'live'),
    playPause,
    end: () => void endMeeting(),
    openCentral: () => {
      if (welcome) return welcome.focus();
      if (overlay && !overlay.isVisible()) void fadeIn(overlay);
      toOverlay({ type: 'open-settings', module: 'central' });
    },
  });
});

// Opening Pista.exe while it already runs in the background brings the window back.
app.on('second-instance', () => {
  if (welcome) return welcome.focus();
  if (overlay && !overlay.isVisible()) void fadeIn(overlay);
});

// Quitting Pista with the meeting open ends it first (entry 81), so it is saved with its end.
let quitting = false;
app.on('before-quit', (e) => {
  if (quitting || !state.meeting) return;
  e.preventDefault();
  quitting = true;
  void endMeeting().finally(() => app.quit());
});

app.on('will-quit', () => {
  // «Mis notas» written in the last half second (the draft, with no meeting) are not lost.
  if (myNotesTimer) saveMyNotes();
  notetaker.stop();
  briefMaker.stop();
  for (const a of summarizing.values()) a.abort();
  warmer.stop();
  earWarmer.stop();
  globalShortcut.unregisterAll();
  store?.close();
});
// The PDF test closes its hidden window before writing its summary: it quits on its own.
app.on('window-all-closed', () => !pdfTestDir && app.quit());
