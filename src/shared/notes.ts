// «Notas de Pista»: what the AI note-taker writes during the meeting (entries 58 and 82 of the bitácora). They are
// kept as plain text with one «## » heading per section, in this order, and read back into sections to show them.
// Shared by the note-taker (main) and the overlay.

/** The sections of the consulting mode (entry 58). Their names are shown as they are. */
export const NOTE_SECTIONS = ['Situación', 'Dolores', 'Datos', 'Hipótesis', 'Por confirmar', 'Próximos pasos'] as const;
export type NoteSection = (typeof NOTE_SECTIONS)[number];
export type Notes = Record<NoteSection, string[]>;

/** What each section is for, as the note-taker's prompt explains it. Never a point: the AI sometimes copies it as one. */
export const NOTE_HINTS: Record<NoteSection, string> = {
  Situación: 'quiénes son, qué hacen y el contexto del problema.',
  Dolores: 'lo que les duele, les cuesta o les preocupa.',
  Datos: 'cifras, fechas, plazos, nombres, cargos y herramientas que se dijeron.',
  Hipótesis: 'posibles causas o soluciones que se deducen de lo dicho.',
  'Por confirmar': 'lo que falta saber, quedó en el aire o se contradice.',
  'Próximos pasos': 'acuerdos y compromisos; quién hace qué y para cuándo.',
};

/** At most this many points per section, whatever the AI writes. */
export const MAX_POINTS = 12;

export const emptyNotes = (): Notes => Object.fromEntries(NOTE_SECTIONS.map((s) => [s, []])) as unknown as Notes;

const plain = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const BY_NAME = new Map<string, NoteSection>(NOTE_SECTIONS.map((s) => [plain(s), s]));

/** «## Situación», «**Dolores:**», «Datos:» or «# Próximos pasos» → the section; null for anything else. */
function heading(line: string): NoteSection | null {
  const m = /^\s*(?:#{1,6}\s*)?\**\s*([^*#:]+?)\s*\**\s*:?\s*\**\s*$/.exec(line);
  return m ? (BY_NAME.get(plain(m[1])) ?? null) : null;
}

/** «Situación: el cliente…» or «**Dolores:** …»: a heading with its first point on the same line. */
function inlineHeading(line: string): [NoteSection, string] | null {
  const m = /^\s*(?:#{1,6}\s*)?\**\s*([^*#:]+?)\s*\**\s*:\s*\**\s*(.+?)\s*$/.exec(line);
  const s = m ? BY_NAME.get(plain(m[1])) : undefined;
  return s && m ? [s, m[2]] : null;
}

const BULLET = /^\s*(?:[-*•–]|\d+[.)])\s+(.+?)\s*$/;
/** «- (nada)», «- Ninguno.», «- —»: an empty section written out. */
const NOTHING = /^[(\s]*(nada|ninguno|ninguna|sin datos|todavia nada|todavía nada|—|-|n\/a)[\s).]*$/i;

export interface ParsedNotes {
  notes: Notes;
  /** The sections whose heading was there, even with no points under it. */
  found: Set<NoteSection>;
}

/** Reads notes written with headings and «- » points. Text outside a known section is left out. */
export function parseNotes(text: string): ParsedNotes {
  const notes = emptyNotes();
  const found = new Set<NoteSection>();
  let current: NoteSection | null = null;
  const add = (section: NoteSection, raw: string) => {
    const point = raw.replace(/^\*\*(.+)\*\*$/, '$1').trim();
    if (!point || NOTHING.test(point) || plain(point) === plain(NOTE_HINTS[section])) return;
    const list = notes[section];
    if (list.length < MAX_POINTS && !list.some((p) => plain(p) === plain(point))) list.push(point);
  };
  for (const line of text.split(/\r?\n/)) {
    const h = heading(line);
    if (h) {
      current = h;
      found.add(h);
      continue;
    }
    const inline = BULLET.test(line) ? null : inlineHeading(line);
    if (inline) {
      current = inline[0];
      found.add(current);
      add(current, inline[1]);
      continue;
    }
    // Another heading the AI made up: its points go nowhere.
    if (/^\s*#{1,6}\s/.test(line)) {
      current = null;
      continue;
    }
    const b = BULLET.exec(line);
    if (current && b) add(current, b[1]);
  }
  return { notes, found };
}

/** The notes as they are kept and sent to the AI: every heading, in order, with its points. */
export function formatNotes(notes: Notes): string {
  return NOTE_SECTIONS.map((s) => [`## ${s}`, ...notes[s].map((p) => `- ${p}`)].join('\n')).join('\n\n');
}

/** How many points there are in all. */
export function countNotes(notes: Notes): number {
  return NOTE_SECTIONS.reduce((n, s) => n + notes[s].length, 0);
}

/**
 * The AI's answer over the notes it had: a section it wrote replaces the old one, and a section it left out (one it
 * forgot) keeps what it had. `cut`: the answer stopped at its token limit, so nothing it wrote is trusted to be
 * whole: every section keeps its old points and adds the new ones. null when the answer has none of the sections.
 */
export function mergeNotes(before: Notes, answer: string, cut = false): Notes | null {
  const { notes, found } = parseNotes(answer);
  if (!found.size) return null;
  const out = emptyNotes();
  for (const s of NOTE_SECTIONS) {
    if (!found.has(s)) out[s] = [...before[s]];
    else if (!cut) out[s] = notes[s];
    else out[s] = [...before[s], ...notes[s].filter((p) => !before[s].some((b) => plain(b) === plain(p)))].slice(0, MAX_POINTS);
  }
  return out;
}
