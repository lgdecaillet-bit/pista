// Phase 10c (entry 129 of the bitácora): two modes, General and Consultoría, each with its context. The golden rule
// (Consultoría without a context asks exactly what v0.5.0 asked) is in src/brain/golden.test.ts.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { briefContext, type BriefInput } from '../brain/brief';
import { Notetaker, notesHistory, notesRequest, notesSystemPrompt } from '../brain/notetaker';
import { systemPrompt } from '../brain/prompt';
import type { Brain, Usage } from '../brain/provider';
import { briefInput, listMeetings, meetingDetail, meetingMarkdown } from '../store/central';
import { ModesFile } from '../store/local';
import { Store } from '../store/store';
import { cleanModeContext, MODE_CONTEXT_MAX, storedMode } from './modes';
import {
  ALL_SECTIONS,
  CONSULTING_SECTIONS,
  emptyNotes,
  formatNotes,
  GENERAL_SECTIONS,
  mergeNotes,
  parseNotes,
  sectionsOf,
  visibleSections,
  type Notes,
} from './notes';
import { EMPTY_PROFILE } from './profile';

const dirs: string[] = [];
const tmp = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pista-modos-'));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

const CTX = 'Asesoro pymes de logística; me interesa detectar cuellos de botella en bodega.';

describe('el almacén de modos (modos.json)', () => {
  it('guarda el contexto de cada modo y lo lee al volver a abrir Pista', () => {
    const file = path.join(tmp(), 'modos.json');
    const m = new ModesFile(file);
    expect(m.get()).toEqual({ general: '', consultoria: '' });
    expect(m.set('consultoria', `  ${CTX}\r\nSegunda línea.  `)).toBe(`${CTX}\nSegunda línea.`);
    expect(new ModesFile(file).get()).toEqual({ general: '', consultoria: `${CTX}\nSegunda línea.` });
    m.set('general', 'Coordino un equipo.');
    expect(new ModesFile(file).get().general).toBe('Coordino un equipo.');
  });

  it('«Borrar contexto» deja el modo como viene; sin ningún contexto, no queda el archivo', () => {
    const file = path.join(tmp(), 'modos.json');
    const m = new ModesFile(file);
    m.set('consultoria', CTX);
    m.set('general', 'Algo');
    m.clear('consultoria');
    expect(new ModesFile(file).get()).toEqual({ general: 'Algo', consultoria: '' });
    m.clear('general');
    expect(fs.existsSync(file)).toBe(false);
  });

  it('corta en 2.000 caracteres; un archivo roto o con otras cosas es como si no estuviera', () => {
    const file = path.join(tmp(), 'modos.json');
    expect(new ModesFile(file).set('general', 'x'.repeat(MODE_CONTEXT_MAX + 500))).toHaveLength(MODE_CONTEXT_MAX);
    expect(cleanModeContext(42)).toBe('');
    fs.writeFileSync(file, '{ roto');
    expect(new ModesFile(file).get()).toEqual({ general: '', consultoria: '' });
    fs.writeFileSync(file, JSON.stringify({ contexto: { general: 7, ventas: 'otro modo', consultoria: 'ok' } }));
    expect(new ModesFile(file).get()).toEqual({ general: '', consultoria: 'ok' });
  });

  it('sin archivo (la prueba con audio) vive en memoria, desde --contexto-modo', () => {
    const m = new ModesFile(null, { consultoria: CTX });
    expect(m.get().consultoria).toBe(CTX);
    m.set('general', 'Otro');
    expect(m.get()).toEqual({ general: 'Otro', consultoria: CTX });
  });
});

describe('las secciones de cada modo', () => {
  it('Consultoría tiene las seis de siempre y General cuatro, con «Temas» primero', () => {
    expect(sectionsOf('consultoria')).toEqual(['Situación', 'Dolores', 'Datos', 'Hipótesis', 'Por confirmar', 'Próximos pasos']);
    expect(sectionsOf('general')).toEqual(['Temas', 'Datos', 'Por confirmar', 'Próximos pasos']);
    expect(ALL_SECTIONS[0]).toBe('Temas');
  });

  it('«Temas» no se pierde al leer, y una reunión de General se guarda con sus cuatro títulos', () => {
    const notes = emptyNotes();
    notes['Temas'] = ['Presupuesto del viaje'];
    notes['Próximos pasos'] = ['Reservar el hotel (lunes)'];
    const text = formatNotes(notes, GENERAL_SECTIONS);
    expect(text.split('\n').filter((l) => l.startsWith('## '))).toEqual(GENERAL_SECTIONS.map((s) => `## ${s}`));
    expect(parseNotes(text).notes).toEqual(notes);
  });

  it('se muestran las secciones del modo, y de las otras solo las que tienen puntos', () => {
    const notes = emptyNotes();
    expect(visibleSections(notes, 'general')).toEqual(['Temas', 'Datos', 'Por confirmar', 'Próximos pasos']);
    expect(visibleSections(notes, 'consultoria')).toEqual([...CONSULTING_SECTIONS]);
    notes['Hipótesis'] = ['Falta personal en el turno de noche'];
    expect(visibleSections(notes, 'general')).toEqual(['Temas', 'Datos', 'Hipótesis', 'Por confirmar', 'Próximos pasos']);
  });

  it('unir en General: cambian solo sus secciones; una de Consultoría que escriba Claude se deja afuera', () => {
    const before = emptyNotes();
    before['Temas'] = ['Viaje'];
    const merged = mergeNotes(before, '## Temas\n- Viaje\n- Hotel\n## Situación\n- Algo de consultoría\n## Datos\n- 3 noches', false, GENERAL_SECTIONS)!;
    expect(merged['Temas']).toEqual(['Viaje', 'Hotel']);
    expect(merged['Datos']).toEqual(['3 noches']);
    expect(merged['Situación']).toEqual([]);
    // Only headings of the other mode: nothing of this one, so the answer is no good.
    expect(mergeNotes(before, '## Situación\n- x\n## Dolores\n- y', false, GENERAL_SECTIONS)).toBeNull();
  });
});

describe('el anotador según el modo', () => {
  it('General usa un encuadre neutro, sus cuatro títulos y no habla de hipótesis ni de consultoría', () => {
    const p = notesSystemPrompt({ mode: 'general' });
    expect(p).toContain('en una reunión de trabajo o de su vida personal');
    expect(p).toContain('estos cuatro títulos');
    for (const s of GENERAL_SECTIONS) expect(p).toContain(`## ${s}:`);
    expect(p).not.toContain('## Situación');
    expect(p).not.toMatch(/hipótesis|consultoría/i);
    expect(notesRequest([{ id: 1, speaker: 'ellos', text: 'Hola' }], 'general')).toContain('con los cuatro títulos');
    // «Personal» does not touch General: it is already neutral.
    const personal = { ...EMPTY_PROFILE, use: 'personal' as const, name: 'Ana' };
    expect(notesSystemPrompt({ mode: 'general', profile: personal }).startsWith(p)).toBe(true);
  });

  it('el historial de General muestra sus secciones, vacías o no', () => {
    expect(notesHistory(emptyNotes(), [], 'general')).toBe('Notas hasta ahora:\n(todavía no hay notas)');
    const n = emptyNotes();
    n['Temas'] = ['Viaje'];
    expect(notesHistory(n, [], 'general')).toBe(`Notas hasta ahora:\n${formatNotes(n, GENERAL_SECTIONS)}`);
  });

  it('una pasada en General devuelve las notas con «Temas», y el modo no cambia con el objetivo', async () => {
    const calls: { system: string; answer: (t: string) => void }[] = [];
    const brain: Brain = {
      id: 'fake',
      model: 'claude-haiku-5-5',
      price: { input: 1, cachedInput: 0.1, cacheWrite: 1.25, output: 5 },
      stream: (req, onText) =>
        new Promise<Usage>((resolve) =>
          calls.push({
            system: req.system,
            answer: (t) => (onText(t), resolve({ input: 800, cachedInput: 0, cacheWrite: 0, output: 100 })),
          }),
        ),
    };
    const seen: { notes: Notes; text: string }[] = [];
    const nt = new Notetaker(brain, { onNotes: (_id, notes, text) => seen.push({ notes, text }) }, { now: () => 0, checkEveryMs: 0, everyLines: 1 });
    nt.setOn(true);
    nt.start(1, emptyNotes(), { mode: 'general', modeContext: 'Coordino un equipo.' });
    nt.add({ id: 1, speaker: 'ellos', text: 'Hablemos del viaje.' });
    calls[0].answer('## Temas\n- El viaje a Lima\n## Datos\n## Por confirmar\n## Próximos pasos');
    await new Promise((r) => setTimeout(r, 0));
    expect(seen[0].notes['Temas']).toEqual(['El viaje a Lima']);
    expect(seen[0].text).toBe(formatNotes(seen[0].notes, GENERAL_SECTIONS));
    nt.setContext({ goal: 'Cerrar las fechas' });
    nt.add({ id: 2, speaker: 'ellos', text: 'Y las fechas.' });
    expect(calls[1].system).toContain('estos cuatro títulos');
    expect(calls[1].system).toContain('Cerrar las fechas');
    expect(calls[1].system).toContain('Coordino un equipo.');
  });
});

describe('el contexto del modo en los pedidos', () => {
  it('Sugerir: va aparte, después del contexto, y no cambia la rama ni quita la advertencia de «___»', () => {
    const without = systemPrompt({ mode: 'consultoria' });
    const withCtx = systemPrompt({ mode: 'consultoria', modeContext: CTX });
    expect(withCtx.startsWith(without)).toBe(true);
    expect(withCtx).toContain('modo Consultoría');
    expect(withCtx).toContain(CTX);
    // The warning that makes Pista write «___» stays: the context is not something «Yo» loaded.
    expect(withCtx).toContain('«Yo» no cargó nada');
    expect(withCtx).toContain('Con SAP ___.');
    // With notes, the same branch as without the context.
    const notes = systemPrompt({ mode: 'general', notes: 'Mis apuntes' });
    expect(systemPrompt({ mode: 'general', notes: 'Mis apuntes', modeContext: CTX }).startsWith(notes)).toBe(true);
    // Sugerir is the same in both modes without a context.
    expect(systemPrompt({ mode: 'general' })).toBe(without);
  });

  it('el anotador: un bloque aparte, que no se anota', () => {
    const p = notesSystemPrompt({ mode: 'consultoria', modeContext: CTX, goal: 'Entender' });
    expect(p.startsWith(notesSystemPrompt({ mode: 'consultoria', goal: 'Entender' }))).toBe(true);
    expect(p).toContain(CTX);
    expect(p).toContain('no para anotarlo');
  });

  it('el contexto de un modo no se cuela en otro: cada pedido lleva solo el que le dan', () => {
    const general = systemPrompt({ mode: 'general', modeContext: 'Contexto de General' });
    expect(general).toContain('modo General');
    expect(general).not.toContain('Consultoría');
  });

  it('el brief: lleva su propia advertencia, para que no vaya al PDF lo que no se dijo', () => {
    const input: BriefInput = { title: 'R', startedAt: 0, endedAt: 60_000, guests: [], lines: [], mine: '', ai: '', mode: 'general' };
    const base = briefContext(input);
    const c = briefContext({ ...input, modeContext: CTX });
    expect(c.startsWith(base)).toBe(true);
    expect(c).toContain(CTX);
    expect(c).toContain('No escribas en el brief nada de esto que no se haya dicho en la reunión.');
  });
});

describe('la reunión guarda su modo y una copia del contexto', () => {
  it('la reunión guarda su copia, pero el brief no la lleva (entrada 130); una reunión vieja no tiene copia', () => {
    const store = new Store(':memory:');
    const modes = new ModesFile(null, { consultoria: 'El contexto de entonces' });
    const m = store.startMeeting({ startedAt: 1000, mode: 'consultoria' });
    store.setNote(m.id, 'contexto', modes.get().consultoria, 1000);
    store.addLine(m.id, { speaker: 'ellos', start: 1, end: 2, text: 'Hola' });
    store.endMeeting(m.id, 5000);
    modes.set('consultoria', 'Otro contexto, escrito después');
    expect(store.note(m.id, 'contexto')).toBe('El contexto de entonces');
    const r = briefInput(store, m.id, null);
    expect(r.ok && r.input.modeContext).toBeUndefined();
    expect(r.ok && r.input.mode).toBe('consultoria');
    // A meeting of v0.5.0: no copy, so no context, whatever modos.json says.
    const old = store.startMeeting({ startedAt: 2000 });
    store.addLine(old.id, { speaker: 'ellos', start: 1, end: 2, text: 'Hola' });
    store.endMeeting(old.id, 6000);
    expect(store.note(old.id, 'contexto')).toBeNull();
    const o = briefInput(store, old.id, null);
    expect(o.ok && o.input.modeContext).toBeUndefined();
    store.close();
  });

  it('el contexto no cuenta como nota ni va en el .md; el modo va en la lista y el detalle', () => {
    const store = new Store(':memory:');
    const m = store.startMeeting({ startedAt: 1000, mode: 'general' });
    store.setNote(m.id, 'contexto', CTX, 1000);
    store.setNote(m.id, 'ia', '## Temas\n- El viaje', 1000);
    store.endMeeting(m.id, 5000);
    expect(store.counts(m.id).notes).toBe(1);
    expect(listMeetings(store, null)[0].mode).toBe('general');
    expect(meetingDetail(store, m.id, null)?.mode).toBe('general');
    const md = meetingMarkdown(store, m.id)!;
    expect(md).not.toContain(CTX);
    expect(md).toContain('### Temas\n\n- El viaje');
    store.close();
  });

  it('las reuniones viejas son de Consultoría; un modo desconocido pasa a Consultoría', () => {
    const store = new Store(':memory:');
    const old = store.startMeeting({ startedAt: 1000 });
    expect(store.meeting(old.id)?.mode).toBe('consultoria');
    expect(storedMode('ventas')).toBe('consultoria');
    expect(storedMode(null)).toBe('consultoria');
    expect(storedMode('general')).toBe('general');
    store.close();
  });

  it('las notas de una reunión vieja de Consultoría se leen igual que en la v0.5.0', () => {
    const text = '## Situación\n- Usan Excel\n\n## Dolores\n- Quiebres de stock\n\n## Datos\n\n## Hipótesis\n\n## Por confirmar\n\n## Próximos pasos';
    const notes = parseNotes(text).notes;
    expect(formatNotes(notes, CONSULTING_SECTIONS)).toBe(text);
    expect(visibleSections(notes, 'consultoria')).toEqual([...CONSULTING_SECTIONS]);
  });
});
