import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BrainError, type Brain, type BrainRequest, type Usage } from './provider';
import { Speculator, type Answer } from './speculator';

interface Call {
  req: BrainRequest;
  say(text: string): void;
  done(): Promise<void>;
  fail(error: unknown): Promise<void>;
  aborted(): boolean;
}

/** A brain the test drives by hand: every stream() waits until the test says what it answers. */
function fakeBrain() {
  const calls: Call[] = [];
  const brain: Brain = {
    id: 'fake',
    model: 'fake',
    price: { input: 1, cachedInput: 1, cacheWrite: 1, output: 1 },
    stream(req, onText) {
      return new Promise<Usage>((resolve, reject) => {
        req.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        calls.push({
          req,
          say: (text) => onText(text),
          done: async () => {
            resolve({ input: 100, cachedInput: 0, cacheWrite: 0, output: 10 });
            await Promise.resolve();
          },
          fail: async (error) => {
            reject(error);
            await Promise.resolve();
          },
          aborted: () => req.signal?.aborted ?? false,
        });
      });
    },
  };
  return { brain, calls };
}

function setup(options = {}) {
  const { brain, calls } = fakeBrain();
  const answers: (Answer | null)[] = [];
  const problems: BrainError[] = [];
  const s = new Speculator(brain, { onAnswer: (a) => answers.push(a), onProblem: (e) => problems.push(e) }, undefined, {
    gapMs: 700,
    minWords: 3,
    swapChars: 10,
    ...options,
  });
  return { s, calls, answers, problems, last: () => answers.at(-1) };
}

const LONG = 'El paquete completo cuesta ___ al mes.';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_000_000);
});
afterEach(() => vi.useRealTimers());

describe('Speculator', () => {
  it('answers a finished phrase and marks the answer as settled', async () => {
    const { s, calls, last } = setup();
    s.final('ellos', '¿Cuánto cuesta el paquete completo?');
    expect(calls).toHaveLength(1);
    expect(calls[0].req.live).toContain('¿Cuánto cuesta el paquete completo?');
    calls[0].say(LONG);
    expect(last()).toMatchObject({ text: LONG, writing: true, settled: true });
    await calls[0].done();
    expect(last()).toMatchObject({ writing: false, settled: true });
  });

  it('starts answering while they are still talking, at most once per gap, always with the latest words', () => {
    const { s, calls } = setup();
    s.partial('ellos', 'cuánto');
    s.partial('ellos', 'cuánto cuesta');
    expect(calls).toHaveLength(0); // too few words
    s.partial('ellos', 'cuánto cuesta el');
    expect(calls).toHaveLength(1);
    vi.advanceTimersByTime(300);
    s.partial('ellos', 'cuánto cuesta el paquete');
    vi.advanceTimersByTime(300);
    s.partial('ellos', 'cuánto cuesta el paquete completo');
    expect(calls).toHaveLength(1); // still inside the gap
    vi.advanceTimersByTime(100);
    expect(calls).toHaveLength(2);
    expect(calls[1].req.live).toContain('cuánto cuesta el paquete completo');
  });

  it('does not ask again when the words did not change', () => {
    const { s, calls } = setup();
    s.partial('ellos', 'cuánto cuesta el paquete');
    vi.advanceTimersByTime(1000);
    s.partial('ellos', 'Cuánto cuesta el paquete.');
    vi.advanceTimersByTime(1000);
    expect(calls).toHaveLength(1);
  });

  it('keeps the early answer when the phrase ends with the same words', async () => {
    const { s, calls, last } = setup();
    s.partial('ellos', 'cuánto cuesta el paquete completo');
    calls[0].say(LONG);
    expect(last()).toMatchObject({ settled: false });
    s.final('ellos', '¿Cuánto cuesta el paquete completo?');
    expect(calls).toHaveLength(1); // no second call: the early one was already the right one
    expect(calls[0].aborted()).toBe(false);
    expect(last()).toMatchObject({ text: LONG, settled: true, writing: true });
    await calls[0].done();
    expect(last()).toMatchObject({ settled: true, writing: false });
  });

  it('asks again when the phrase ended differently, and keeps the draft on screen until the new answer arrives', () => {
    const { s, calls, last } = setup();
    s.partial('ellos', 'cuánto cuesta el paquete');
    calls[0].say(LONG);
    s.final('ellos', '¿Cuánto cuesta el paquete completo y qué incluye el soporte?');
    expect(calls).toHaveLength(2);
    expect(calls[0].aborted()).toBe(false); // the draft keeps writing: it may be the one that stays
    expect(last()).toMatchObject({ text: LONG, settled: false });
    calls[1].say('Cuesta ___ e incluye soporte por chat.');
    expect(last()).toMatchObject({ text: 'Cuesta ___ e incluye soporte por chat.', settled: true });
    expect(calls[0].aborted()).toBe(true);
  });

  it('shows the AI the answer on screen, and keeps it untouched when the AI writes the same again', async () => {
    const { s, calls, answers, last } = setup();
    s.partial('ellos', 'cuánto cuesta el paquete');
    calls[0].say(LONG);
    await calls[0].done();
    const before = answers.length;
    vi.advanceTimersByTime(800);
    s.partial('ellos', 'cuánto cuesta el paquete completo al mes');
    expect(calls[1].req.live).toContain('Respuesta que ya está en pantalla');
    expect(calls[1].req.live).toContain(LONG);
    calls[1].say(LONG);
    await calls[1].done();
    expect(answers.length).toBe(before); // nothing changed on screen
    s.final('ellos', '¿Cuánto cuesta el paquete completo al mes?');
    expect(calls).toHaveLength(2); // that attempt was made with these same words: no new call
    expect(last()).toMatchObject({ id: 1, text: LONG, settled: true, writing: false });
  });

  it('settles the answer on screen when the same answer arrives after the phrase ended', async () => {
    const { s, calls, last } = setup();
    s.partial('ellos', 'cuánto cuesta el paquete');
    calls[0].say(LONG);
    await calls[0].done();
    s.final('ellos', '¿Cuánto cuesta el paquete completo?');
    expect(calls).toHaveLength(2);
    expect(last()).toMatchObject({ text: LONG, settled: false });
    calls[1].say(LONG);
    await calls[1].done();
    expect(last()).toMatchObject({ id: 1, text: LONG, settled: true });
  });

  it('leaves the screen alone when the new attempt writes the same main line again', async () => {
    const { s, calls, answers, last } = setup();
    const draft = 'Con SAP todavía no podemos, está planeado para 2027.\n- ¿Qué necesitan conectar?';
    s.partial('ellos', 'y con SAP porque toda');
    calls[0].say(draft);
    await calls[0].done();
    const before = answers.length;
    s.final('ellos', '¿Y con SAP? Porque toda nuestra facturación está ahí.');
    calls[1].say('Con SAP todavía no podemos,');
    expect(answers.length).toBe(before); // it starts the same way: wait
    calls[1].say(' está planeado para 2027.\n- ¿Qué información');
    expect(calls[1].aborted()).toBe(true); // no need to write it twice
    expect(last()).toMatchObject({ id: 1, text: draft, settled: true });
  });

  it('replaces the screen when the new attempt changes a figure, even if the rest is the same', async () => {
    const { s, calls, last } = setup();
    s.partial('ellos', 'cuánto cuesta el plan');
    calls[0].say('El plan cuesta ___ al mes, sin permanencia.\n- Incluye soporte.');
    await calls[0].done();
    s.final('ellos', '¿Cuánto cuesta el plan Pro?');
    calls[1].say('El plan cuesta 690.000 al mes, sin permanencia.\n- Incluye soporte.');
    expect(last()).toMatchObject({ id: 2, settled: true });
    expect(last()?.text).toContain('690.000');
  });

  it('does not offer for approval an answer that belongs to an earlier phrase', async () => {
    const { s, calls } = setup();
    s.final('ellos', '¿Cuánto cuesta el paquete completo?');
    calls[0].say(LONG);
    await calls[0].done();
    vi.advanceTimersByTime(800);
    s.partial('ellos', 'y cuánto se demora la implementación');
    expect(calls[1].req.live).not.toContain('Respuesta que ya está en pantalla');
  });

  it('a newer attempt lets the answer on screen finish its main line before replacing it', () => {
    const { s, calls, last } = setup();
    s.partial('ellos', 'pueden integrarlo con');
    calls[0].say('Sí, lo integramos con ___.');
    vi.advanceTimersByTime(800);
    s.partial('ellos', 'pueden integrarlo con HubSpot y con WhatsApp');
    expect(calls).toHaveLength(2);
    calls[1].say('Sí, con HubSpot y WhatsApp.');
    expect(last()?.text).toBe('Sí, lo integramos con ___.'); // still writing its main line: wait
    expect(calls[0].aborted()).toBe(false);
    calls[0].say('\n- ¿Cuál usan');
    expect(last()?.text).toBe('Sí, con HubSpot y WhatsApp.');
    expect(calls[0].aborted()).toBe(true);
  });

  it('while one attempt is on its way, newer words replace the attempt that has not answered yet', () => {
    const { s, calls } = setup({ gapMs: 100 });
    s.partial('ellos', 'cuánto cuesta el');
    vi.advanceTimersByTime(150);
    s.partial('ellos', 'cuánto cuesta el plan');
    vi.advanceTimersByTime(150);
    s.partial('ellos', 'cuánto cuesta el plan para');
    vi.advanceTimersByTime(150);
    s.partial('ellos', 'cuánto cuesta el plan para ocho');
    expect(calls).toHaveLength(4);
    expect(calls[0].aborted()).toBe(false); // the steady one keeps going
    expect(calls[1].aborted()).toBe(true);
    expect(calls[2].aborted()).toBe(true);
    expect(calls[3].aborted()).toBe(false); // the latest words are always on their way
  });

  it('shows nothing new when the AI says there is nothing to answer, and goes back to the last settled answer', async () => {
    const { s, calls, answers, last } = setup();
    s.final('ellos', '¿Cuánto cuesta el paquete completo?');
    calls[0].say(LONG);
    await calls[0].done();
    s.partial('ellos', 'bueno pues muchas gracias');
    vi.advanceTimersByTime(800); // the gap since the previous call
    calls[1].say('De nada, quedo atento a sus dudas.');
    expect(last()).toMatchObject({ text: 'De nada, quedo atento a sus dudas.', settled: false });
    s.final('ellos', 'Bueno, pues muchas gracias por todo.');
    calls[2].say('—');
    await calls[2].done();
    expect(last()).toMatchObject({ text: LONG, settled: true });
    expect(answers.every((a) => a?.text !== '—')).toBe(true);
  });

  it('clears the screen when the only draft turns out to need no answer', async () => {
    const { s, calls, last } = setup();
    s.partial('ellos', 'hola qué tal cómo');
    calls[0].say('Muy bien, gracias. ¿Y ustedes?');
    s.final('ellos', 'Hola, ¿qué tal?');
    calls[1].say('—');
    await calls[1].done();
    expect(last()).toBeNull();
  });

  it('gives the AI the conversation so far, with both sides', () => {
    const { s, calls } = setup();
    s.final('yo', 'Gracias por recibirnos.');
    s.final('ellos', 'El presupuesto ronda los cincuenta millones.');
    s.final('yo', 'Entendido.');
    s.final('ellos', '¿Cuánto cuesta el paquete?');
    const history = calls.at(-1)!.req.history;
    expect(history).toContain('Yo: Gracias por recibirnos.');
    expect(history).toContain('Ellos: El presupuesto ronda los cincuenta millones.');
    expect(history).not.toContain('¿Cuánto cuesta el paquete?'); // the phrase being answered goes in the live part
  });

  it('forgets the oldest part of a very long conversation', () => {
    const { s, calls } = setup({ historyChars: 200 });
    for (let i = 0; i < 20; i++) s.final('yo', `Frase número ${i} con algo de relleno para ocupar espacio.`);
    s.final('ellos', '¿Cuánto cuesta el paquete?');
    const history = calls.at(-1)!.req.history;
    expect(history).not.toContain('Frase número 0 ');
    expect(history).toContain('Frase número 19 ');
    expect(history.length).toBeLessThan(400);
  });

  it('slows down when the account reaches its limit, but still answers finished phrases', async () => {
    const { s, calls, problems } = setup();
    s.partial('ellos', 'cuánto cuesta el paquete');
    await calls[0].fail(new BrainError('limit', 'límite', 5));
    vi.advanceTimersByTime(1000);
    s.partial('ellos', 'cuánto cuesta el paquete completo y');
    vi.advanceTimersByTime(1000);
    expect(calls).toHaveLength(1); // early attempts are paused
    expect(problems).toHaveLength(0); // an early attempt failing is not worth a warning
    s.final('ellos', '¿Cuánto cuesta el paquete completo y el soporte?');
    expect(calls).toHaveLength(2);
    await calls[1].fail(new BrainError('limit', 'límite', 5));
    expect(problems).toHaveLength(1);
  });

  it('on a long phrase waits for a pause instead of asking every few words', () => {
    const { s, calls } = setup({ maxEagerRuns: 2, quietMs: 400 });
    let text = 'uno dos tres';
    s.partial('ellos', text);
    vi.advanceTimersByTime(800);
    s.partial('ellos', (text += ' cuatro cinco'));
    expect(calls).toHaveLength(2);
    for (let i = 0; i < 10; i++) {
      vi.advanceTimersByTime(300);
      s.partial('ellos', (text += ` palabra${i}`));
    }
    expect(calls).toHaveLength(2); // they never paused
    vi.advanceTimersByTime(400);
    expect(calls).toHaveLength(3);
    expect(calls[2].req.live).toContain('palabra9');
  });

  it('keeps the answer on screen untouched when the AI says it still works, and confirms it', async () => {
    const { s, calls, answers, last } = setup();
    s.partial('ellos', 'cuánto cuesta el paquete');
    calls[0].say(LONG);
    await calls[0].done();
    const shown = last()!.id;
    vi.advanceTimersByTime(800);
    s.partial('ellos', 'cuánto cuesta el paquete completo');
    expect(calls[1].req.live).toContain(LONG);
    expect(calls[1].req.live).toContain('IGUAL');
    const before = answers.length;
    calls[1].say('IGU');
    calls[1].say('AL');
    expect(calls[1].aborted()).toBe(true);
    expect(answers).toHaveLength(before); // the screen did not move
    s.final('ellos', '¿Cuánto cuesta el paquete completo?');
    expect(calls).toHaveLength(2); // the verdict for the same words is enough
    expect(last()).toMatchObject({ id: shown, text: LONG, settled: true });
  });

  it('confirms the answer on screen when the verdict arrives after they finished', async () => {
    const { s, calls, last } = setup();
    s.partial('ellos', 'cuánto cuesta el paquete');
    calls[0].say(LONG);
    await calls[0].done();
    const shown = last()!.id;
    s.final('ellos', '¿Cuánto cuesta el paquete completo?');
    expect(last()).toMatchObject({ id: shown, settled: false });
    calls[1].say('IGUAL');
    expect(last()).toMatchObject({ id: shown, text: LONG, settled: true });
  });

  it('replaces the answer on screen when the AI writes a new one, without showing the verdict word', async () => {
    const { s, calls, last } = setup();
    s.partial('ellos', 'cuánto cuesta el paquete');
    calls[0].say(LONG);
    await calls[0].done();
    s.final('ellos', '¿Cuánto cuesta el paquete completo y qué soporte incluye?');
    calls[1].say('NUE');
    expect(last()).toMatchObject({ text: LONG });
    calls[1].say('VA\nEl paquete completo cuesta ___ al mes e incluye soporte.');
    expect(last()).toMatchObject({ text: 'El paquete completo cuesta ___ al mes e incluye soporte.', settled: true });
  });

  it('does not take an answer that starts with the word «Igual» for a verdict', async () => {
    const { s, calls, last } = setup();
    s.partial('ellos', 'tendría que consultarlo con');
    calls[0].say('Claro, ¿qué necesita llevarle a su socio?');
    await calls[0].done();
    s.final('ellos', 'Tendría que consultarlo con mi socio, igual me interesa.');
    calls[1].say('Igual de interesados estamos nosotros: ¿le envío la propuesta hoy?');
    expect(calls[1].aborted()).toBe(false);
    expect(last()).toMatchObject({ text: 'Igual de interesados estamos nosotros: ¿le envío la propuesta hoy?' });
  });

  it('asks again when the AI approves an answer that is no longer on screen', async () => {
    const { s, calls, last } = setup({ gapMs: 100 });
    s.partial('ellos', 'cuánto cuesta el paquete');
    calls[0].say(LONG);
    await calls[0].done();
    vi.advanceTimersByTime(200);
    s.partial('ellos', 'cuánto cuesta el paquete completo y');
    vi.advanceTimersByTime(200);
    s.partial('ellos', 'cuánto cuesta el paquete completo y el soporte');
    expect(calls).toHaveLength(3);
    calls[1].say('NUEVA\nEl paquete completo cuesta ___ al mes, con soporte.');
    expect(last()).toMatchObject({ text: 'El paquete completo cuesta ___ al mes, con soporte.' });
    await calls[1].done();
    s.final('ellos', '¿Cuánto cuesta el paquete completo y el soporte?');
    calls[2].say('IGUAL'); // it approved the first answer, which is gone
    expect(calls).toHaveLength(4);
    expect(calls[3].req.live).toContain('con soporte.');
    calls[3].say('IGUAL');
    expect(last()).toMatchObject({ text: 'El paquete completo cuesta ___ al mes, con soporte.', settled: true });
  });

  it('counts what was spent', async () => {
    const { s, calls } = setup();
    s.final('ellos', '¿Cuánto cuesta el paquete?');
    calls[0].say(LONG);
    await calls[0].done();
    expect(s.stats.calls).toBe(1);
    expect(s.stats.usage).toMatchObject({ input: 100, output: 10 });
  });
});
