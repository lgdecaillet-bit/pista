// The modes of a meeting (Phase 10c, entry 129 of the bitácora): General and Consultoría. Each one has a context the
// user writes for that kind of meeting, so Pista helps in a more personal way. The mode is chosen on the card of ▶,
// which always comes with General; Pista does not remember the last one.
//
// Sugerir and the brief are the same in both modes; the note-taker changes: Consultoría keeps its six sections
// (entry 58) and General has four (shared/notes.ts). The context goes only with Sugerir: measured, the note-taker and
// the brief wrote down things of the context that nobody said (entry 130).
//
// No Electron here: main keeps the contexts in modos.json (store/local.ts) and the renderer shows them.

export type MeetingMode = 'general' | 'consultoria';

/** In the order of the selector and of the module Modos. */
export const MODES: readonly MeetingMode[] = ['general', 'consultoria'];

/** The mode the card of ▶ always opens with (entry 129). */
export const DEFAULT_MODE: MeetingMode = 'general';

export const MODE_LABEL: Record<MeetingMode, string> = { general: 'General', consultoria: 'Consultoría' };

/** What each mode does, as the module Modos says it. */
export const MODE_ABOUT: Record<MeetingMode, string> = {
  general:
    'Para cualquier reunión, de trabajo o de tu vida personal. Las notas de Pista anotan de qué se habló, los datos, lo que falta confirmar y lo que quedó por hacer.',
  consultoria:
    'Para entender el problema de alguien y proponer cómo resolverlo. Las notas de Pista separan la situación, los dolores, los datos y las hipótesis.',
};

/** An example of a context, of filler: nothing of a real company. */
export const MODE_EXAMPLE: Record<MeetingMode, string> = {
  general: 'Por ejemplo: «Coordino un equipo de diseño; en las reuniones me importa que quede claro quién hace qué y para cuándo».',
  consultoria: 'Por ejemplo: «Asesoro pymes de logística; me interesa detectar cuellos de botella en bodega».',
};

/** Entry 129: the context of a mode, at most (about 500 tokens). */
export const MODE_CONTEXT_MAX = 2_000;

export type ModeContexts = Record<MeetingMode, string>;

export const EMPTY_CONTEXTS: ModeContexts = { general: '', consultoria: '' };

export const isMode = (v: unknown): v is MeetingMode => MODES.includes(v as MeetingMode);

/** The mode of a saved meeting: one Pista does not know (a newer version, a broken row) is read as Consultoría, the
 *  only mode before Phase 10c. */
export const storedMode = (v: unknown): MeetingMode => (isMode(v) ? v : 'consultoria');

/** A context as it is kept: text with its line breaks, without spaces around, up to MODE_CONTEXT_MAX characters. */
export function cleanModeContext(v: unknown): string {
  if (typeof v !== 'string') return '';
  return v.replace(/\r\n?/g, '\n').trim().slice(0, MODE_CONTEXT_MAX).trim();
}

/** Both contexts from what was saved; anything else is left out. */
export function cleanContexts(v: unknown): ModeContexts {
  const o = v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  return { general: cleanModeContext(o.general), consultoria: cleanModeContext(o.consultoria) };
}

/**
 * The context of the mode as it goes to Claude (entry 129): a block of its own, after the rest of the context, never
 * mixed with it (in Sugerir it does not count as something «Yo» loaded, so the warning about what Pista does not know
 * stays). '' without a context: the request stays as it was. `use` says what it is for in that request.
 */
export function modeContextBlock(mode: MeetingMode, text: string | undefined, use: string): string {
  const t = text?.trim();
  return t ? `Lo que «Yo» escribió para sus reuniones en el modo ${MODE_LABEL[mode]}, para que lo ayudes a su manera. ${use}\n\n${t}` : '';
}
