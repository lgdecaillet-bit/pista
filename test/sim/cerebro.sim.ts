// Simulated call for the early answer. The words of "Ellos" arrive at speaking pace, as a live ear would deliver
// them, and the real AI answers. Measures how far ahead of the end of each phrase the answer was, and the cost.
//
// Settings (environment variables):
//   SIM_BRAIN=anthropic|groq   SIM_CONTEXT=1|0   SIM_GAP=700   SIM_STT_DELAY=400   SIM_ENDPOINT=800   SIM_NAME=...
//   SIM_MODEL=...   SIM_EXTRA='{"reasoning_effort":"none"}'   SIM_BREATH=4000
//
// SIM_EAR chooses how the words reach the brain:
//   palabras  every word SIM_STT_DELAY after it is said; the phrase ends SIM_ENDPOINT after the last word (default).
//   frase     the ear of today: nothing until SIM_SILENCE of silence, then SIM_STT to transcribe the whole phrase.
//   pausa     the audio is sent to transcribe after SIM_PAUSE of silence; if they are still silent when the text
//             comes back (SIM_STT later) the AI is asked right away. If they went on talking, the text is dropped.
//   vivo      a live ear: the words are already there, so the AI is asked as soon as a pause reaches SIM_PAUSE.
// In the script, "[700]" between two words is a pause to think, in ms.
// SIM_WARM=1 keeps the connection to the provider open with a request without key every SIM_WARM_EVERY ms.
import fs from 'node:fs';
import path from 'node:path';
import { it } from 'vitest';
import { anthropicBrain } from '../../src/brain/anthropic';
import { groqOptions, openAiCompatibleBrain } from '../../src/brain/openai-compatible';
import { costUsd, type Brain } from '../../src/brain/provider';
import { Speculator, type Answer } from '../../src/brain/speculator';

const env = process.env;
const BRAIN = env.SIM_BRAIN ?? 'anthropic';
const WITH_CONTEXT = (env.SIM_CONTEXT ?? '1') !== '0';
const GAP = Number(env.SIM_GAP ?? 150);
/** How long after a word is said the ear shows it. */
const STT_DELAY = Number(env.SIM_STT_DELAY ?? 400);
/** How long after the last word the ear declares the phrase finished. */
const ENDPOINT = Number(env.SIM_ENDPOINT ?? 800);
const EAR = env.SIM_EAR ?? 'palabras';
/** Silence after which today's ear closes a phrase. */
const SILENCE = Number(env.SIM_SILENCE ?? 1000);
/** Silence that counts as "they may have finished". */
const PAUSE = Number(env.SIM_PAUSE ?? 350);
/** What transcribing a whole phrase takes. */
const STT = Number(env.SIM_STT ?? 600);
/** Silence between one phrase and the next. A longer one keeps a free account under its limit per minute. */
const BREATH = Number(env.SIM_BREATH ?? 300);
const WARM = env.SIM_WARM === '1';
const WARM_EVERY = Number(env.SIM_WARM_EVERY ?? 2000);
const NAME = env.SIM_NAME ?? `${BRAIN}-${WITH_CONTEXT ? 'con' : 'sin'}-contexto-gap${GAP}`;
const HERE = path.resolve('test/sim');

interface Line {
  who: 'yo' | 'ellos';
  kind?: string;
  text: string;
}

function brain(): Brain {
  if (BRAIN === 'groq') {
    if (!env.MERLIN_KEY_GROQ) throw new Error('Falta la clave de Groq.');
    const o = groqOptions(env.SIM_MODEL);
    // SIM_EXTRA replaces the extra request fields, for models that do not take the ones of the default model.
    const extra = env.SIM_EXTRA ? { extra: JSON.parse(env.SIM_EXTRA) as Record<string, unknown>, thinkingAllowance: Number(env.SIM_THINK ?? 0) } : {};
    return openAiCompatibleBrain(env.MERLIN_KEY_GROQ, { ...o, ...extra });
  }
  if (!env.MERLIN_KEY_ANTHROPIC) throw new Error('Falta la clave de Anthropic.');
  return anthropicBrain(env.MERLIN_KEY_ANTHROPIC, env.SIM_MODEL);
}

interface Spoken {
  word: string;
  /** When the word finishes being said, in ms from the start of the phrase. */
  at: number;
  /** The silence between this word and the next one. */
  pauseAfter: number;
}

/** About 2.8 words per second, with a short stop at commas, a longer one between sentences and the marked pauses. */
function speak(text: string): Spoken[] {
  let t = 0;
  const out: Spoken[] = [];
  for (const token of text.split(/\s+/)) {
    const thinking = /^\[(\d+)\]$/.exec(token);
    if (thinking) {
      t += Number(thinking[1]);
      if (out.length) out.at(-1)!.pauseAfter += Number(thinking[1]);
      continue;
    }
    t += 70 + 58 * token.replace(/[^\p{L}\p{N}]/gu, '').length;
    const pauseAfter = /[,;:]$/.test(token) ? 250 : /[.?!]$/.test(token) ? 450 : 0;
    out.push({ word: token, at: t, pauseAfter });
    t += pauseAfter;
  }
  return out;
}

/** The phrase as a transcription would write it: without the pause marks. */
const heard = (text: string) => text.replace(/\s*\[\d+\]/g, '');

/** A live ear shows the words without reliable punctuation until the phrase ends. */
const bare = (w: string) => w.replace(/[¿?¡!.,;:]/g, '');

const sleepUntil = (t: number) => new Promise<void>((r) => setTimeout(r, Math.max(0, t - performance.now())));

const median = (xs: number[]) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const secs = (ms: number) => (Number.isFinite(ms) ? `${ms >= 0 ? '+' : '−'}${(Math.abs(ms) / 1000).toFixed(1)} s` : 'n/a');
const one = (t: string) => t.replace(/\s*\n\s*/g, ' / ');

it(`simulación: ${NAME}`, async () => {
  const script = JSON.parse(fs.readFileSync(path.join(HERE, 'llamada-ventas.json'), 'utf8')) as Line[];
  const context = WITH_CONTEXT
    ? { files: [{ name: 'ficha de la reunión', text: fs.readFileSync(path.join(HERE, 'contexto-ventas.md'), 'utf8') }] }
    : undefined;
  const real = brain();
  // Time from asking to the first piece of text, for every call that got to answer.
  const firstWord: number[] = [];
  const b: Brain = {
    ...real,
    stream(req, onText) {
      const asked = performance.now();
      let seen = false;
      return real.stream(req, (delta) => {
        if (!seen) {
          seen = true;
          firstWord.push(performance.now() - asked);
        }
        onText(delta);
      });
    },
  };

  let sink: (a: Answer | null) => void = () => {};
  const problems: string[] = [];
  const spec = new Speculator(b, { onAnswer: (a) => sink(a), onProblem: (e) => problems.push(e.message) }, context, {
    gapMs: GAP,
    // SIM_MIN_WORDS=999 turns the drafts off: the AI is only asked once the phrase is finished.
    ...(env.SIM_MIN_WORDS ? { minWords: Number(env.SIM_MIN_WORDS) } : EAR === 'palabras' ? {} : { minWords: 2 }),
  });
  const warmUrl = BRAIN === 'groq' ? 'https://api.groq.com/openai/v1/models' : 'https://api.anthropic.com/v1/models';
  const warm = WARM ? setInterval(() => void fetch(warmUrl).then((r) => r.arrayBuffer()).catch(() => {}), WARM_EVERY) : null;
  /** Audio sent to transcribe, and how many of those came back when they were already talking again. */
  let sends = 0;
  let wasted = 0;

  const rows: Record<string, unknown>[] = [];
  let speechMs = 0;
  let maxId = 0;

  for (const line of script) {
    if (line.who === 'yo') {
      spec.final('yo', line.text);
      continue;
    }
    const said = speak(line.text);
    const text = heard(line.text);
    const start = performance.now() + 50;
    const t0 = start + said.at(-1)!.at; // the moment they stop talking
    speechMs += said.at(-1)!.at;
    const idFloor = maxId;
    const callsBefore = spec.stats.calls;
    const log: { t: number; a: Answer | null }[] = [];
    sink = (a) => {
      log.push({ t: performance.now() - t0, a: a ? { ...a } : null });
      if (a) maxId = Math.max(maxId, a.id);
    };

    const upTo = (k: number, punctuated: boolean) => said.slice(0, k + 1).map((w) => (punctuated ? w.word : bare(w.word))).join(' ');
    const lastWord = said.length - 1;
    /** Times the AI was asked in a pause in the middle of the phrase. */
    let early = 0;
    if (EAR === 'frase') {
      sends++;
      await sleepUntil(t0 + SILENCE + STT);
      spec.final('ellos', text);
    } else if (EAR === 'pausa') {
      for (let k = 0; k < lastWord; k++) {
        if (said[k].pauseAfter < PAUSE) continue;
        sends++;
        if (said[k].pauseAfter < PAUSE + STT) {
          wasted++;
          continue;
        }
        await sleepUntil(start + said[k].at + PAUSE + STT);
        spec.partial('ellos', upTo(k, true));
        early++;
      }
      sends++;
      await sleepUntil(t0 + PAUSE + STT);
      spec.partial('ellos', text);
      await sleepUntil(t0 + Math.max(SILENCE, PAUSE + STT));
      spec.final('ellos', text);
    } else if (EAR === 'vivo') {
      const fire = Math.max(PAUSE, STT_DELAY);
      for (let k = 0; k < lastWord; k++) {
        if (said[k].pauseAfter < PAUSE) continue;
        await sleepUntil(start + said[k].at + fire);
        spec.partial('ellos', upTo(k, false));
        early++;
      }
      await sleepUntil(t0 + fire);
      spec.partial('ellos', upTo(lastWord, false));
      await sleepUntil(t0 + Math.max(SILENCE, fire));
      spec.final('ellos', text);
    } else {
      for (let k = 0; k < said.length; k++) {
        await sleepUntil(start + said[k].at + STT_DELAY);
        spec.partial('ellos', upTo(k, false));
      }
      await sleepUntil(t0 + ENDPOINT);
      spec.final('ellos', text);
    }
    const deadline = performance.now() + 12_000;
    while (spec.busy && performance.now() < deadline) await new Promise((r) => setTimeout(r, 20));
    await new Promise((r) => setTimeout(r, BREATH)); // a breath before the next phrase

    const mine = log.filter((e) => e.a && e.a.id > idFloor);
    const last = log.at(-1)?.a ?? null;
    const settled = last && last.settled && last.id > idFloor ? last : null;
    const atEnd = [...mine].reverse().find((e) => e.t <= 0)?.a ?? null;
    const firstDraft = mine[0]?.t ?? NaN;
    // When the text that ended up as the settled answer first appeared, when it was confirmed, when it was complete.
    const visible = settled ? mine.find((e) => e.a!.id === settled.id)!.t : NaN;
    const confirmed = settled ? mine.find((e) => e.a!.id === settled.id && e.a!.settled)!.t : NaN;
    const done = settled ? (mine.find((e) => e.a!.id === settled.id && e.a!.settled && !e.a!.writing)?.t ?? NaN) : NaN;
    // When the first line of the settled answer, the one to say out loud, could be read whole.
    const lineDone = settled ? (mine.find((e) => e.a!.id === settled.id && (e.a!.text.includes('\n') || !e.a!.writing))?.t ?? NaN) : NaN;
    // Answers that were on screen and did not stay.
    const shownIds = new Set(mine.filter((e) => e.a!.text).map((e) => e.a!.id));
    const flashes = [...shownIds].filter((id) => !settled || id !== settled.id).length;
    rows.push({
      kind: line.kind ?? '',
      text,
      early,
      flashes,
      lineDone,
      words: said.length,
      speakS: +(said.at(-1)!.at / 1000).toFixed(1),
      calls: spec.stats.calls - callsBefore,
      firstDraft,
      atEndText: atEnd?.text ?? '',
      atEndQuestion: atEnd?.question ?? '',
      kept: !!(settled && atEnd && atEnd.id === settled.id),
      visible,
      confirmed,
      done,
      answer: settled?.text ?? '',
      answerQuestion: settled?.question ?? '',
    });
  }
  spec.stop();
  if (warm) clearInterval(warm);

  const answered = rows.filter((r) => r.answer);
  const num = (k: string, from = answered) => from.map((r) => r[k] as number).filter(Number.isFinite);
  const withDraft = answered.filter((r) => r.atEndText);
  const kept = answered.filter((r) => r.kept);
  const rewritten = answered.filter((r) => !r.kept);
  const p90 = (xs: number[]) => [...xs].sort((x, y) => x - y)[Math.min(xs.length - 1, Math.floor(xs.length * 0.9))];
  const measured = spec.stats.calls - spec.stats.unmeasured;
  const cost = costUsd(b, spec.stats.usage);
  const costAll = measured > 0 ? (cost / measured) * spec.stats.calls : 0;
  // A meeting hour where "Ellos" talk half of the time.
  const perHour = speechMs > 0 ? (costAll / speechMs) * 1_800_000 : 0;
  const u = spec.stats.usage;

  const out: string[] = [];
  out.push(`# ${NAME}`);
  out.push('');
  out.push(`Cerebro: ${b.id} ${b.model}. Contexto: ${WITH_CONTEXT ? 'sí' : 'no'}. Ritmo: un intento cada ${GAP} ms como mucho.`);
  const ear: Record<string, string> = {
    palabras: `cada palabra se ve ${STT_DELAY} ms después de dicha; la frase se da por terminada ${ENDPOINT} ms después de la última palabra.`,
    frase: `el de hoy. Espera ${SILENCE} ms de silencio y transcribir la frase tarda ${STT} ms.`,
    pausa: `a los ${PAUSE} ms de silencio manda a transcribir (${STT} ms). Si siguen callados cuando llega el texto, pregunta a la IA; si ya volvieron a hablar, lo descarta.`,
    vivo: `en vivo. Las palabras llegan ${STT_DELAY} ms después de dichas y la IA se consulta cuando la pausa llega a ${PAUSE} ms.`,
  };
  out.push(`Oído simulado: ${ear[EAR] ?? EAR}${WARM ? ` Conexión mantenida abierta cada ${WARM_EVERY} ms.` : ''}`);
  out.push('');
  const all = (k: string) => `${secs(median(num(k)))} de mediana, ${secs(Math.max(...num(k)))} en el peor caso`;
  out.push(`- **La respuesta definitiva empieza a verse a los ${all('visible')}.**`);
  out.push(`- Su primera línea se lee completa a los ${all('lineDone')}; toda la respuesta, a los ${all('done')}.`);
  if (EAR !== 'palabras') {
    const earlyAll = rows.reduce((n, r) => n + (r.early as number), 0);
    const flashAll = rows.reduce((n, r) => n + (r.flashes as number), 0);
    out.push(`- Consultas a la IA en pausas a mitad de frase: ${earlyAll}. Respuestas que salieron en pantalla y luego se cambiaron o se quitaron: ${flashAll}.`);
    out.push(`- Envíos a transcribir: ${sends}; de esos, ${wasted} llegaron cuando ya habían vuelto a hablar y se descartaron.`);
  }
  out.push(`- Frases de Ellos: ${rows.length}; con respuesta: ${answered.length}; sin nada que responder: ${rows.length - answered.length}.`);
  out.push(`- Ya había un borrador en pantalla cuando dejaron de hablar: ${withDraft.length} de ${answered.length}.`);
  out.push(`- Ese borrador quedó como respuesta definitiva, sin cambiarle una palabra: ${kept.length} de ${answered.length}. Estaba en pantalla desde ${secs(median(num('visible', kept)))} (mediana) y quedó confirmado a los ${secs(median(num('confirmed', kept)))}.`);
  out.push(`- Hubo que escribir una respuesta nueva al final: ${rewritten.length} de ${answered.length}. Empezó a verse a los ${secs(median(num('visible', rewritten)))} (mediana; peor caso ${secs(Math.max(...num('visible', rewritten)))}) y quedó completa a los ${secs(median(num('done', rewritten)))}.`);
  out.push(`- La IA tarda en soltar la primera palabra: ${Math.round(median(firstWord))} ms de mediana, ${Math.round(p90(firstWord))} ms en el peor 10 %.`);
  out.push(`- Llamadas a la IA: ${spec.stats.calls} (${(spec.stats.calls / rows.length).toFixed(1)} por frase); sin medir por cancelarse antes: ${spec.stats.unmeasured}.`);
  out.push(`- Tokens medidos: entrada ${u.input}, entrada reutilizada ${u.cachedInput}, guardada para reutilizar ${u.cacheWrite}, salida ${u.output}.`);
  out.push(`- Costo de esta llamada: ${costAll.toFixed(4)} USD (medido ${cost.toFixed(4)}; el resto estimado). Por hora de reunión, si Ellos hablan la mitad del tiempo: ${perHour.toFixed(2)} USD.`);
  if (problems.length) out.push(`- Problemas: ${[...new Set(problems)].join('; ')}`);
  out.push('');
  for (const r of rows) {
    out.push(`## [${r.kind}] ${r.text}`);
    out.push(`${r.words} palabras, ${r.speakS} s hablando, ${r.calls} llamadas. Primer borrador ${secs(r.firstDraft as number)}.${r.flashes ? ` Respuestas que no se quedaron: ${r.flashes}.` : ''}`);
    if (!r.answer) {
      out.push(r.atEndText ? `- En pantalla al dejar de hablar: ${one(r.atEndText as string)}` : '- En pantalla al dejar de hablar: nada de esta frase.');
      out.push('- Definitiva: (nada que responder)');
    } else if (r.kept) {
      out.push(`- Definitiva, ya en pantalla desde ${secs(r.visible as number)} (hecha con «${r.answerQuestion}») y confirmada a los ${secs(r.confirmed as number)}: ${one(r.answer as string)}`);
    } else {
      if (r.atEndText) out.push(`- En pantalla al dejar de hablar (hecho con «${r.atEndQuestion}»): ${one(r.atEndText as string)}`);
      else out.push('- En pantalla al dejar de hablar: nada de esta frase.');
      out.push(`- Definitiva nueva, empieza ${secs(r.visible as number)}, completa ${secs(r.done as number)}: ${one(r.answer as string)}`);
    }
    out.push('');
  }
  fs.mkdirSync(path.join(HERE, 'resultados'), { recursive: true });
  fs.writeFileSync(path.join(HERE, 'resultados', `${NAME}.md`), out.join('\n'));
  fs.writeFileSync(path.join(HERE, 'resultados', `${NAME}.json`), JSON.stringify({ name: NAME, stats: spec.stats, firstWord, sends, wasted, rows }, null, 1));
});
