// Two small things kept next to pista.db, outside the base (like bienvenida.json):
// - the draft of «Mis notas» written before ▶ (entry 89): a note in the base needs a meeting, and there is none yet.
//   When the meeting starts, the draft moves into it and the notebook starts empty for the next one.
// - the preferences that outlive a meeting: for now, whether the AI note-taker is on (entry 96: off the first time).
// - the profile (Phase 10a): perfil.json, and a copy of each of its documents in the folder «perfil», to summarize
//   them again.
//
// No Electron here. A null file keeps everything in memory (the test mode, so it never touches the user's files).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { SettingsModule } from '../shared/ipc';
import { DOC_MAX_BYTES, EMPTY_PROFILE, cleanProfile, docKind, type Profile, type ProfileDoc } from '../shared/profile';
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

const MODULES: readonly SettingsModule[] = ['central', 'perfil', 'conexiones'];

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

/** What «Tú» edits: the profile without its documents. */
export type ProfileFields = Omit<Profile, 'docs'>;

export type AddDocResult = { ok: true; doc: ProfileDoc } | { ok: false; message: string };

/**
 * perfil.json and the folder «perfil» with the copies of the documents. A null file keeps everything in memory (the
 * test mode; `--perfil=archivo.json` starts it with that profile).
 */
export class ProfileFile {
  private profile: Profile;
  private readonly copies = new Map<string, Uint8Array>();

  constructor(
    private readonly file: string | null,
    private readonly dir: string | null,
    start?: unknown,
  ) {
    this.profile = cleanProfile(start ?? readJson(file) ?? EMPTY_PROFILE);
  }

  get(): Profile {
    return structuredClone(this.profile);
  }

  /** «Tú»: the fields, as they come (cleaned); the documents stay. */
  setFields(fields: Partial<ProfileFields>): Profile {
    this.profile = cleanProfile({ ...this.profile, ...fields, docs: this.profile.docs });
    this.write();
    return this.get();
  }

  /** A document added: checked, copied and listed. A short text goes as it is (`direct`, already its summary). */
  addDoc(name: string, data: Uint8Array, direct: string | null, at: number): AddDocResult {
    const kind = docKind(name);
    if (!kind) return { ok: false, message: 'Pista lee archivos .pdf, .docx, .txt o .md.' };
    if (data.byteLength > DOC_MAX_BYTES) return { ok: false, message: 'El archivo pesa más de 10 MB.' };
    if (!data.byteLength) return { ok: false, message: 'El archivo está vacío.' };
    const id = `${at.toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
    const doc: ProfileDoc = { id, name: path.basename(name).slice(0, 200), kind, bytes: data.byteLength, addedAt: at, summary: direct ?? '', direct: direct !== null };
    try {
      this.writeCopy(doc, data);
    } catch (e) {
      return { ok: false, message: `No pude guardar una copia del archivo: ${(e as Error).message}` };
    }
    this.profile.docs.push(doc);
    this.write();
    return { ok: true, doc: structuredClone(doc) };
  }

  /** The copy Pista keeps of a document; null if it is gone. */
  docData(id: string): Uint8Array | null {
    const doc = this.profile.docs.find((d) => d.id === id);
    if (!doc) return null;
    if (!this.dir) return this.copies.get(id) ?? null;
    try {
      return new Uint8Array(fs.readFileSync(this.copyPath(doc)));
    } catch {
      return null;
    }
  }

  /** The summary Claude wrote, or the one the user fixed. False if the document is gone. */
  setSummary(id: string, summary: string): boolean {
    const doc = this.profile.docs.find((d) => d.id === id);
    if (!doc) return false;
    doc.summary = cleanProfile({ docs: [{ ...doc, summary }] }).docs[0].summary;
    this.write();
    return true;
  }

  /** «Quitar»: the copy and the summary go. */
  removeDoc(id: string): boolean {
    const doc = this.profile.docs.find((d) => d.id === id);
    if (!doc) return false;
    this.profile.docs = this.profile.docs.filter((d) => d !== doc);
    this.copies.delete(id);
    if (this.dir) fs.rmSync(this.copyPath(doc), { force: true });
    this.write();
    return true;
  }

  /** «Borrar mi perfil»: the file, the copies and everything in memory. */
  clear(): void {
    this.profile = structuredClone(EMPTY_PROFILE);
    this.copies.clear();
    if (this.dir) fs.rmSync(this.dir, { recursive: true, force: true });
    if (this.file) fs.rmSync(this.file, { force: true });
  }

  private copyPath(doc: ProfileDoc): string {
    return path.join(this.dir!, `${doc.id}.${doc.kind}`);
  }

  private writeCopy(doc: ProfileDoc, data: Uint8Array): void {
    if (!this.dir) {
      this.copies.set(doc.id, data);
      return;
    }
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(this.copyPath(doc), data);
  }

  private write(): void {
    if (this.file) writeJson(this.file, this.profile);
  }
}