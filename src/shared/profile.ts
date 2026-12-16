// The user's profile (Phase 10a, entries 115 and 119 of the bitácora): who «Yo» is and what they offer, so Pista
// suggests with their data and not with «___». It goes to Claude only inside what the user already asks for (each
// Sugerir, the note-taker if it is on, Generar brief), never on its own. Written: it goes; erased: it does not.
//
// No Electron here: main keeps it in perfil.json (store/local.ts) and the renderer shows it.
import { plainText } from './brief';

export type ProfileUse = 'trabajo' | 'personal';
export type ProfileTone = '' | 'cercano' | 'formal' | 'directo';
export type DocKind = 'pdf' | 'docx' | 'txt' | 'md';

/** A file of the profile. Pista keeps a copy in its folder, to summarize it again. */
export interface ProfileDoc {
  id: string;
  name: string;
  kind: DocKind;
  /** Size of the file, in bytes. */
  bytes: number;
  /** ms since 1970. */
  addedAt: number;
  /** What goes to Claude: the summary Claude wrote (and the user may have fixed), or the text itself of a short
   *  .txt/.md. '' while it was never summarized: then nothing of the file goes. */
  summary: string;
  /** The summary is the file's own text (a short .txt or .md, entry 119). */
  direct: boolean;
}

export interface Profile {
  use: ProfileUse;
  name: string;
  /** Work only. */
  role: string;
  company: string;
  /** What «Yo» offers: products or services, terms and prices Pista can say. */
  offer: string;
  clients: string;
  /** Personal only: what meetings Pista helps with. */
  meetings: string;
  tone: ProfileTone;
  /** What Pista must know: rules, data, what it must never say. */
  know: string;
  docs: ProfileDoc[];
}

/** Entry 119: the whole profile, summaries included (about 3.000 tokens). */
export const PROFILE_MAX_CHARS = 12_000;
/** A .txt or .md up to this goes as it is, without summarizing. */
export const DIRECT_MAX_CHARS = 3_000;
/** A file up to this size. */
export const DOC_MAX_BYTES = 10 * 1024 * 1024;
/** Each field of «Tú», at most (the whole profile still has its own limit). */
export const FIELD_MAX_CHARS = 6_000;

export const EMPTY_PROFILE: Profile = {
  use: 'trabajo',
  name: '',
  role: '',
  company: '',
  offer: '',
  clients: '',
  meetings: '',
  tone: '',
  know: '',
  docs: [],
};

export const TONES: Record<Exclude<ProfileTone, ''>, { label: string; prompt: string }> = {
  cercano: { label: 'Cercano', prompt: 'cercano: cálido y sencillo, como se le habla a alguien de confianza' },
  formal: { label: 'Formal', prompt: 'formal: cortés y cuidado, de usted si la conversación lo usa' },
  directo: { label: 'Directo', prompt: 'directo: al grano, frases cortas y sin rodeos' },
};

const KINDS: readonly DocKind[] = ['pdf', 'docx', 'txt', 'md'];

/** The kind of a file by its name; null if Pista does not read it. */
export function docKind(name: string): DocKind | null {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase();
  return KINDS.includes(ext as DocKind) ? (ext as DocKind) : null;
}

const str = (v: unknown, max = FIELD_MAX_CHARS) => (typeof v === 'string' ? v.slice(0, max) : '');

/** A profile read from a file or sent by the renderer: anything missing or wrong becomes empty. */
export function cleanProfile(v: unknown): Profile {
  const o = v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  const docs = Array.isArray(o.docs) ? o.docs : [];
  return {
    use: o.use === 'personal' ? 'personal' : 'trabajo',
    name: str(o.name, 200),
    role: str(o.role, 200),
    company: str(o.company, 200),
    offer: str(o.offer),
    clients: str(o.clients, 1000),
    meetings: str(o.meetings, 2000),
    tone: o.tone === 'cercano' || o.tone === 'formal' || o.tone === 'directo' ? o.tone : '',
    know: str(o.know),
    docs: docs
      .map((d): ProfileDoc | null => {
        const x = d && typeof d === 'object' ? (d as Record<string, unknown>) : {};
        const kind = KINDS.includes(x.kind as DocKind) ? (x.kind as DocKind) : null;
        if (typeof x.id !== 'string' || !/^[a-z0-9-]{1,40}$/i.test(x.id) || !kind) return null;
        return {
          id: x.id,
          name: str(x.name, 200) || 'documento',
          kind,
          bytes: typeof x.bytes === 'number' && x.bytes >= 0 ? x.bytes : 0,
          addedAt: typeof x.addedAt === 'number' ? x.addedAt : 0,
          summary: str(x.summary, PROFILE_MAX_CHARS),
          direct: x.direct === true,
        };
      })
      .filter((d): d is ProfileDoc => !!d),
  };
}

/** The fields that count for its use: with «Personal», what is about a company does not go (entry 115). */
function fields(p: Profile): [string, string][] {
  const out: [string, string][] = [['Nombre', p.name]];
  if (p.use === 'trabajo') {
    out.push(['Rol', p.role], ['Empresa', p.company], ['Qué ofrece', p.offer], ['Clientes típicos', p.clients]);
  } else {
    out.push(['Para qué reuniones usa Pista', p.meetings]);
  }
  out.push(['Lo que Pista debe saber', p.know]);
  return out.filter(([, v]) => v.trim());
}

/** How many characters of the profile go to Claude: what the meter shows. */
export function profileChars(p: Profile): number {
  return fields(p).reduce((n, [, v]) => n + v.trim().length, 0) + p.docs.reduce((n, d) => n + d.summary.trim().length, 0);
}

/** Nothing of it would go. */
export const profileEmpty = (p: Profile | null | undefined): boolean => !p || profileChars(p) === 0;

/**
 * The profile as it goes to Claude, or '' if nothing of it is written. Past the limit, what goes last (the documents)
 * is cut, saying so: the renderer does not let it grow past it, but a profile edited by hand could.
 */
export function profileBlock(p: Profile | null | undefined): string {
  if (!p || profileEmpty(p)) return '';
  const head =
    p.use === 'personal'
      ? 'Perfil de «Yo» (lo escribió en Pista; usa Pista para su vida personal, no en nombre de una empresa):'
      : 'Perfil de «Yo» (lo escribió en Pista):';
  const parts = fields(p).map(([k, v]) => (v.includes('\n') || v.length > 80 ? `${k}:\n${v.trim()}` : `${k}: ${v.trim()}`));
  for (const d of p.docs) {
    if (d.summary.trim()) parts.push(`${d.direct ? 'Documento' : 'Resumen del documento'} «${d.name}»:\n${d.summary.trim()}`);
  }
  let body = parts.join('\n');
  if (body.length > PROFILE_MAX_CHARS) body = `${body.slice(0, PROFILE_MAX_CHARS)}\n[… el perfil sigue, pero es demasiado largo y se cortó aquí …]`;
  return `${head}\n${body}`;
}

/** The line about the tone of the suggestions; '' if «Yo» did not choose one. */
export function toneLine(p: Profile | null | undefined): string {
  return p?.tone ? `Tono de las sugerencias: ${TONES[p.tone].prompt}.` : '';
}

/** The parts of the profile a suggestion may have used, for the line «Usó tu perfil: …». */
export interface ProfileSource {
  label: string;
  text: string;
}

export function profileSources(p: Profile | null | undefined): ProfileSource[] {
  if (!p) return [];
  const out: ProfileSource[] = [];
  const add = (label: string, text: string) => text.trim() && out.push({ label, text });
  if (p.use === 'trabajo') {
    add('Qué ofreces', p.offer);
    add('Empresa', p.company);
    add('Clientes típicos', p.clients);
  } else {
    add('Para qué reuniones', p.meetings);
  }
  add('Lo que Pista debe saber', p.know);
  for (const d of p.docs) add(d.name, d.summary);
  return out;
}

const STOP = new Set(
  'porque cuando donde desde hasta sobre entre tambien ademas puede pueden podemos tienen tenemos hacer hacemos estamos estan nuestro nuestra nuestros nuestras ustedes usted claro bueno entonces mismo misma esto esta este estos estas eso esa ese todo toda todos todas cada mucho mucha muchos muchas menos antes despues ahora siempre nunca quiero queremos gracias tiene seria podria quisiera'.split(
    ' ',
  ),
);

/** Words that say something: with a digit, or of 5 letters or more and not a common word. */
function signals(text: string): Set<string> {
  return new Set(
    plainText(text)
      .split(' ')
      .filter((w) => /\d/.test(w) || (w.length >= 5 && !STOP.has(w))),
  );
}

/**
 * Which parts of the profile a suggestion seems to have used: those that share with it a figure, or two words that
 * say something, not said in the meeting. A guess, with no call to the AI (the time of each Sugerir comes first);
 * at most three, in the profile's order.
 */
export function usedProfile(suggestion: string, profile: Profile | null | undefined, conversation: string): string[] {
  const said = signals(conversation);
  const mine = [...signals(suggestion)].filter((w) => !said.has(w));
  if (!mine.length) return [];
  const used: string[] = [];
  for (const s of profileSources(profile)) {
    const there = signals(s.text);
    const hits = mine.filter((w) => there.has(w));
    if (hits.some((w) => /\d/.test(w)) || hits.length >= 2) used.push(s.label);
  }
  return used.slice(0, 3);
}
