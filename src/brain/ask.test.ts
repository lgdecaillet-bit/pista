import { describe, expect, it } from 'vitest';
import type { Suggestion } from '../shared/ipc';
import { Asker } from './ask';
import { BrainError, costUsd, type Brain, type BrainRequest, type Usage } from './provider';

interface Call {
  req: BrainRequest;
  say(text: string): void;
  done(usage?: Partial<Usage>): Promise<void>;
  fail(error: unknown): Promise<void>;
  aborted(): boolean;
}

/** A brain the test drives by hand: every stream() waits until the test says what it answers. */
function fakeBrain() {
  const calls: Call[] = [];
  const brain: Brain = {
    id: 'fake',
    model: 'claude-haiku-5-5',
    price: { input: 1, cachedInput: 0.1, cacheWrite: 1.25, output: 5 },
    stream(req, onText) {
      return new Promise<Usage>((resolve, reject) => {
        req.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        calls.push({
          req,
          say: (text) => onText(text),
          done: async (u = {}) => {
            resolve({ input: 100, cachedInput: 0, cacheWrite: 0, output: 10, ...u });
            await flush();
          },
          fail: async (error) => {
            reject(error);
            await flush();
          },
          aborted: () => req.signal?.aborted ?? false,
        });
      });
    },
  };
  return { brain, calls };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

function setup() {
  const { brain, calls } = fakeBrain();
  let t = 1_000;
  const seen: Suggestion[] = [];
  const lists: Suggestion[][] = [];
  const problems: BrainError[] = [];
  const asker = new Asker(
    brain,
    { onSuggestion: (s) => seen.push(s), onList: (l) => lists.push(l), onProblem: (e) => problems.push(e) },
    { now: () => t },
  );
  return { asker, brain, calls, seen, lists, problems, tick: (ms: number) => (t += ms), last: () => seen.at(-1)! };
}

const ELLOS = [{ speaker: 'ellos' as const, text: '¿Cuánto cuesta el paquete completo?' }];

describe('Asker', () => {
  it('shows «Pensando» at once, asks with the history and fills the question and the answer as they arrive', async () => {
    const { asker, calls, last, tick } = setup();
    const done = asker.ask(ELLOS);
    expect(last()).toMatchObject({ id: 1, question: null, text: '', writing: true, model: 'Claude Haiku 5.5' });
    await flush();
    expect(calls).toHaveLength(1);
    expect(calls[0].req.history).toContain('Ellos: ¿Cuánto cuesta el paquete completo?');
    expect(calls[0].req.system).toContain('Pregunta:');
    tick(900);
    calls[0].say('Pregunta: Cuánto cuesta el paquete');
    expect(last().question).toBeNull(); // its line is not complete yet
    calls[0].say(' completo\nEl paquete completo cuesta ___');
    expect(last()).toMatchObject({ question: 'Cuánto cuesta el paquete completo', text: 'El paquete completo cuesta ___', ms: 900 });
    tick(300);
    calls[0].say(' al mes.\n- Incluye soporte por ___');
    await calls[0].done();
    expect(last()).toMatchObject({ writing: false, ms: 900, text: 'El paquete completo cuesta ___ al mes.\n- Incluye soporte por ___' });
    expect(await done).toMatchObject({ id: 1, writing: false });
    expect(asker.busy).toBe(false);
  });

  it('waits for the history when it is still being transcribed', async () => {
    const { asker, calls, last } = setup();
    let give!: (t: typeof ELLOS) => void;
    void asker.ask(new Promise((r) => (give = r)));
    await flush();
    expect(calls).toHaveLength(0);
    expect(last()).toMatchObject({ question: null, writing: true });
    give(ELLOS);
    await flush();
    expect(calls).toHaveLength(1);
  });

  it('a new press cancels the one in progress, which leaves the list', async () => {
    const { asker, calls, lists } = setup();
    const first = asker.ask(ELLOS);
    await flush();
    calls[0].say('Pregunta: —\nTe propongo');
    const second = asker.ask([...ELLOS, { speaker: 'ellos', text: '¿Y el soporte?' }]);
    expect(calls[0].aborted()).toBe(true);
    expect(await first).toBeNull();
    expect(lists.at(-1)!.map((s) => s.id)).toEqual([2]);
    await flush();
    calls[1].say('Pregunta: Qué incluye el soporte\nIncluye soporte por ___.');
    await calls[1].done();
    expect(await second).toMatchObject({ id: 2, question: 'Qué incluye el soporte' });
    expect(asker.stats.calls).toBe(2);
  });

  it('a press while the history is still arriving cancels it before the AI is asked', async () => {
    const { asker, calls } = setup();
    let give!: (t: typeof ELLOS) => void;
    const first = asker.ask(new Promise((r) => (give = r)));
    void asker.ask(ELLOS);
    give(ELLOS);
    expect(await first).toBeNull();
    await flush();
    expect(calls).toHaveLength(1);
    expect(asker.stats.calls).toBe(1);
  });

  it('keeps the finished suggestions, oldest first', async () => {
    const { asker, calls } = setup();
    for (let i = 0; i < 3; i++) {
      void asker.ask(ELLOS);
      await flush();
      calls[i].say(`Pregunta: —\nRespuesta ${i + 1}`);
      await calls[i].done();
    }
    expect(asker.suggestions.map((s) => s.text)).toEqual(['Respuesta 1', 'Respuesta 2', 'Respuesta 3']);
  });

  it('keeps the spending of every call', async () => {
    const { asker, brain, calls } = setup();
    void asker.ask(ELLOS);
    await flush();
    await calls[0].done({ input: 1000, output: 50 });
    void asker.ask(ELLOS);
    await flush();
    await calls[1].done({ input: 0, cachedInput: 900, cacheWrite: 0, output: 40 });
    expect(asker.stats.usage).toEqual({ input: 1000, cachedInput: 900, cacheWrite: 0, output: 90 });
    expect(asker.costUsd).toBeCloseTo(costUsd(brain, asker.stats.usage));
    expect(asker.costUsd).toBeCloseTo((1000 * 1 + 900 * 0.1 + 90 * 5) / 1e6);
  });

  it('counts a cancelled call as unmeasured', async () => {
    const { asker } = setup();
    void asker.ask(ELLOS);
    await flush();
    void asker.ask(ELLOS);
    await flush();
    expect(asker.stats).toMatchObject({ calls: 2, unmeasured: 1 });
  });

  it('a failure shows on the card, is reported, and goes away with the next press', async () => {
    const { asker, calls, problems, last } = setup();
    void asker.ask(ELLOS);
    await flush();
    await calls[0].fail(new BrainError('limit', 'Anthropic llegó al límite de tu cuenta por ahora.'));
    expect(last()).toMatchObject({ writing: false, error: 'Anthropic llegó al límite de tu cuenta por ahora.' });
    expect(problems.map((p) => p.kind)).toEqual(['limit']);
    expect(asker.busy).toBe(false);
    void asker.ask(ELLOS);
    expect(asker.suggestions.map((s) => s.id)).toEqual([2]);
  });

  it('sends the end of a long conversation', async () => {
    const { asker, calls } = setup();
    const long = Array.from({ length: 200 }, (_, i) => ({ speaker: 'ellos' as const, text: `Frase número ${i} de la reunión.` }));
    void asker.ask(long);
    await flush();
    expect(calls[0].req.history).toContain('Frase número 199');
    expect(calls[0].req.history).not.toContain('Frase número 0 ');
    expect(calls[0].req.history.length).toBeLessThan(6100);
  });

  it('stop cancels the one in progress and keeps the rest', async () => {
    const { asker, calls } = setup();
    void asker.ask(ELLOS);
    await flush();
    calls[0].say('Pregunta: —\nUna');
    await calls[0].done();
    void asker.ask(ELLOS);
    await flush();
    asker.stop();
    expect(calls[1].aborted()).toBe(true);
    expect(asker.suggestions.map((s) => s.text)).toEqual(['Una']);
    expect(asker.busy).toBe(false);
  });

  it('a new brain keeps the list and is used from the next press', async () => {
    const { asker, calls } = setup();
    void asker.ask(ELLOS);
    await flush();
    calls[0].say('Pregunta: —\nUna');
    await calls[0].done();
    const other = fakeBrain();
    asker.setBrain(other.brain);
    void asker.ask(ELLOS);
    await flush();
    expect(calls).toHaveLength(1);
    expect(other.calls).toHaveLength(1);
    expect(asker.suggestions.map((s) => s.id)).toEqual([1, 2]);
  });

  it('a new meeting starts with no suggestions and nothing spent, and cancels the one in progress', async () => {
    const { asker, calls, lists } = setup();
    const first = asker.ask(ELLOS);
    await flush();
    calls[0].say('Pregunta: —\nAlgo.');
    await calls[0].done();
    await first;
    const second = asker.ask(ELLOS);
    await flush();
    expect(asker.stats.calls).toBe(2);
    asker.reset();
    expect(calls[1].aborted()).toBe(true);
    expect(await second).toBeNull();
    expect(asker.suggestions).toEqual([]);
    expect(lists.at(-1)).toEqual([]);
    expect(asker.stats).toEqual({ calls: 0, unmeasured: 0, usage: { input: 0, cachedInput: 0, cacheWrite: 0, output: 0 } });
    expect(asker.costUsd).toBe(0);
  });
});
