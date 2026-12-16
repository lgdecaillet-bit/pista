// The Central (Phase 8, entry 82 of the bitácora): what its handlers do with the saved meetings. Main only adds who is
// in progress (`liveId`) and where Downloads is. No Electron here, so vitest can test it on a temporary base.
import fs from 'node:fs';
import path from 'node:path';
import { clock, dayLabel, hhmm, isoDay, minutes } from '../shared/format';
import type { BriefInput } from '../brain/brief';
import { briefMarkdown, parseBrief } from '../shared/brief';
import type { CentralResult, ExportResult, MeetingDetail, MeetingPatch, MeetingSummary } from '../shared/ipc';
import { ALL_SECTIONS, parseNotes } from '../shared/notes';
import type { Meeting, MeetingCounts, Store } from './store';

export const TITLE_MAX = 120;
export const GUEST_MAX = 80;
export const GUESTS_MAX = 30;

const GONE = 'Esa reunión ya no está en este computador.';

/** Lowercase, without accents: «Reunión» and «reunion» are the same word for the search. */
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();

function summary(m: Meeting & MeetingCounts, liveId: number | null, hit: string | null = null): MeetingSummary {
  return {
    id: m.id,
    title: m.title,
    startedAt: m.startedAt,
    endedAt: m.endedAt,
    guests: m.guests,
    mode: m.mode,
    lines: m.lines,
    suggestions: m.suggestions,
    notes: m.notes,
    live: m.id === liveId,
    hit,
  };
}

/** Every meeting, newest first. `liveId`: the meeting in progress, if any. */
export function listMeetings(store: Store, liveId: number | null): MeetingSummary[] {
  return store.meetingsWithCounts().map((m) => summary(m, liveId));
}

/**
 * The meetings that have every word of `text` in their title or guests (accents or not, any part of a word), or in a
 * line of their transcript (FTS5: each word as the start of a word). The second ones carry the line found. Newest
 * first; an empty search is the whole list.
 */
export function searchMeetings(store: Store, text: string, liveId: number | null): MeetingSummary[] {
  const words = fold(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  if (!words.length) return listMeetings(store, liveId);
  const hitOf = new Map<number, string>();
  for (const h of store.search(text, 500)) if (!hitOf.has(h.meetingId)) hitOf.set(h.meetingId, h.snippet);
  const out: MeetingSummary[] = [];
  for (const m of store.meetingsWithCounts()) {
    const where = fold(`${m.title} ${m.guests.join(' ')}`);
    if (words.every((w) => where.includes(w))) out.push(summary(m, liveId));
    else if (hitOf.has(m.id)) out.push(summary(m, liveId, hitOf.get(m.id)!));
  }
  return out;
}

/** A meeting with everything kept in it; null if it is not there. */
export function meetingDetail(store: Store, id: number, liveId: number | null): MeetingDetail | null {
  const m = store.meeting(id);
  if (!m) return null;
  // The counts of lines and suggestions give way to the lists themselves.
  const { lines: _l, suggestions: _s, ...rest } = summary({ ...m, ...store.counts(id) }, liveId);
  return {
    ...rest,
    transcript: store.lines(id).map((l) => ({ id: l.id, speaker: l.speaker, start: l.start, text: l.text })),
    suggestions: store.suggestions(id).map((s) => ({ id: s.id, at: s.at, question: s.question, text: s.text, model: s.model })),
    goal: store.note(id, 'objetivo') ?? '',
    mine: store.note(id, 'mias') ?? '',
    ai: store.note(id, 'ia') ?? '',
    brief: briefOf(store, id),
    // Main fills this in: only it knows whether a brief is being made and whether there is a key.
    briefWork: { making: false, problem: null, needsKey: false },
  };
}

function briefOf(store: Store, id: number): MeetingDetail['brief'] {
  const d = store.latestDocument(id, 'brief');
  return d ? { text: d.body, model: d.model, costUsd: d.costUsd, at: d.at } : null;
}

/**
 * What «Generar brief» sends to Claude (entry 108), or why it cannot: the meeting must be there, have ended, and have
 * something to summarize (a transcript or notes).
 */
export function briefInput(store: Store, id: number, liveId: number | null): { ok: true; input: BriefInput } | { ok: false; message: string } {
  const m = store.meeting(id);
  if (!m) return { ok: false, message: GONE };
  if (id === liveId || m.endedAt === null) return { ok: false, message: 'El brief se arma cuando la reunión termina.' };
  const lines = store.lines(id).map((l) => ({ speaker: l.speaker, start: l.start, text: l.text }));
  const mine = store.note(id, 'mias') ?? '';
  const ai = store.note(id, 'ia') ?? '';
  if (!lines.length && !mine.trim() && !ai.trim())
    return { ok: false, message: 'Esta reunión no tiene transcripción ni notas: no hay con qué armar un brief.' };
  const goal = store.note(id, 'objetivo') ?? '';
  // The context of the mode does not go (entry 130): measured, the brief turned what «Yo» wrote there into open
  // questions nobody asked, and the brief is what goes to the client in the PDF. The meeting keeps its copy all the same.
  return {
    ok: true,
    input: { title: m.title, startedAt: m.startedAt, endedAt: m.endedAt, guests: m.guests, lines, mine, ai, goal, mode: m.mode },
  };
}

/** «martes 15 dic 2026, 11:02–11:05 (3 min)», or «…desde las 11:02 (en curso)». */
export function meetingWhen(m: { startedAt: number; endedAt: number | null }): string {
  const year = new Date(m.startedAt).getFullYear();
  return m.endedAt === null
    ? `${dayLabel(m.startedAt)} ${year}, desde las ${hhmm(m.startedAt)} (en curso)`
    : `${dayLabel(m.startedAt)} ${year}, ${hhmm(m.startedAt)}–${hhmm(m.endedAt)} (${minutes(m.startedAt, m.endedAt)} min)`;
}

/** A title as it is kept: one line, without spaces around, up to TITLE_MAX characters. '' is not a title. */
export const cleanTitle = (t: string) => oneLine(String(t ?? '')).slice(0, TITLE_MAX).trim();

export const GOAL_MAX = 300;
/** A goal as it is kept (Phase 10a): one line, up to GOAL_MAX characters. '' is «no goal». */
export const cleanGoal = (t: unknown) => oneLine(typeof t === 'string' ? t : '').slice(0, GOAL_MAX).trim();

/** Guests as they are kept: one line each, no empty ones, no repeats (accents and case aside), up to GUESTS_MAX. */
export function cleanGuests(list: unknown[]): string[] {
  const out: string[] = [];
  for (const g of list) {
    const name = oneLine(String(g ?? '')).slice(0, GUEST_MAX).trim();
    if (name && !out.some((o) => fold(o) === fold(name))) out.push(name);
  }
  return out.slice(0, GUESTS_MAX);
}

/** The title, the guests and the goal are edited from the Central, also for the meeting in progress. */
export function updateMeeting(store: Store, id: number, patch: MeetingPatch): CentralResult {
  if (!store.meeting(id)) return { ok: false, message: GONE };
  if (patch.title !== undefined) {
    const title = cleanTitle(patch.title);
    if (!title) return { ok: false, message: 'El título no puede quedar vacío.' };
    store.renameMeeting(id, title);
  }
  if (patch.goal !== undefined) store.setNote(id, 'objetivo', cleanGoal(patch.goal), Date.now());
  if (patch.guests !== undefined) {
    if (!Array.isArray(patch.guests)) return { ok: false, message: 'Los invitados no se pudieron leer.' };
    store.setGuests(id, cleanGuests(patch.guests));
  }
  return { ok: true };
}

/** Deletes one meeting with all it has (lines, suggestions, notes and brief). The one in progress ends first. */
export function deleteMeeting(store: Store, id: number, liveId: number | null): CentralResult {
  if (id === liveId) return { ok: false, message: 'Esta reunión está en curso: primero termínala con «Terminar».' };
  if (!store.meeting(id)) return { ok: false, message: GONE };
  store.deleteMeeting(id);
  return { ok: true };
}

/** The meeting as markdown: the header, the brief, «Mis notas», «Notas de Pista», the suggestions and the transcript. */
export function meetingMarkdown(store: Store, id: number): string | null {
  const d = meetingDetail(store, id, null);
  if (!d) return null;
  const out: string[] = [`# ${d.title}`, '', `- **Fecha:** ${meetingWhen(d)}`];
  if (d.guests.length) out.push(`- **Invitados:** ${d.guests.join(', ')}`);
  if (d.goal.trim()) out.push(`- **Objetivo:** ${d.goal.trim()}`);

  // The brief goes on top (Phase 9): it is what someone reads first.
  out.push('', '## Brief', '');
  if (d.brief) out.push(briefMarkdown(parseBrief(d.brief.text).brief, 3));
  else out.push('_No se armó un brief para esta reunión._');

  out.push('', '## Mis notas', '', d.mine.trim() || '_No escribiste notas._');

  out.push('', '## Notas de Pista', '');
  const ai = parseNotes(d.ai).notes;
  // The sections with points, of whatever mode: the empty ones never show in the .md. The context of the mode does not
  // go here (entry 129).
  const sections = ALL_SECTIONS.filter((s) => ai[s].length);
  if (!sections.length) out.push('_El anotador no escribió nada._');
  sections.forEach((s, i) => out.push(...(i ? [''] : []), `### ${s}`, '', ...ai[s].map((p) => `- ${p}`)));

  out.push('', '## Sugerencias', '');
  if (!d.suggestions.length) out.push('_No pediste sugerencias en esta reunión._');
  d.suggestions.forEach((s, i) => {
    const asked = s.question ? `Te preguntaron «${s.question}»` : 'Sin pregunta directa';
    out.push(...(i ? [''] : []), `### ${clock((s.at - d.startedAt) / 1000)} · ${asked}`, '', s.text.trim());
  });

  out.push('', '## Transcripción', '');
  if (!d.transcript.length) out.push('_No hay transcripción._');
  d.transcript.forEach((l, i) => out.push(...(i ? [''] : []), `**${clock(l.start)} · ${l.speaker === 'yo' ? 'Yo' : 'Ellos'}:** ${l.text}`));

  return out.join('\n') + '\n';
}

/** «2026-12-15-reunion-del-15-dic-11-02.md» */
export function exportName(title: string, startedAt: number): string {
  const slug =
    fold(title)
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60)
      .replace(/-+$/, '') || 'reunion';
  return `${isoDay(startedAt)}-${slug}.md`;
}

/** Writes the meeting as .md in `dir` (Downloads), never over another file: «…-2.md» if the name is taken. */
export function exportMeeting(store: Store, id: number, dir: string): ExportResult {
  const md = meetingMarkdown(store, id);
  const m = store.meeting(id);
  if (md === null || !m) return { ok: false, message: GONE };
  return saveExport(dir, exportName(m.title, m.startedAt).replace(/\.md$/, ''), 'md', md);
}

/**
 * Writes `data` as «base.ext» in `dir`, never over another file: «base-2.ext» if the name is taken. The .md and the
 * PDF of a meeting (Phase 10b) share the name, so they sit together in Downloads.
 */
export function saveExport(dir: string, base: string, ext: string, data: string | Uint8Array): ExportResult {
  try {
    fs.mkdirSync(dir, { recursive: true });
    for (let n = 1; n < 100; n++) {
      const name = n === 1 ? `${base}.${ext}` : `${base}-${n}.${ext}`;
      const file = path.join(dir, name);
      try {
        // 'wx': fails if the file is there, so nothing is ever overwritten.
        fs.writeFileSync(file, data, { flag: 'wx' });
        return { ok: true, file, name, folder: dir };
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
      }
    }
    return { ok: false, message: 'Ya hay demasiados archivos con ese nombre en Descargas.' };
  } catch (e) {
    return { ok: false, message: `No pude guardar el archivo: ${(e as Error).message}` };
  }
}
