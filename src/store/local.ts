// Two small things kept next to pista.db, outside the base (like bienvenida.json):
// - the draft of «Mis notas» written before ▶ (entry 89): a note in the base needs a meeting, and there is none yet.
//   When the meeting starts, the draft moves into it and the notebook starts empty for the next one.
// - the preferences that outlive a meeting: for now, whether the AI note-taker is on (entry 96: off the first time).
//
// No Electron here. A null file keeps everything in memory (the test mode, so it never touches the user's files).
import fs from 'node:fs';
import type { SettingsModule } from '../shared/ipc';
import type { Store } from './store';

function readJson(file: string | null): Record<string, unknown> | null {
  if (!file) return null;
  try {
    const v = JSON.parse(fs.readFileSync(file, 'utf8'));
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    // Missing or broken: as if it were not there.
    return null;
  }
}

function writeJson(file: string, value: unknown): void {
  // Written whole to a temporary file first: a crash halfway never leaves half a file.
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value));
  fs.renameSync(tmp, file);
}

/** «Mis notas» before ▶, in borrador-notas.json. */
export class NotesDraft {
  private text: string;

  constructor(private readonly file: string | null) {
    const v = readJson(file)?.texto;
    this.text = typeof v === 'string' ? v : '';
  }

  get(): string {
    return this.text;
  }

  /** Saves the draft; an empty one removes the file. */
  set(text: string): void {
    this.text = text;
    if (!this.file) return;
    if (!text.trim()) fs.rmSync(this.file, { force: true });
    else writeJson(this.file, { texto: text, guardado: new Date().toISOString() });
  }
}

/**
 * A meeting started: the draft becomes its «Mis notas» and the draft is emptied. Returns the text that moved ('' if
 * there was none). If the base fails, the draft stays, so nothing is lost.
 */
export function carryDraft(draft: NotesDraft, store: Store, meetingId: number, at: number): string {
  const text = draft.get();
  if (!text.trim()) return '';
  store.setNote(meetingId, 'mias', text, at);
  draft.set('');
  return text;
}

export interface Prefs {
  /** The switch «Anotador IA», for the next meetings. */
  annotator: boolean;
  /** The module the settings open on: the last one used (Phase 8). */
  module: SettingsModule;
}

/** Entry 96: the note-taker spends the user's credit without being asked, so it comes off. The settings open first
 *  on the Central, as in the mockup. */
export const DEFAULT_PREFS: Prefs = { annotator: false, module: 'central' };

const MODULES: readonly SettingsModule[] = ['central', 'conexiones'];

/** preferencias.json */
export class PrefsFile {
  private prefs: Prefs;

  constructor(private readonly file: string | null) {
    const v = readJson(file);
    this.prefs = {
      annotator: typeof v?.anotador === 'boolean' ? v.anotador : DEFAULT_PREFS.annotator,
      module: MODULES.includes(v?.ajustes as SettingsModule) ? (v!.ajustes as SettingsModule) : DEFAULT_PREFS.module,
    };
  }

  get(): Prefs {
    return { ...this.prefs };
  }

  set(p: Partial<Prefs>): void {
    this.prefs = { ...this.prefs, ...p };
    if (this.file) writeJson(this.file, { anotador: this.prefs.annotator, ajustes: this.prefs.module });
  }
}
