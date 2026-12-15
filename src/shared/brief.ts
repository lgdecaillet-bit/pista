// The brief (Phase 9, entries 82 and 108 of the bitácora): a plain summary of a meeting that ended, with no brand,
// made only when the user presses «Generar brief» in the Central. Kept as text with one «## » heading per section,
// like the notes (shared/notes.ts), and read back into sections to show it, copy it and export it.
// Shared by main (brain/brief.ts, store/central.ts) and the overlay (the tab Brief of the Central).

/** The sections, in the order the AI writes them. The first two are offers for the Central, not part of the sheet. */
export const BRIEF_SECTIONS = [
  'Título sugerido',
  'Participantes',
  'Resumen',
  'Puntos clave',
  'Decisiones',
  'Compromisos',
  'Preguntas abiertas',
] as const;
export type BriefSection = (typeof BRIEF_SECTIONS)[number];

/** The sections of the sheet: what is shown, copied and exported. */
export const SHEET_SECTIONS = ['Resumen', 'Puntos clave', 'Decisiones', 'Compromisos', 'Preguntas abiertas'] as const;

export interface Brief {
  /** A title for the meeting, offered in the Central («¿Usar este título?»); '' when the AI gave none. */
  title: string;
  /** People named in the meeting, offered as guests («¿Agregar a invitados?»). */
  participants: string[];
  /** Three to five lines of prose. */
  summary: string;
  points: string[];
  decisions: string[];
  /** «Quién: qué (cuándo)», with «___» where a fact is missing. */
  commitments: string[];
  open: string[];
}

export const emptyBrief = (): Brief => ({ title: '', participants: [], summary: '', points: [], decisions: [], commitments: [], open: [] });

/** At most this many points per list, whatever the AI writes. */
export const MAX_BRIEF_POINTS = 12;
export const MAX_PARTICIPANTS = 20;
export const BRIEF_TITLE_MAX = 120;

type ListKey = 'participants' | 'points' | 'decisions' | 'commitments' | 'open';
const LIST_OF: Partial<Record<BriefSection, ListKey>> = {
  Participantes: 'participants',
  'Puntos clave': 'points',
  Decisiones: 'decisions',
  Compromisos: 'commitments',
  'Preguntas abiertas': 'open',
};

/** Lowercase, no accents, only letters and spaces: how headings and repeats are compared. */
export const plainText = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Each section by its name, and the other names the AI may use for it. */
const BY_NAME = new Map<string, BriefSection>([
  ...BRIEF_SECTIONS.map((s) => [plainText(s), s] as [string, BriefSection]),
  ['titulo', 'Título sugerido'],
  ['titulo propuesto', 'Título sugerido'],
  ['participantes nombrados', 'Participantes'],
  ['personas nombradas', 'Participantes'],
  ['resumen ejecutivo', 'Resumen'],
  ['puntos principales', 'Puntos clave'],
  ['decisiones tomadas', 'Decisiones'],
  ['compromisos y proximos pasos', 'Compromisos'],
  ['proximos pasos', 'Compromisos'],
  ['preguntas', 'Preguntas abiertas'],
  ['preguntas pendientes', 'Preguntas abiertas'],
]);

/** «## Resumen», «**Decisiones:**», «Compromisos:» or «# Preguntas abiertas» → the section; null for anything else. */
function heading(line: string): BriefSection | null {
  const m = /^\s*(?:#{1,6}\s*)?\**\s*([^*#:]+?)\s*\**\s*:?\s*\**\s*$/.exec(line);
  return m ? (BY_NAME.get(plainText(m[1])) ?? null) : null;
}

/** «Resumen: la reunión…» or «**Título sugerido:** …»: a heading with its first text on the same line. */
function inlineHeading(line: string): [BriefSection, string] | null {
  const m = /^\s*(?:#{1,6}\s*)?\**\s*([^*#:]+?)\s*\**\s*:\s*\**\s*(.+?)\s*$/.exec(line);
  const s = m ? BY_NAME.get(plainText(m[1])) : undefined;
  return s && m ? [s, m[2]] : null;
}

const BULLET = /^\s*(?:[-*•–]|\d+[.)])\s+(.+?)\s*$/;
/** «- (nada)», «- Ninguna.», «- —», «No salió en la reunión.»: an empty section written out. */
const NOTHING =
  /^[(\s_*]*(nada|ninguno|ninguna|ningun|sin datos|no hay|no hubo|no salio en la reunion|no se nombro a nadie|—|-|n\/a)[\s).*_]*$/i;
/** «Ninguna decisión registrada», «No se tomaron decisiones», «Sin preguntas abiertas»: a short line that says the
 *  section is empty (Haiku wrote the first one in the Phase 9 test). «No hay presupuesto» is a point, not this. */
const NOTHING_OF_SECTION =
  /^(ninguna?|ningun|nada|no (se )?(tomaron|tomo|hubo|hay|registr\w*|acordaron|acordo|quedaron|quedo|definieron|nombr\w*)|sin)\b.*\b(decision|compromiso|pregunta|participante|punto|nombre|persona)/;
const isNothing = (s: string) => {
  const p = plainText(s);
  return NOTHING.test(s.normalize('NFD').replace(/\p{M}/gu, '')) || (p.split(' ').length <= 8 && NOTHING_OF_SECTION.test(p));
};
/** The two sides of the transcript, pronouns and roles: never a participant to offer. */
const NOT_A_NAME = new Set(['yo', 'ellos', 'ellas', 'tu', 'usted', 'ustedes', 'nosotros', 'nosotras', 'el cliente', 'la clienta', 'cliente', 'el equipo', 'equipo']);

/** «**texto**» → «texto», and quotes around a title out. */
const unwrap = (s: string) => s.replace(/^\*\*(.+)\*\*$/, '$1').trim();

export interface ParsedBrief {
  brief: Brief;
  /** The sections whose heading was there, even with nothing under it. */
  found: Set<BriefSection>;
}

/** Reads a brief written with headings, prose and «- » points, as forgiving as parseNotes. Text before the first
 *  heading, and under a heading the AI made up, is left out. */
export function parseBrief(text: string): ParsedBrief {
  const brief = emptyBrief();
  const found = new Set<BriefSection>();
  const summary: string[] = [];
  let current: BriefSection | null = null;

  const add = (section: BriefSection, raw: string) => {
    const value = unwrap(raw);
    if (!value || isNothing(value)) return;
    if (section === 'Título sugerido') {
      if (!brief.title) brief.title = cleanSuggestedTitle(value);
      return;
    }
    if (section === 'Resumen') return void summary.push(value);
    const key = LIST_OF[section]!;
    // Participants may come on one line, separated by commas.
    const items = key === 'participants' ? value.split(/\s*[,;]\s*|\s+y\s+/).map((v) => cleanName(v)) : [value];
    const max = key === 'participants' ? MAX_PARTICIPANTS : MAX_BRIEF_POINTS;
    for (const item of items) {
      const list = brief[key];
      // «Ellos», «Yo» or «el cliente» are not people to invite, even if the AI lists them (it did, in the Phase 9 test).
      if (key === 'participants' && NOT_A_NAME.has(plainText(item))) continue;
      if (item && !isNothing(item) && list.length < max && !list.some((p) => plainText(p) === plainText(item))) list.push(item);
    }
  };

  for (const line of text.split(/\r?\n/)) {
    const h = heading(line);
    if (h) {
      current = h;
      found.add(h);
      continue;
    }
    const b = BULLET.exec(line);
    const inline = b ? null : inlineHeading(line);
    if (inline) {
      current = inline[0];
      found.add(current);
      add(current, inline[1]);
      continue;
    }
    // Another heading the AI made up: what follows goes nowhere.
    if (/^\s*#{1,6}\s/.test(line)) {
      current = null;
      continue;
    }
    if (!current) continue;
    const value = b ? b[1] : line.trim();
    if (value) add(current, value);
  }
  brief.summary = summary.join(' ').replace(/\s+/g, ' ').trim();
  return { brief, found };
}

/** A title as it is offered: one line, without quotes, a final period or a date in front, up to BRIEF_TITLE_MAX. */
export function cleanSuggestedTitle(t: string): string {
  return t
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\.+$/, '')
    .replace(/^[«"“'`]+|[»"”'`]+$/g, '')
    .replace(/\.+$/, '')
    .trim()
    .slice(0, BRIEF_TITLE_MAX)
    .trim();
}

/** A name as it is offered: no bullet, quotes, role in parentheses or final period. */
function cleanName(n: string): string {
  return unwrap(n)
    .replace(/\s*\([^)]*\)\s*/g, ' ')
    .replace(/\s+[—–-]\s+.*$/, '')
    .replace(/^[«"“']+|[»"”'.]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

/** The brief as it is kept and read back: every heading, in order. */
export function formatBrief(b: Brief): string {
  const list = (items: string[]) => items.map((p) => `- ${p}`);
  const body: Record<BriefSection, string[]> = {
    'Título sugerido': b.title ? [b.title] : [],
    Participantes: list(b.participants),
    Resumen: b.summary ? [b.summary] : [],
    'Puntos clave': list(b.points),
    Decisiones: list(b.decisions),
    Compromisos: list(b.commitments),
    'Preguntas abiertas': list(b.open),
  };
  return BRIEF_SECTIONS.map((s) => [`## ${s}`, ...body[s]].join('\n')).join('\n\n');
}

/** What a section of the sheet has: the summary as one paragraph, the rest as points. */
export function sheetSection(b: Brief, s: (typeof SHEET_SECTIONS)[number]): string[] {
  switch (s) {
    case 'Resumen':
      return b.summary ? [b.summary] : [];
    case 'Puntos clave':
      return b.points;
    case 'Decisiones':
      return b.decisions;
    case 'Compromisos':
      return b.commitments;
    case 'Preguntas abiertas':
      return b.open;
  }
}

export const NOTHING_SAID = 'No salió en la reunión.';

/**
 * The sheet as markdown: the summary and the four lists, with `level` «#» per heading. With `head`, the meeting's
 * title and its date line go first (what «Copiar brief» puts on the clipboard).
 */
export function briefMarkdown(b: Brief, level = 2, head?: { title: string; when: string }): string {
  const h = '#'.repeat(level);
  const out: string[] = [];
  if (head) out.push(`${'#'.repeat(Math.max(1, level - 1))} ${head.title}`, '', head.when, '');
  SHEET_SECTIONS.forEach((s, i) => {
    const items = sheetSection(b, s);
    out.push(...(i ? [''] : []), `${h} ${s}`, '');
    if (!items.length) out.push(`_${NOTHING_SAID}_`);
    else if (s === 'Resumen') out.push(items[0]);
    else out.push(...items.map((p) => `- ${p}`));
  });
  return out.join('\n');
}

const words = (s: string) => plainText(s).split(' ').filter(Boolean);

/** «Carla» and «Carla Méndez» are the same person: one name has every word of the other. */
export function sameName(a: string, b: string): boolean {
  const wa = words(a);
  const wb = words(b);
  if (!wa.length || !wb.length) return false;
  const [short, long] = wa.length <= wb.length ? [wa, wb] : [wb, wa];
  return short.every((w) => long.includes(w));
}

/** The participants the brief names who are not among the guests yet: offered as «¿Agregar a invitados?». */
export function participantOffers(participants: string[], guests: string[]): string[] {
  return participants.filter((p) => !guests.some((g) => sameName(p, g)));
}

/** The suggested title, if it says something the current title does not. */
export function titleOffer(suggested: string, current: string): string | null {
  const t = cleanSuggestedTitle(suggested);
  return t && plainText(t) !== plainText(current) ? t : null;
}
