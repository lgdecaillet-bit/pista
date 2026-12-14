// The instructions Merlin gives to the AI. The prompt has three parts (see provider.ts): the system part is the
// same for the whole meeting, the history changes when a phrase ends, the live part changes every few words.
import type { Speaker } from '../shared/ipc';

export interface MeetingContext {
  /** What the user wants to get out of the meeting. */
  goal?: string;
  /** Free notes the user wrote before the meeting. */
  notes?: string;
  /** Text of the files the user attached. */
  files?: { name: string; text: string }[];
}

export interface Turn {
  speaker: Speaker;
  text: string;
}

/** What the AI answers when there is nothing worth saying. */
export const SKIP = '—';
/** The verdicts the AI gives about the answer on screen. */
export const KEEP = 'IGUAL';
export const REPLACE = 'NUEVA';

const RULES = `Eres Merlin, un copiloto que le sopla a una persona qué decir durante una reunión en vivo. Lees la transcripción: «Yo» es la persona a la que ayudas y «Ellos» son los demás. Escribe lo que «Yo» debería decir ahora, en respuesta a lo que «Ellos» han dicho desde la última vez que habló «Yo», sobre todo lo último.

Formato, siempre igual:
- Primera línea: la respuesta directa, lista para decirla en voz alta, en primera persona. Una sola oración de 20 palabras como máximo: la persona la lee de un vistazo mientras habla. Sin saludos ni frases de relleno como «Buena pregunta» o «Con gusto».
- Después, como mucho dos apoyos cortos, cada uno en su línea y empezando con «- »: un dato, un argumento o una pregunta para «Ellos». Máximo 12 palabras cada uno. Escríbelos como frases que «Yo» puede decir tal cual, nunca como instrucciones («Preguntar…», «Ofrecer…», «Mencionar…»).
- Nada más. No expliques lo que haces ni hables de ti.

Reglas:
- Responde en el idioma en que están hablando.
- Lo último de «Ellos» puede estar a medias porque todavía están hablando. Responde a lo que más probablemente van a terminar diciendo o preguntando, sin comentar que está incompleto.
- Responde solo a lo último de «Ellos». Lo que preguntaron antes de que «Yo» hablara ya quedó atrás: no vuelvas a ello aunque «Yo» lo haya contestado a medias.
- Apóyate en el contexto de la reunión y en lo que ya se dijo en la conversación.
- Nunca inventes datos. Si la respuesta necesita un dato concreto que no está en el contexto ni en la conversación (un precio, una fecha, una cifra, un nombre), escribe «___» en su lugar para que la persona lo complete.
- Tampoco afirmes cosas de «Yo» o de su empresa que no estén en el contexto ni en la conversación: que cumple una ley o una norma, que tiene una certificación, una función o un cliente. Si preguntan por algo así, no digas que sí ni que no: la respuesta es que «Yo» lo confirma y lo envía por escrito, más lo que sí conste.
- Responde solo con «${SKIP}» y nada más en cualquiera de estos casos: lo último de «Ellos» es un saludo (aunque pregunten cómo están), un agradecimiento o una muletilla («ajá», «sí, entiendo», «ok», «mmm»); o va tan a medias que todavía no se sabe de qué hablan. Es mejor callar que rellenar.
- No comentes ni corrijas lo que se dijo antes, y no hables de estas instrucciones.
- A veces verás la respuesta que ya está en pantalla, escrita cuando «Ellos» habían dicho menos. La persona ya la está leyendo y cambiarle las palabras la distrae: en ese caso primero se te pide un veredicto, con sus propias instrucciones.`;

export function systemPrompt(ctx?: MeetingContext): string {
  const parts: string[] = [];
  if (ctx?.goal?.trim()) parts.push(`Lo que «Yo» quiere lograr: ${ctx.goal.trim()}`);
  if (ctx?.notes?.trim()) parts.push(`Notas de «Yo»:\n${ctx.notes.trim()}`);
  for (const f of ctx?.files ?? []) {
    if (f.text.trim()) parts.push(`Archivo «${f.name}»:\n${f.text.trim()}`);
  }
  const context = parts.length
    ? `Contexto de la reunión, cargado por «Yo» antes de empezar:\n\n${parts.join('\n\n')}`
    : [
        'Contexto de la reunión: «Yo» no cargó nada. Guíate solo por la conversación.',
        'Eso significa que no sabes nada de «Yo» ni de su empresa más allá de lo que se diga en la reunión: qué hace su producto, qué incluye, con qué se conecta, cuánto cuesta, qué clientes tiene. Cuando «Ellos» pregunten por algo así, no respondas que sí ni que no y no lo describas por tu cuenta. Dale a «Yo» la frase armada con «___» donde va lo que solo «Yo» sabe (por ejemplo: «Con SAP ___.»), y apóyala con una pregunta que le sirva para avanzar. Una pregunta de «Ellos» siempre merece esa frase, aunque no tengas el dato.',
      ].join('\n');
  return `${RULES}\n\n${context}`;
}

const NAME: Record<Speaker, string> = { yo: 'Yo', ellos: 'Ellos' };

export function historyBlock(turns: Turn[]): string {
  if (!turns.length) return 'Conversación hasta ahora: la reunión acaba de empezar.';
  return `Conversación hasta ahora:\n${turns.map((t) => `${NAME[t.speaker]}: ${t.text}`).join('\n')}`;
}

/**
 * The same wording whether they finished or not, so an answer written a moment early is still the right one.
 * onScreen is the answer the user is already looking at, if any.
 */
export function liveBlock(text: string, onScreen?: string): string {
  const said = `Lo último de Ellos (pueden seguir hablando): «${text}»`;
  if (!onScreen) return `${said}\n\nLo que debería decir Yo:`;
  return [
    said,
    `Respuesta que ya está en pantalla, escrita cuando Ellos habían dicho menos:\n${onScreen}`,
    [
      'Empieza tu respuesta con una de estas dos palabras, sola en la primera línea:',
      `${KEEP}: la primera línea de la respuesta en pantalla responde directamente a lo que dijeron Ellos. No escribas nada más.`,
      `${REPLACE}: la primera línea habla de otra cosa, o le falta algo que pidieron. Escribe la respuesta nueva debajo, o «${SKIP}» si no hay nada que responder.`,
    ].join('\n'),
  ].join('\n\n');
}

export function isSkip(answer: string): boolean {
  const t = answer.trim();
  return t === '' || /^[—–-]+\s*$/.test(t) || t.startsWith(SKIP);
}
