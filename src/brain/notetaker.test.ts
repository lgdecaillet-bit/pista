import { describe, expect, it } from 'vitest';
import { CONSULTING_SECTIONS, emptyNotes, formatNotes, type Notes } from '../shared/notes';
import { EMPTY_PROFILE } from '../shared/profile';
import { Notetaker, notesSystemPrompt, type NoteLine } from './notetaker';
import { BrainError, type Brain, type BrainRequest, type Usage } from './provider';

interface Call {
  req: BrainRequest;
  answer(text: string, usage?: Partial<Usage>): Promise<void>;
  fail(error: unknown): Promise<void>;
  aborted(): boolean;
}

const flush = () => new Promise((r) => setTimeout(r, 0));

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
          answer: async (text, u = {}) => {
            onText(text);
            resolve({ input: 800, cachedInput: 0, cacheWrite: 0, output: 200, ...u });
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

function setup(o: { on?: boolean } = {}) {
  const { brain, calls } = fakeBrain();
  let t = 0;
  const seen: { meetingId: number; notes: Notes; text: string }[] = [];
  const problems: { error: Error; meetingId: number }[] = [];
  const nt = new Notetaker(
    brain,
    {
      onNotes: (meetingId, notes, text) => seen.push({ meetingId, notes, text }),
      onProblem: (error, meetingId) => problems.push({ error, meetingId }),
    },
    { now: () => t, checkEveryMs: 0 },
  );
  nt.setOn(o.on ?? true);
  let id = 0;
  const say = (n: number, speaker: 'yo' | 'ellos' = 'ellos') => {
    for (let i = 0; i < n; i++) nt.add({ id: ++id, speaker, text: `Frase ${id}.` });
  };
  return { nt, brain, calls, seen, problems, say, at: (ms: number) => (t = ms) };
}

/** The tests of Phase 7 run in Consultoría, the only mode then. */
const CONS = { mode: 'consultoria' } as const;

const S1 = '## Situación\n- Distribuidora que crece rápido.\n## Dolores\n- Atrasos en las entregas.\n## Datos\n- 180 pedidos al día.\n## Hipótesis\n## Por confirmar\n## Próximos pasos';

describe('Notetaker', () => {
  it('lleva el perfil y el objetivo en cada pasada, y el objetivo nuevo desde la siguiente', async () => {
    const { nt, calls, say } = setup();
    const profile = { ...EMPTY_PROFILE, name: 'Ana Rojas', offer: 'Diagnóstico de bodega.' };
    nt.start(1, emptyNotes(), { ...CONS, profile, goal: 'Entender los atrasos' });
    say(12);
    expect(calls[0].req.system).toContain('Perfil de «Yo»');
    expect(calls[0].req.system).toContain('Lo que «Yo» quiere lograr en esta reunión: Entender los atrasos');
    expect(calls[0].req.system).toContain('en las notas va solo lo que se dijo');
    await calls[0].answer(S1);
    nt.setContext({ profile, goal: 'Acordar la visita' });
    say(12);
    expect(calls[1].req.system).toContain('Acordar la visita');
    expect(calls[1].req.system).not.toContain('Entender los atrasos');
  });

  it('sin perfil ni objetivo, las reglas de siempre; con «Personal», sin la consultoría', () => {
    expect(notesSystemPrompt({ ...CONS, profile: EMPTY_PROFILE, goal: ' ' })).toBe(notesSystemPrompt(CONS));
    expect(notesSystemPrompt(CONS)).toContain('consultoría');
    const personal = notesSystemPrompt({ ...CONS, profile: { ...EMPTY_PROFILE, use: 'personal', name: 'Ana' } });
    expect(personal).not.toContain('consultoría');
    expect(personal).toContain('vida personal');
  });
  it('a los 90 s llama solo si hay frases nuevas', async () => {
    const { nt, calls, say, at } = setup();
    nt.start(1, emptyNotes(), CONS);
    at(91_000);
    nt.check();
    expect(calls).toHaveLength(0); // 90 s without lines: nothing to note
    say(1);
    expect(calls).toHaveLength(1);
    expect(calls[0].req.live).toContain('Ellos: Frase 1.');
  });

  it('una frase espera a que pasen los 90 s desde la última pasada', async () => {
    const { nt, calls, say, at } = setup();
    nt.start(1, emptyNotes(), CONS);
    at(10_000);
    say(1);
    at(89_000);
    nt.check();
    expect(calls).toHaveLength(0);
    at(90_000);
    nt.check();
    expect(calls).toHaveLength(1);
  });

  it('llama apenas hay 12 frases nuevas, sin esperar los 90 s', async () => {
    const { nt, calls, say, at } = setup();
    nt.start(1, emptyNotes(), CONS);
    at(5_000);
    say(11);
    expect(calls).toHaveLength(0);
    say(1);
    expect(calls).toHaveLength(1);
    expect(calls[0].req.live).toContain('Frase 1.');
    expect(calls[0].req.live).toContain('Frase 12.');
  });

  it('apagado no llama nunca, y lo dicho mientras estaba apagado no se manda después', async () => {
    const { nt, calls, say, at } = setup({ on: false });
    nt.start(1, emptyNotes(), CONS);
    say(30);
    at(500_000);
    nt.check();
    expect(calls).toHaveLength(0);
    nt.setOn(true);
    nt.check();
    expect(calls).toHaveLength(0); // what was said while off is not queued
    say(1);
    at(600_000);
    nt.check();
    expect(calls).toHaveLength(1);
    expect(calls[0].req.live).not.toContain('Frase 1.');
    expect(calls[0].req.live).toContain('Frase 31.');
  });

  it('sin cerebro (sin clave de Claude) no llama', async () => {
    const { nt, calls, say } = setup();
    nt.setBrain(null);
    nt.start(1, emptyNotes(), CONS);
    say(20);
    expect(calls).toHaveLength(0);
  });

  it('en pausa no empieza ninguna pasada; al seguir, sí', async () => {
    const { nt, calls, say } = setup();
    nt.start(1, emptyNotes(), CONS);
    nt.setPaused(true);
    say(12);
    expect(calls).toHaveLength(0);
    nt.setPaused(false);
    expect(calls).toHaveLength(1);
  });

  it('une las notas: manda las que tiene, conserva las secciones y descarta las inventadas', async () => {
    const { nt, calls, seen, say } = setup();
    nt.start(7, emptyNotes(), CONS);
    say(12);
    await calls[0].answer(S1);
    expect(seen).toHaveLength(1);
    expect(seen[0].meetingId).toBe(7);
    expect(seen[0].notes['Datos']).toEqual(['180 pedidos al día.']);
    expect(seen[0].text).toBe(formatNotes(seen[0].notes, CONSULTING_SECTIONS));
    say(12);
    // The next pass gets the notes so far and, as context, the last lines already noted.
    expect(calls[1].req.history).toContain('## Datos\n- 180 pedidos al día.');
    expect(calls[1].req.history).toContain('Ellos: Frase 12.');
    expect(calls[1].req.live).toContain('Frase 13.');
    expect(calls[1].req.live).not.toContain('Frase 12.');
    // The answer forgets «Datos» and makes up a section: «Datos» stays, the made-up one goes.
    await calls[1].answer(
      '## Situación\n- Distribuidora que crece rápido.\n## Dolores\n- Atrasos en las entregas.\n- Quiebres de stock tarde.\n## Otros\n- Algo suelto\n## Hipótesis\n## Por confirmar\n## Próximos pasos\n- Visita a bodega.',
    );
    const last = seen.at(-1)!.notes;
    expect(last['Datos']).toEqual(['180 pedidos al día.']);
    expect(last['Dolores']).toEqual(['Atrasos en las entregas.', 'Quiebres de stock tarde.']);
    expect(last['Próximos pasos']).toEqual(['Visita a bodega.']);
    expect(JSON.stringify(last)).not.toContain('Algo suelto');
  });

  it('una respuesta sin ninguna sección no borra nada y se avisa', async () => {
    const { nt, calls, seen, problems, say } = setup();
    nt.start(1, emptyNotes(), CONS);
    say(12);
    await calls[0].answer(S1);
    say(12);
    await calls[1].answer('Lo siento, no entendí la reunión.');
    expect(seen).toHaveLength(1);
    expect(problems).toHaveLength(1);
    expect(nt.notes?.['Situación']).toEqual(['Distribuidora que crece rápido.']);
  });

  it('una respuesta cortada en su tope suma lo nuevo sin quitar lo anterior', async () => {
    const { nt, calls, seen, say } = setup();
    nt.start(1, emptyNotes(), CONS);
    say(12);
    await calls[0].answer(S1);
    say(12);
    await calls[1].answer('## Situación\n- Distribuidora que crece rápido.\n## Dolores\n- Quiebres de', { output: 1200 });
    const last = seen.at(-1)!.notes;
    expect(last['Dolores']).toEqual(['Atrasos en las entregas.', 'Quiebres de']);
    expect(last['Datos']).toEqual(['180 pedidos al día.']);
  });

  it('una frase que sale de la transcripción (eco, apuesta reemplazada) sale también de la cola', async () => {
    const { nt, calls, say } = setup();
    nt.start(1, emptyNotes(), CONS);
    say(11);
    nt.remove([3, 4]);
    say(2);
    expect(calls).toHaveLength(0);
    say(1);
    expect(calls).toHaveLength(1);
    expect(calls[0].req.live).not.toContain('Frase 3.');
  });

  it('apagarlo cancela la pasada en curso y deja lo ya anotado', async () => {
    const { nt, calls, seen, say } = setup();
    nt.start(1, emptyNotes(), CONS);
    say(12);
    await calls[0].answer(S1);
    say(12);
    nt.setOn(false);
    expect(calls[1].aborted()).toBe(true);
    await calls[1].answer('## Situación\n- Otra cosa.');
    expect(seen).toHaveLength(1);
    expect(nt.notes?.['Situación']).toEqual(['Distribuidora que crece rápido.']);
    expect(nt.stats.unmeasured).toBe(1);
  });

  it('al terminar hace una última pasada con lo que faltaba, después de la que estaba en curso', async () => {
    const { nt, calls, seen, say } = setup();
    nt.start(1, emptyNotes(), CONS);
    say(12);
    say(3); // these wait: there is a pass out
    expect(calls).toHaveLength(1);
    const done = nt.finish(10_000);
    await calls[0].answer(S1);
    await flush();
    expect(calls).toHaveLength(2);
    expect(calls[1].req.live).toContain('Frase 15.');
    await calls[1].answer(S1.replace('## Próximos pasos', '## Próximos pasos\n- Mandar la planilla.'));
    await done;
    expect(seen.map((s) => s.meetingId)).toEqual([1, 1]);
    expect(seen.at(-1)!.notes['Próximos pasos']).toEqual(['Mandar la planilla.']);
    expect(nt.busy).toBe(false);
  });

  it('el tope de tiempo no pierde el resultado: llega tarde y va a su reunión, no a la siguiente', async () => {
    const { nt, calls, seen, say } = setup();
    nt.start(1, emptyNotes(), CONS);
    say(12);
    // The cap is 5 ms: finish() resolves before the AI answers.
    await nt.finish(5);
    nt.start(2, emptyNotes(), CONS);
    say(12);
    expect(calls).toHaveLength(2);
    await calls[0].answer(S1);
    expect(seen).toEqual([expect.objectContaining({ meetingId: 1 })]);
    // The new meeting starts with no notes: its pass did not get the old ones.
    expect(calls[1].req.history).toContain('(todavía no hay notas)');
    expect(nt.notes?.['Situación']).toEqual([]);
    await calls[1].answer('## Situación\n- Revisión del tablero de ventas.');
    expect(seen.at(-1)).toMatchObject({ meetingId: 2 });
  });

  it('sin frases pendientes, terminar no llama', async () => {
    const { nt, calls } = setup();
    nt.start(1, emptyNotes(), CONS);
    await nt.finish(1000);
    expect(calls).toHaveLength(0);
  });

  it('salir de Pista cancela todo y no avisa nada más', async () => {
    const { nt, calls, seen, say } = setup();
    nt.start(1, emptyNotes(), CONS);
    say(12);
    nt.stop();
    expect(calls[0].aborted()).toBe(true);
    await calls[0].answer(S1);
    expect(seen).toHaveLength(0);
  });

  it('si falla, las frases esperan y no reintenta hasta la próxima vuelta', async () => {
    const { nt, calls, problems, say, at } = setup();
    nt.start(1, emptyNotes(), CONS);
    say(12);
    await calls[0].fail(new BrainError('network', 'No hay conexión con Anthropic.'));
    expect(problems[0].error.message).toBe('No hay conexión con Anthropic.');
    say(12);
    expect(calls).toHaveLength(1); // no retry storm with 24 lines waiting
    at(90_000);
    nt.check();
    expect(calls).toHaveLength(2);
    expect(calls[1].req.live).toContain('Frase 1.');
    expect(calls[1].req.live).toContain('Frase 24.');
  });

  it('lleva el gasto de cada pasada', async () => {
    const { nt, brain, calls, say } = setup();
    nt.start(1, emptyNotes(), CONS);
    say(12);
    await calls[0].answer(S1, { input: 1000, output: 300 });
    say(12);
    await calls[1].answer(S1, { input: 0, cachedInput: 500, output: 100 });
    expect(nt.stats).toMatchObject({ calls: 2, passes: 2, failed: 0, usage: { input: 1000, cachedInput: 500, cacheWrite: 0, output: 400 } });
    expect(nt.costUsd).toBeCloseTo((1000 * brain.price.input + 500 * brain.price.cachedInput + 400 * brain.price.output) / 1e6);
  });

  it('empieza con las notas que la reunión ya tenía', async () => {
    const { nt, calls, say } = setup();
    const notes = emptyNotes();
    notes['Datos'] = ['Cuatro personas por turno.'];
    nt.start(3, notes, CONS);
    say(12);
    expect(calls[0].req.history).toContain('- Cuatro personas por turno.');
  });

  it('no manda más de 40 frases por pasada; las otras van en la siguiente', async () => {
    const { nt, calls } = setup();
    nt.start(1, emptyNotes(), CONS);
    nt.setPaused(true);
    const lines: NoteLine[] = Array.from({ length: 50 }, (_, i) => ({ id: i + 1, speaker: 'ellos', text: `Frase ${i + 1}.` }));
    lines.forEach((l) => nt.add(l));
    nt.setPaused(false);
    expect(calls[0].req.live).toContain('Frase 40.');
    expect(calls[0].req.live).not.toContain('Frase 41.');
    await calls[0].answer(S1);
    expect(calls).toHaveLength(1); // 10 left: fewer than 12, they wait for the clock
  });
});
