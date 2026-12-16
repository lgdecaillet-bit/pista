// Where the meetings are kept (entries 14 and 81 of the bitácora): one SQLite file on this computer,
// %APPDATA%\pista\pista.db, with node:sqlite (no extra dependency). Each meeting is a «package»: its lines, its
// suggestions, its notes (Phase 7) and its documents (the brief, Phase 9). Deleting a meeting deletes all of it.
//
// No Electron here, so vitest can test it on plain Node.
import { DatabaseSync } from 'node:sqlite';
import { MONTHS } from '../shared/format';
import type { Speaker } from '../shared/ipc';
import { storedMode, type MeetingMode } from '../shared/modes';

/** How Pista thinks during the meeting (Phase 10c): General or Consultoría. The column `mode` was there since Phase 6,
 *  with 'consultoria' by default, so the old meetings are of Consultoría and there is no migration. */
export type { MeetingMode };

export interface Meeting {
  id: number;
  title: string;
  mode: MeetingMode;
  /** ms since 1970. */
  startedAt: number;
  /** null while it is in progress. */
  endedAt: number | null;
  guests: string[];
  /** The AI note-taker of Phase 7: on or off for this meeting (off unless asked: entry 96). */
  annotator: boolean;
}

export interface StoredLine {
  id: number;
  meetingId: number;
  speaker: Speaker;
  /** Seconds since the meeting started. */
  start: number;
  end: number;
  text: string;
}

export interface StoredSuggestion {
  id: number;
  meetingId: number;
  /** When «Sugerir» was pressed, ms since 1970. */
  at: number;
  /** What they asked; '' when nothing direct. */
  question: string;
  text: string;
  costUsd: number;
  /** The model that wrote it, by its name for people; null if unknown. */
  model: string | null;
}

/** «Mis notas», «Notas de Pista», since Phase 10a the goal of the meeting (entry 116) and since Phase 10c the copy of
 *  the context of its mode it started with (entry 129): kinds, so no migration. The goal and the context are not notes
 *  for the counts. */
export type NoteKind = 'mias' | 'ia' | 'objetivo' | 'contexto';
export type DocumentKind = 'brief';

export interface StoredDocument {
  id: number;
  meetingId: number;
  kind: DocumentKind;
  /** The brief as kept (shared/brief.ts). */
  body: string;
  /** The model's id («claude-haiku-5-5»); null if unknown. */
  model: string | null;
  costUsd: number;
  /** When it was made, ms since 1970. */
  at: number;
}

export interface SearchHit {
  meetingId: number;
  lineId: number;
  /** The line with the words found between «[» and «]». */
  snippet: string;
}

export interface MeetingCounts {
  lines: number;
  suggestions: number;
  /** Notes with something written: «Mis notas», «Notas de Pista», or both (Phase 7). */
  notes: number;
}

const SCHEMA = `
-- AUTOINCREMENT everywhere: an id is never reused after a delete, so a late result or a reference to a deleted
-- meeting or line can never land on a newer one.
CREATE TABLE IF NOT EXISTS meetings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'consultoria',
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  guests TEXT NOT NULL DEFAULT '[]',
  annotator INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  meeting_id INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  speaker TEXT NOT NULL,
  start_s REAL NOT NULL,
  end_s REAL NOT NULL,
  text TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS lines_meeting ON lines(meeting_id, start_s);
-- Search inside the transcripts. remove_diacritics: «reunion» finds «reunión».
CREATE VIRTUAL TABLE IF NOT EXISTS lines_fts USING fts5(
  text, content='lines', content_rowid='id', tokenize='unicode61 remove_diacritics 2'
);
CREATE TRIGGER IF NOT EXISTS lines_ai AFTER INSERT ON lines BEGIN
  INSERT INTO lines_fts(rowid, text) VALUES (new.id, new.text);
END;
CREATE TRIGGER IF NOT EXISTS lines_ad AFTER DELETE ON lines BEGIN
  INSERT INTO lines_fts(lines_fts, rowid, text) VALUES ('delete', old.id, old.text);
END;
CREATE TRIGGER IF NOT EXISTS lines_au AFTER UPDATE OF text ON lines BEGIN
  INSERT INTO lines_fts(lines_fts, rowid, text) VALUES ('delete', old.id, old.text);
  INSERT INTO lines_fts(rowid, text) VALUES (new.id, new.text);
END;
CREATE TABLE IF NOT EXISTS suggestions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  meeting_id INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  at INTEGER NOT NULL,
  question TEXT NOT NULL,
  text TEXT NOT NULL,
  model TEXT,
  cost_usd REAL NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS suggestions_meeting ON suggestions(meeting_id, at);
-- Phase 7: «Mis notas» and «Notas de Pista». The kinds are checked in TypeScript, not with CHECK: a later phase can
-- add one without rebuilding the table.
CREATE TABLE IF NOT EXISTS notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  meeting_id INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL,
  UNIQUE (meeting_id, kind)
);
-- Phase 9: the brief, in markdown.
CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  meeting_id INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  body TEXT NOT NULL,
  model TEXT,
  cost_usd REAL NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
`;

/** The version of the schema above. A later phase that changes it adds a step in migrate(). */
const SCHEMA_VERSION = 1;

type Row = Record<string, unknown>;

/** The default title (entry 89): «Reunión del 14 dic, 11:02», in the computer's time zone. */
export function defaultTitle(at: number): string {
  const d = new Date(at);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `Reunión del ${d.getDate()} ${MONTHS[d.getMonth()]}, ${hh}:${mm}`;
}

/** What the user typed, as an FTS5 query: every word must appear, each one also as the start of a longer word. */
export function ftsQuery(text: string): string | null {
  const terms = text
    .normalize('NFC')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map((w) => `"${w}"*`);
  return terms.length ? terms.join(' ') : null;
}

export class Store {
  private readonly db: DatabaseSync;
  private closed = false;

  /** `file`: the path of the database, or ':memory:' (tests, and the test mode without --reunion). */
  constructor(file: string) {
    this.db = new DatabaseSync(file);
    this.db.exec('PRAGMA foreign_keys = ON;');
    if (file !== ':memory:') this.db.exec('PRAGMA journal_mode = WAL;');
    this.migrate();
  }

  /** Closing twice is harmless (the quit path and the tests may both close it). */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.db.close();
  }

  // ---- Meetings ----

  startMeeting(o: { startedAt: number; title?: string; mode?: MeetingMode; annotator?: boolean }): Meeting {
    const title = o.title ?? defaultTitle(o.startedAt);
    const mode = o.mode ?? 'consultoria';
    const annotator = o.annotator ?? false;
    const r = this.db
      .prepare('INSERT INTO meetings (title, mode, started_at, annotator) VALUES (?, ?, ?, ?)')
      .run(title, mode, o.startedAt, annotator ? 1 : 0);
    return { id: Number(r.lastInsertRowid), title, mode, startedAt: o.startedAt, endedAt: null, guests: [], annotator };
  }

  endMeeting(id: number, endedAt: number): void {
    this.db.prepare('UPDATE meetings SET ended_at = ? WHERE id = ? AND ended_at IS NULL').run(endedAt, id);
  }

  /**
   * Meetings that never got their end (Pista was closed by force, or the computer turned off): they end at their
   * last line or suggestion, or where they started. Returns how many were closed.
   */
  endOrphans(): number {
    const r = this.db
      .prepare(
        `UPDATE meetings SET ended_at = MAX(
           started_at,
           COALESCE((SELECT started_at + CAST(MAX(l.end_s) * 1000 AS INTEGER) FROM lines l WHERE l.meeting_id = meetings.id), 0),
           COALESCE((SELECT MAX(s.at) FROM suggestions s WHERE s.meeting_id = meetings.id), 0)
         ) WHERE ended_at IS NULL`,
      )
      .run();
    return Number(r.changes);
  }

  meeting(id: number): Meeting | null {
    const row = this.db.prepare('SELECT * FROM meetings WHERE id = ?').get(id) as Row | undefined;
    return row ? toMeeting(row) : null;
  }

  /** All meetings, newest first. */
  meetings(): Meeting[] {
    return (this.db.prepare('SELECT * FROM meetings ORDER BY started_at DESC, id DESC').all() as Row[]).map(toMeeting);
  }

  renameMeeting(id: number, title: string): void {
    this.db.prepare('UPDATE meetings SET title = ? WHERE id = ?').run(title, id);
  }

  setGuests(id: number, guests: string[]): void {
    this.db.prepare('UPDATE meetings SET guests = ? WHERE id = ?').run(JSON.stringify(guests), id);
  }

  setAnnotator(id: number, on: boolean): void {
    this.db.prepare('UPDATE meetings SET annotator = ? WHERE id = ?').run(on ? 1 : 0, id);
  }

  /** Deletes the meeting with everything in it: lines, suggestions, notes and documents. */
  deleteMeeting(id: number): void {
    this.db.prepare('DELETE FROM meetings WHERE id = ?').run(id);
  }

  /** All meetings with their counts, newest first, in one query (the list of the Central, Phase 8). */
  meetingsWithCounts(): (Meeting & MeetingCounts)[] {
    const rows = this.db
      .prepare(
        `SELECT m.*,
           (SELECT count(*) FROM lines l WHERE l.meeting_id = m.id) AS n_lines,
           (SELECT count(*) FROM suggestions s WHERE s.meeting_id = m.id) AS n_suggestions,
           (SELECT count(*) FROM notes n WHERE n.meeting_id = m.id AND n.kind IN ('mias', 'ia') AND trim(n.body) <> '') AS n_notes
         FROM meetings m ORDER BY m.started_at DESC, m.id DESC`,
      )
      .all() as Row[];
    return rows.map((r) => ({ ...toMeeting(r), lines: Number(r.n_lines), suggestions: Number(r.n_suggestions), notes: Number(r.n_notes) }));
  }

  counts(id: number): MeetingCounts {
    const n = (table: string) =>
      Number((this.db.prepare(`SELECT count(*) AS n FROM ${table} WHERE meeting_id = ?`).get(id) as Row).n);
    const notes = Number((this.db.prepare("SELECT count(*) AS n FROM notes WHERE meeting_id = ? AND kind IN ('mias', 'ia') AND trim(body) <> ''").get(id) as Row).n);
    return { lines: n('lines'), suggestions: n('suggestions'), notes };
  }

  // ---- Lines ----

  addLine(meetingId: number, l: { speaker: Speaker; start: number; end: number; text: string }): number {
    const r = this.db
      .prepare('INSERT INTO lines (meeting_id, speaker, start_s, end_s, text) VALUES (?, ?, ?, ?, ?)')
      .run(meetingId, l.speaker, l.start, l.end, l.text);
    return Number(r.lastInsertRowid);
  }

  removeLines(ids: number[]): void {
    if (!ids.length) return;
    const del = this.db.prepare('DELETE FROM lines WHERE id = ?');
    this.tx(() => ids.forEach((id) => del.run(id)));
  }

  lines(meetingId: number): StoredLine[] {
    return (
      this.db.prepare('SELECT * FROM lines WHERE meeting_id = ? ORDER BY start_s, id').all(meetingId) as Row[]
    ).map((r) => ({
      id: Number(r.id),
      meetingId: Number(r.meeting_id),
      speaker: r.speaker as Speaker,
      start: Number(r.start_s),
      end: Number(r.end_s),
      text: String(r.text),
    }));
  }

  /** Lines that have every word of `text`, accents or not, newest meeting first. */
  search(text: string, limit = 50): SearchHit[] {
    const q = ftsQuery(text);
    if (!q) return [];
    const rows = this.db
      .prepare(
        `SELECT l.meeting_id, l.id, snippet(lines_fts, 0, '[', ']', '…', 12) AS snip
         FROM lines_fts JOIN lines l ON l.id = lines_fts.rowid JOIN meetings m ON m.id = l.meeting_id
         WHERE lines_fts MATCH ? ORDER BY m.started_at DESC, l.start_s LIMIT ?`,
      )
      .all(q, limit) as Row[];
    return rows.map((r) => ({ meetingId: Number(r.meeting_id), lineId: Number(r.id), snippet: String(r.snip) }));
  }

  // ---- Suggestions ----

  addSuggestion(meetingId: number, s: { at: number; question: string; text: string; costUsd: number; model?: string | null }): number {
    const r = this.db
      .prepare('INSERT INTO suggestions (meeting_id, at, question, text, model, cost_usd) VALUES (?, ?, ?, ?, ?, ?)')
      .run(meetingId, s.at, s.question, s.text, s.model ?? null, s.costUsd);
    return Number(r.lastInsertRowid);
  }

  suggestions(meetingId: number): StoredSuggestion[] {
    return (
      this.db.prepare('SELECT * FROM suggestions WHERE meeting_id = ? ORDER BY at, id').all(meetingId) as Row[]
    ).map((r) => ({
      id: Number(r.id),
      meetingId: Number(r.meeting_id),
      at: Number(r.at),
      question: String(r.question),
      text: String(r.text),
      costUsd: Number(r.cost_usd),
      model: r.model === null ? null : String(r.model),
    }));
  }

  // ---- Notes (Phase 7) and documents (Phase 9) ----

  setNote(meetingId: number, kind: NoteKind, body: string, at: number): void {
    this.db
      .prepare(
        `INSERT INTO notes (meeting_id, kind, body, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (meeting_id, kind) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at`,
      )
      .run(meetingId, kind, body, at);
  }

  note(meetingId: number, kind: NoteKind): string | null {
    const r = this.db.prepare('SELECT body FROM notes WHERE meeting_id = ? AND kind = ?').get(meetingId, kind) as Row | undefined;
    return r ? String(r.body) : null;
  }

  addDocument(meetingId: number, d: { kind: DocumentKind; body: string; model: string | null; costUsd: number; at: number }): number {
    const r = this.db
      .prepare('INSERT INTO documents (meeting_id, kind, body, model, cost_usd, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(meetingId, d.kind, d.body, d.model, d.costUsd, d.at);
    return Number(r.lastInsertRowid);
  }

  /**
   * Keeps a document of that kind as the meeting's only one: «Regenerar» replaces the brief, so the table never grows
   * with old ones (entry 109). Both steps in one transaction: a failure leaves the old one.
   */
  replaceDocument(meetingId: number, d: { kind: DocumentKind; body: string; model: string | null; costUsd: number; at: number }): number {
    let id = 0;
    this.tx(() => {
      this.db.prepare('DELETE FROM documents WHERE meeting_id = ? AND kind = ?').run(meetingId, d.kind);
      id = this.addDocument(meetingId, d);
    });
    return id;
  }

  /** The newest document of that kind of a meeting; null if it has none. */
  latestDocument(meetingId: number, kind: DocumentKind): StoredDocument | null {
    const r = this.db
      .prepare('SELECT * FROM documents WHERE meeting_id = ? AND kind = ? ORDER BY created_at DESC, id DESC LIMIT 1')
      .get(meetingId, kind) as Row | undefined;
    return r
      ? {
          id: Number(r.id),
          meetingId: Number(r.meeting_id),
          kind: String(r.kind) as DocumentKind,
          body: String(r.body),
          model: r.model === null ? null : String(r.model),
          costUsd: Number(r.cost_usd),
          at: Number(r.created_at),
        }
      : null;
  }

  /** How many documents of that kind a meeting has (tests: «Regenerar» must not pile them up). */
  countDocuments(meetingId: number, kind: DocumentKind): number {
    return Number((this.db.prepare('SELECT count(*) AS n FROM documents WHERE meeting_id = ? AND kind = ?').get(meetingId, kind) as Row).n);
  }

  /** FTS5's own check that the search index matches the lines; throws if it does not. For tests and diagnosis. */
  checkSearchIndex(): void {
    this.db.exec("INSERT INTO lines_fts(lines_fts, rank) VALUES ('integrity-check', 1)");
  }

  // ---- Inside ----

  private migrate(): void {
    const version = Number((this.db.prepare('PRAGMA user_version').get() as Row).user_version);
    if (version > SCHEMA_VERSION) throw new Error(`pista.db es de una versión más nueva de Pista (esquema ${version}).`);
    this.tx(() => this.db.exec(SCHEMA));
    if (version < SCHEMA_VERSION) this.db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  }

  private tx(fn: () => void): void {
    this.db.exec('BEGIN');
    try {
      fn();
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }
}

function toMeeting(r: Row): Meeting {
  let guests: string[] = [];
  try {
    const g = JSON.parse(String(r.guests));
    if (Array.isArray(g)) guests = g.map(String);
  } catch {
    // a broken list of guests is an empty one
  }
  return {
    id: Number(r.id),
    title: String(r.title),
    // A mode Pista does not know is read as Consultoría, the only one before Phase 10c.
    mode: storedMode(r.mode),
    startedAt: Number(r.started_at),
    endedAt: r.ended_at === null ? null : Number(r.ended_at),
    guests,
    annotator: Number(r.annotator) === 1,
  };
}
