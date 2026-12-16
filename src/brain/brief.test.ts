import { describe, expect, it } from 'vitest';
import { parseBrief } from '../shared/brief';
import { EMPTY_PROFILE } from '../shared/profile';
import { BriefMaker, briefContext, briefSystemPrompt, briefTranscript, namedInMeeting, titleFromProfile, type BriefInput, type BriefResult } from './brief';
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
    price: { input: 0.1, cachedInput: 0.01, cacheWrite: 0.125, output: 0.5 },
    stream(req, onText) {
      return new Promise<Usage>((resolve, reject) => {
        req.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        calls.push({
          req,
          answer: async (text, u = {}) => {
            onText(text);
            resolve({ input: 4000, cachedInput: 0, cacheWrite: 0, output: 400, ...u });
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

const T0 = new Date(2026, 11, 15, 11, 2, 0).getTime();

const MEETING: BriefInput = {
  title: 'Reunión del 15 dic, 11:02',
  startedAt: T0,
  endedAt: T0 + 30 * 60_000,
  guests: ['Andrea Soto'],
  lines: [
    { speaker: 'ellos', start: 75, text: 'Hoy cotizamos unos 25 proyectos al mes, cada socio con su planilla.' },
    { speaker: 'yo', start: 3, text: 'Gracias por recibirnos.' },
    { speaker: 'ellos', start: 130, text: 'Carla te manda las cotizaciones del semestre el viernes.' },
  ],
  mine: 'Preguntar quién decide la compra',
  ai: '## Situación\n- Estudio con tres socios.',
};

const ANSWER = `## Título sugerido
Cotizaciones de Estudio Norte

## Participantes
- Carla
- Andrea Soto
- Roberto Fuentes

## Resumen
Cada socio cotiza con su planilla. Carla manda las cotizaciones el viernes.

## Puntos clave
- Unos 25 proyectos al mes.

## Decisiones

## Compromisos
- Carla: mandar las cotizaciones del semestre (el viernes)

## Preguntas abiertas
- ¿Quién decide la compra?`;

function setup() {
  const { brain, calls } = fakeBrain();
  let t = 0;
  const briefs: { meetingId: number; r: BriefResult }[] = [];
  const problems: { meetingId: number; error: Error }[] = [];
  const changes: number[] = [];
  const maker = new BriefMaker(
    brain,
    {
      onBrief: (meetingId, r) => briefs.push({ meetingId, r }),
      onProblem: (meetingId, error) => problems.push({ meetingId, error }),
      onChange: (meetingId) => changes.push(meetingId),
    },
    { now: () => (t += 250) },
  );
  return { maker, brain, calls, briefs, problems, changes };
}

describe('el pedido a Claude', () => {
  it('pide los siete títulos en orden y prohíbe inventar', () => {
    const p = briefSystemPrompt();
    const order = ['Título sugerido', 'Participantes', 'Resumen', 'Puntos clave', 'Decisiones', 'Compromisos', 'Preguntas abiertas'].map((s) =>
      p.indexOf(`## ${s}`),
    );
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(p).toContain('Nunca inventes nombres, cifras ni fechas');
    expect(p).toContain('«___»');
    expect(p).toContain('sin logos ni marca');
  });

  it('manda el título, la fecha, los invitados, las dos notas y la transcripción en orden, con su minuto', async () => {
    const { maker, calls } = setup();
    expect(maker.generate(7, MEETING)).toBe('started');
    expect(calls).toHaveLength(1);
    const { history, live, maxTokens } = calls[0].req;
    expect(history).toContain('Reunión: Reunión del 15 dic, 11:02');
    expect(history).toMatch(/Fecha: martes, 15 de diciembre de 2026, de 11:02 a 11:32/);
    expect(history).toContain('Invitados que anotó «Yo»: Andrea Soto');
    expect(history).toContain('Preguntar quién decide la compra');
    expect(history).toContain('## Situación\n- Estudio con tres socios.');
    expect(live.split('\n').slice(1, 4)).toEqual([
      '[0:03] Yo: Gracias por recibirnos.',
      '[1:15] Ellos: Hoy cotizamos unos 25 proyectos al mes, cada socio con su planilla.',
      '[2:10] Ellos: Carla te manda las cotizaciones del semestre el viernes.',
    ]);
    expect(maxTokens).toBe(2000);
  });

  it('sin notas lo dice, en vez de mandar un hueco', () => {
    const h = briefContext({ ...MEETING, guests: [], mine: ' ', ai: '' });
    expect(h).toContain('Invitados que anotó «Yo»: (ninguno)');
    expect(h).toContain('(no escribió notas)');
    expect(h).toContain('Notas de Pista (las tomó el anotador durante la reunión):\n(no hay)');
  });

  it('una reunión muy larga va con su comienzo y su final, y dice cuántas frases del medio faltan', () => {
    const lines = Array.from({ length: 1000 }, (_, i) => ({ speaker: 'ellos' as const, start: i * 10, text: `Frase número ${i} de la reunión larga.` }));
    const full = briefTranscript(lines, 1_000_000);
    expect(full.omitted).toBe(0);
    const cut = briefTranscript(lines, 9000);
    expect(cut.omitted).toBeGreaterThan(0);
    expect(cut.text.length).toBeLessThanOrEqual(9000 + 100);
    const rows = cut.text.split('\n');
    expect(rows[0]).toContain('Frase número 0 ');
    expect(rows[rows.length - 1]).toContain('Frase número 999 ');
    expect(cut.text).toContain(`[… se omitieron ${cut.omitted} frases del medio`);
    // The end gets the bigger share: that is where decisions and commitments usually are.
    const head = rows.findIndex((r) => r.startsWith('[…'));
    expect(rows.length - 1 - head).toBeGreaterThan(head);
    expect(briefTranscript([], 100)).toEqual({ text: '(no hay transcripción)', omitted: 0 });
  });
});

describe('BriefMaker', () => {
  it('manda el objetivo y el perfil, y no pone a «Yo» como participante aunque el perfil diga su nombre', async () => {
    const { maker, calls, briefs } = setup();
    const profile = { ...EMPTY_PROFILE, name: 'Andrea Soto', company: 'Rumbo Logística' };
    maker.generate(7, { ...MEETING, goal: 'Saber quién decide la compra', profile });
    const { system, history } = calls[0].req;
    expect(history).toContain('Objetivo que anotó «Yo» al empezar: Saber quién decide la compra');
    expect(history.startsWith('Perfil de «Yo»')).toBe(true);
    expect(system).toContain('A «Yo» no lo pongas aunque sepas su nombre por su perfil');
    await calls[0].answer(ANSWER);
    // «Andrea Soto» is «Yo» here: out, without counting as a made-up name.
    expect(briefs[0].r.brief.participants).toEqual(['Carla']);
    expect(briefs[0].r.droppedNames).toEqual(['Roberto Fuentes']);
    // Without them, the same request as before.
    expect(briefContext({ ...MEETING, goal: '', profile: EMPTY_PROFILE })).toBe(briefContext(MEETING));
  });
  it('devuelve el brief leído, con su costo, y descarta los nombres que nadie dijo', async () => {
    const { maker, calls, briefs, problems, changes } = setup();
    maker.generate(7, MEETING);
    expect(maker.making(7)).toBe(true);
    await calls[0].answer(ANSWER);
    expect(problems).toEqual([]);
    expect(briefs).toHaveLength(1);
    const { r } = briefs[0];
    expect(r.meetingId).toBe(7);
    expect(r.brief.title).toBe('Cotizaciones de Estudio Norte');
    // «Roberto Fuentes» appears nowhere in the meeting: out.
    expect(r.brief.participants).toEqual(['Carla', 'Andrea Soto']);
    expect(r.droppedNames).toEqual(['Roberto Fuentes']);
    expect(r.brief.commitments).toEqual(['Carla: mandar las cotizaciones del semestre (el viernes)']);
    expect(r.brief.decisions).toEqual([]);
    // What is kept reads back the same.
    expect(parseBrief(r.text).brief).toEqual(r.brief);
    // 4000 tokens in at 0.1 USD/M and 400 out at 0.5 USD/M.
    expect(r.costUsd).toBeCloseTo(0.0006, 6);
    expect(r).toMatchObject({ model: 'claude-haiku-5-5', cut: false, omitted: 0 });
    expect(maker.making(7)).toBe(false);
    expect(maker.problem(7)).toBeNull();
    expect(changes.length).toBeGreaterThanOrEqual(2);
    expect(maker.stats).toMatchObject({ calls: 1, made: 1, failed: 0 });
  });

  it('marca la respuesta cortada en su tope, y la guarda igual', async () => {
    const { maker, calls, briefs } = setup();
    maker.generate(7, MEETING);
    await calls[0].answer(ANSWER, { output: 2000 });
    expect(briefs[0].r.cut).toBe(true);
  });

  it('sin clave no llama: lo dice para que la Central ofrezca «Conectar»', () => {
    const { calls, briefs, problems } = setup();
    const maker = new BriefMaker(null, { onBrief: () => briefs.push({} as never), onProblem: () => problems.push({} as never) });
    expect(maker.hasBrain).toBe(false);
    expect(maker.generate(7, MEETING)).toBe('no-brain');
    expect(calls).toHaveLength(0);
    expect(maker.making(7)).toBe(false);
  });

  it('un segundo pedido para la misma reunión mientras se arma no llama otra vez; otra reunión sí', () => {
    const { maker, calls } = setup();
    expect(maker.generate(7, MEETING)).toBe('started');
    expect(maker.generate(7, MEETING)).toBe('busy');
    expect(maker.generate(8, MEETING)).toBe('started');
    expect(calls).toHaveLength(2);
  });

  it('un error de clave, de límite o de red queda con su texto, y se puede regenerar', async () => {
    const { maker, calls, briefs, problems } = setup();
    maker.generate(7, MEETING);
    await calls[0].fail(new BrainError('limit', 'Anthropic llegó al límite de tu cuenta por ahora.', 10));
    expect(problems.map((p) => [p.meetingId, p.error.message])).toEqual([[7, 'Anthropic llegó al límite de tu cuenta por ahora.']]);
    expect(problems[0].error).toBeInstanceOf(BrainError);
    expect(maker.problem(7)).toBe('Anthropic llegó al límite de tu cuenta por ahora.');
    expect(maker.making(7)).toBe(false);
    // «Regenerar»: the problem goes away while it tries again, and the brief arrives.
    maker.generate(7, MEETING);
    expect(maker.problem(7)).toBeNull();
    await calls[1].answer(ANSWER);
    expect(briefs).toHaveLength(1);
    expect(maker.stats).toMatchObject({ calls: 2, made: 1, failed: 1 });
  });

  it('una respuesta sin el brief es un problema, no un brief vacío', async () => {
    const { maker, calls, briefs, problems } = setup();
    maker.generate(7, MEETING);
    await calls[0].answer('Lo siento, no hay suficiente información.');
    expect(briefs).toEqual([]);
    expect(problems[0].error.message).toBe('La respuesta de Claude no traía el brief. Prueba de nuevo.');
    expect((problems[0].error as Error & { raw?: string }).raw).toBe('Lo siento, no hay suficiente información.');
  });

  it('un brief que llega para una reunión borrada se descarta', async () => {
    const { maker, calls, briefs, problems } = setup();
    maker.generate(7, MEETING);
    maker.cancel(7);
    expect(calls[0].aborted()).toBe(true);
    expect(maker.making(7)).toBe(false);
    // Even if the provider still answers, nothing is reported.
    await calls[0].answer(ANSWER);
    expect(briefs).toEqual([]);
    expect(problems).toEqual([]);
  });

  it('cambiar la clave cancela el brief en curso y pide volver a pedirlo', async () => {
    const { maker, calls, briefs, brain } = setup();
    maker.generate(7, MEETING);
    maker.setBrain(brain);
    expect(calls[0].aborted()).toBe(true);
    await calls[0].answer(ANSWER);
    expect(briefs).toEqual([]);
    expect(maker.problem(7)).toContain('Vuelve a pedirlo');
    expect(maker.generate(7, MEETING)).toBe('started');
  });

  it('una clave mala que el que escucha quita al vuelo no tapa su propio error', async () => {
    const { brain, calls } = fakeBrain();
    const seen: string[] = [];
    const maker: BriefMaker = new BriefMaker(brain, {
      onBrief: () => undefined,
      // Like main: a bad key takes the brain away at once.
      onProblem: (_id, e) => (seen.push(e.message), maker.setBrain(null)),
    });
    maker.generate(7, MEETING);
    await calls[0].fail(new BrainError('key', 'La clave de Anthropic no es válida.'));
    expect(seen).toEqual(['La clave de Anthropic no es válida.']);
    expect(maker.problem(7)).toBe('La clave de Anthropic no es válida.');
    expect(maker.hasBrain).toBe(false);
  });

  it('al salir de Pista se cancela todo y no se avisa nada', async () => {
    const { maker, calls, briefs, problems } = setup();
    maker.generate(7, MEETING);
    maker.stop();
    await calls[0].answer(ANSWER);
    expect(briefs).toEqual([]);
    expect(problems).toEqual([]);
  });
});

describe('el título sale de lo que se dijo, no del perfil (Fase 10b, entrada 123)', () => {
  const PROFILE = { ...EMPTY_PROFILE, name: 'Ana Rojas', company: 'Rumbo Logística' };
  const withCompany = ANSWER.replace('Cotizaciones de Estudio Norte', 'Propuesta de Rumbo Logística a Estudio Norte');

  it('la regla lo pide en el pedido', () => {
    expect(briefSystemPrompt()).toContain('No pongas el nombre de la empresa de «Yo» ni otro dato de su perfil que no se haya dicho en la reunión.');
  });

  it('un título con la empresa del perfil, que nadie dijo, se descarta y no se ofrece', async () => {
    const { maker, calls, briefs } = setup();
    maker.generate(7, { ...MEETING, profile: PROFILE });
    await calls[0].answer(withCompany);
    const { r } = briefs[0];
    expect(r.droppedTitle).toBe('Propuesta de Rumbo Logística a Estudio Norte');
    expect(r.brief.title).toBe('');
    expect(parseBrief(r.text).brief.title).toBe('');
    // The rest of the brief stays.
    expect(r.brief.summary).toContain('Cada socio cotiza');
  });

  it('si la empresa se dijo en la reunión, o no hay perfil, el título se queda', async () => {
    const said = { ...MEETING, profile: PROFILE, lines: [...MEETING.lines, { speaker: 'yo' as const, start: 200, text: 'En Rumbo Logística lo hacemos en tres semanas.' }] };
    const a = setup();
    a.maker.generate(7, said);
    await a.calls[0].answer(withCompany);
    expect(a.briefs[0].r).toMatchObject({ droppedTitle: null, brief: { title: 'Propuesta de Rumbo Logística a Estudio Norte' } });
    const b = setup();
    b.maker.generate(7, MEETING);
    await b.calls[0].answer(withCompany);
    expect(b.briefs[0].r.droppedTitle).toBeNull();
  });

  it('compara sin tildes ni mayúsculas, la empresa entera y en palabras completas; con «Personal» no hay empresa', () => {
    expect(titleFromProfile('PROPUESTA DE RUMBO LOGISTICA', PROFILE, 'nada')).toBe(true);
    expect(titleFromProfile('Rumbo de la logística del sur', PROFILE, 'nada')).toBe(false);
    expect(titleFromProfile('Propuesta de Rumbo Logísticas', PROFILE, 'nada')).toBe(false);
    expect(titleFromProfile('Propuesta de Rumbo Logística', { ...PROFILE, use: 'personal' }, 'nada')).toBe(false);
    expect(titleFromProfile('', PROFILE, 'nada')).toBe(false);
  });
});

describe('namedInMeeting', () => {
  it('acepta un nombre si una de sus palabras se dijo, con o sin tildes', () => {
    expect(namedInMeeting('Carla Méndez', 'carla manda el excel')).toBe(true);
    expect(namedInMeeting('José', 'jose llega tarde')).toBe(true);
    expect(namedInMeeting('Roberto Fuentes', 'Carla manda el Excel')).toBe(false);
    // Words of two letters do not count: «Al» is in many sentences.
    expect(namedInMeeting('Al Ruiz', 'vamos al grano')).toBe(false);
  });
});
