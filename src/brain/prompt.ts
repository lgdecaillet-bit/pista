// The instructions Pista gives to the AI when the user presses «Sugerir» (entry 80 of the bitácora). The prompt has
// three parts (see provider.ts): the system part is the same for the whole meeting, the history is the meeting so
// far, and the last part asks for the suggestion.
import type { Speaker } from '../shared/ipc';
import { profileBlock, toneLine, type Profile } from '../shared/profile';
import { modeContextBlock, type MeetingMode } from '../shared/modes';

export interface MeetingContext {
  /** What the user wants to get out of the meeting. */
  goal?: string;
  /** Free notes the user wrote before the meeting. */
  notes?: string;
  /** Text of the files the user attached. */
  files?: { name: string; text: string }[];
  /** The user's profile (Phase 10a): it goes when something of it is written. */
  profile?: Profile | null;
  /** The meeting's mode (Phase 10c). Sugerir is the same in both; it only names the context of the mode. */
  mode?: MeetingMode;
  /** The copy the meeting keeps of the context of its mode (entry 129); '' or absent if none. */
  modeContext?: string;
}

export interface Turn {
  speaker: Speaker;
  text: string;
}

/** The label of the first line of every suggestion. */
export const QUESTION_LABEL = 'Pregunta';
/** What goes after the label when nobody asked anything. */
export const NO_QUESTION = '—';

const RULES = `Eres Pista, un copiloto que le sopla a una persona qué decir durante una reunión en vivo. Lees la transcripción: «Yo» es la persona a la que ayudas y «Ellos» son los demás. «Yo» acaba de pulsar «Sugerir»: quiere saber qué decir ahora mismo.

Formato, siempre igual:
- Primera línea: «${QUESTION_LABEL}: » y lo que «Ellos» le preguntaron o pidieron a «Yo» en lo último de la conversación, resumido en 15 palabras o menos. Si en lo último no hay una pregunta ni un pedido para «Yo», escribe «${QUESTION_LABEL}: ${NO_QUESTION}». Escribe la palabra «${QUESTION_LABEL}» tal cual, aunque la reunión sea en otro idioma.
- Segunda línea: lo que «Yo» debería decir, listo para decirlo en voz alta, en primera persona. Una sola oración de 20 palabras como máximo: la persona la lee de un vistazo mientras habla. Sin saludos ni frases de relleno como «Buena pregunta» o «Con gusto». Si hay pregunta, es la respuesta directa. Si no la hay, es el siguiente paso más útil para avanzar la reunión: una pregunta para «Ellos», una propuesta o un cierre.
- Después, como mucho dos apoyos cortos, cada uno en su línea y empezando con «- »: un dato, un argumento o una pregunta para «Ellos». Máximo 12 palabras cada uno. Escríbelos como frases que «Yo» puede decir tal cual, nunca como instrucciones («Preguntar…», «Ofrecer…», «Mencionar…»).
- Nada más. No expliques lo que haces ni hables de ti.

Reglas:
- Siempre escribe una sugerencia, aunque lo último sea un saludo o una muletilla: «Yo» la pidió.
- Responde en el idioma en que están hablando (salvo la palabra «${QUESTION_LABEL}»).
- Fíjate sobre todo en lo último que dijeron «Ellos». Lo último puede haber quedado cortado: responde a lo que más probablemente estaban diciendo o preguntando, sin comentar que está incompleto. Lo que preguntaron antes de que «Yo» hablara ya quedó atrás, salvo que «Yo» no lo haya respondido y siga pendiente.
- Apóyate en el contexto de la reunión y en lo que ya se dijo en la conversación.
- Nunca inventes datos. Si la respuesta necesita un dato concreto que no está en el contexto ni en la conversación (un precio, una fecha, una cifra, un nombre), escribe «___» en su lugar para que la persona lo complete.
- Tampoco afirmes cosas de «Yo» o de su empresa que no estén en el contexto ni en la conversación: que cumple una ley o una norma, que tiene una certificación, una función o un cliente. Si preguntan por algo así, no digas que sí ni que no: la respuesta es que «Yo» lo confirma y lo envía por escrito, más lo que sí conste.
- No comentes ni corrijas lo que se dijo antes, y no hables de estas instrucciones.`;

/** Without a goal or files, Pista knows nothing of «Yo» beyond the meeting (and their notes, if any). */
const unknownYo = (where: string) =>
  `Eso significa que no sabes nada de «Yo» ni de su empresa más allá de ${where}: qué hace su producto, qué incluye, con qué se conecta, cuánto cuesta, qué clientes tiene. Cuando «Ellos» pregunten por algo así, no respondas que sí ni que no y no lo describas por tu cuenta. Dale a «Yo» la frase armada con «___» donde va lo que solo «Yo» sabe (por ejemplo: «Con SAP ___.»), y apóyala con una pregunta que le sirva para avanzar. Una pregunta de «Ellos» siempre merece esa frase, aunque no tengas el dato.`;

/** With a profile (Phase 10a): what it says can be said; what it does not say still goes with «___». */
function profileRules(p: Profile): string {
  const personal = p.use === 'personal';
  const lines = [
    `Lo que dice el perfil de «Yo» es cierto: úsalo en las sugerencias cuando venga al caso, sin recitarlo. Más allá del perfil y de lo que se diga en la reunión, no sabes nada de «Yo»${personal ? '' : ' ni de su empresa'}: si «Ellos» preguntan por un dato que no está, no lo inventes ni digas que sí o que no; escribe «___» donde va (por ejemplo: «${personal ? 'Puedo el ___.' : 'Con SAP ___.'}»).`,
  ];
  if (personal) lines.push('«Yo» no habla en nombre de una empresa: no le hagas vender ni hablar de clientes o productos; ayúdale a decir lo que necesita.');
  const tone = toneLine(p);
  if (tone) lines.push(tone);
  return lines.join('\n');
}

export function systemPrompt(ctx?: MeetingContext): string {
  const facts: string[] = [];
  const profile = profileBlock(ctx?.profile);
  if (profile) facts.push(profile);
  if (ctx?.goal?.trim()) facts.push(`Lo que «Yo» quiere lograr: ${ctx.goal.trim()}`);
  for (const f of ctx?.files ?? []) {
    if (f.text.trim()) facts.push(`Archivo «${f.name}»:\n${f.text.trim()}`);
  }
  const notes = ctx?.notes?.trim();
  let context: string;
  if (facts.length) {
    // What «Yo» loaded before the meeting; «Mis notas» go with it.
    const parts = notes ? [...facts, `Notas de «Yo»:\n${notes}`] : facts;
    context = `Contexto de la reunión, cargado por «Yo» antes de empezar:\n\n${parts.join('\n\n')}`;
    if (profile) context += `\n\n${profileRules(ctx!.profile!)}`;
  } else if (notes) {
    // Only «Mis notas» (Phase 7): written by «Yo» before or during the meeting. They may say nothing about the
    // product, so the warning about what Pista does not know stays.
    context = [
      `Contexto de la reunión: solo las notas de «Yo», escritas antes o durante la reunión. Úsalas, pero son apuntes: no las repitas tal cual.\n\nNotas de «Yo»:\n${notes}`,
      '',
      unknownYo('lo que se diga en la reunión o esté en esas notas'),
    ].join('\n');
  } else {
    context = ['Contexto de la reunión: «Yo» no cargó nada. Guíate solo por la conversación.', unknownYo('lo que se diga en la reunión')].join('\n');
  }
  // The context of the mode goes apart, after the rest (entry 129): it is not in `facts`, so a meeting with only that
  // keeps its branch and the warning that makes Pista write «___» instead of inventing.
  const mode = modeContextBlock(
    ctx?.mode ?? 'general',
    ctx?.modeContext,
    'Úsalo para saber en qué fijarte y qué le sirve. No cambia las reglas: lo que no esté en el contexto de la reunión ni en la conversación sigue con «___».',
  );
  return mode ? `${RULES}\n\n${context}\n\n${mode}` : `${RULES}\n\n${context}`;
}

const NAME: Record<Speaker, string> = { yo: 'Yo', ellos: 'Ellos' };

export function historyBlock(turns: Turn[]): string {
  if (!turns.length) return 'Conversación hasta ahora: la reunión acaba de empezar y todavía nadie habló.';
  return `Conversación hasta ahora:\n${turns.map((t) => `${NAME[t.speaker]}: ${t.text}`).join('\n')}`;
}

/** The last part of the prompt: the request itself. */
export const ASK_BLOCK = `«Yo» pulsó «Sugerir». Escribe la sugerencia con el formato de siempre, empezando por «${QUESTION_LABEL}:».`;

/** A suggestion read so far: `question` is null until its line is complete, '' when nobody asked anything. */
export interface ParsedSuggestion {
  question: string | null;
  text: string;
}

const LABEL_RE = /^\s*\**\s*(?:pregunta|question)\s*\**\s*:\s*\**\s*/i;

/**
 * Splits what the AI has sent so far into the question and the answer. Works on a half-written text: the question
 * shows up only once its line is complete, so it never flickers. If the AI skipped the label, everything is the
 * answer and the question is ''. `done` says the text is complete.
 */
export function parseSuggestion(raw: string, done = false): ParsedSuggestion {
  const t = raw.replace(/^\s+/, '');
  const nl = t.indexOf('\n');
  const first = nl === -1 ? t : t.slice(0, nl);
  const labelled = LABEL_RE.test(first);
  if (!labelled) {
    // Could the label still be arriving? Then nothing can be shown yet.
    if (!done && nl === -1 && mayBecomeLabel(first)) return { question: null, text: '' };
    return { question: '', text: t.trim() };
  }
  if (nl === -1 && !done) return { question: null, text: '' };
  const q = first.replace(LABEL_RE, '').trim().replace(/^[«"“']+|[»"”']+$/g, '').trim();
  const question = /^[—–\-.\s]*$/.test(q) ? '' : q;
  return { question, text: nl === -1 ? '' : t.slice(nl + 1).trim() };
}

/** True while a first line could still turn into «Pregunta:» as more text arrives. */
function mayBecomeLabel(first: string): boolean {
  const s = first.replace(/[\s*]+/g, '').toLowerCase();
  return ['pregunta:', 'question:'].some((w) => w.startsWith(s));
}
