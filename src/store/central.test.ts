import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  briefInput,
  cleanGoal,
  cleanGuests,
  cleanTitle,
  deleteMeeting,
  exportMeeting,
  exportName,
  listMeetings,
  meetingDetail,
  meetingMarkdown,
  saveExport,
  searchMeetings,
  updateMeeting,
} from './central';
import { Store } from './store';

const T0 = new Date(2026, 11, 15, 11, 2, 30).getTime();

/** A brief as Pista keeps it (shared/brief.ts). */
const BRIEF = [
  '## Título sugerido',
  'Diagnóstico de inventario con Bodega Norte',
  '',
  '## Participantes',
  '- Carla',
  '',
  '## Resumen',
  'Bodega Norte quiere dejar el Excel del inventario. Se acordó partir por un diagnóstico.',
  '',
  '## Puntos clave',
  '- El inventario se lleva en una planilla de Excel.',
  '',
  '## Decisiones',
  '',
  '## Compromisos',
  '- Carla: mandar las cotizaciones (___)',
  '',
  '## Preguntas abiertas',
  '- ¿Quién decide la compra?',
].join('\n');
let dir: string;
let store: Store;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pista-central-'));
  store = new Store(path.join(dir, 'pista.db'));
});
afterEach(() => {
  store.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

/** Two meetings like the ones Pista keeps: an older one that ended, with everything, and one in progress. */
function seed() {
  const a = store.startMeeting({ startedAt: T0 - 86_400_000 });
  store.addLine(a.id, { speaker: 'yo', start: 0.99, end: 4, text: 'Hola, gracias por recibirnos.' });
  store.addLine(a.id, { speaker: 'ellos', start: 9.4, end: 12, text: 'El inventario lo llevamos en una planilla de Excel.' });
  store.addSuggestion(a.id, {
    at: T0 - 86_400_000 + 12_000,
    question: '¿Cuánto cuesta?',
    text: 'Depende del alcance: lo vemos en ___.\n- Primero el diagnóstico.',
    costUsd: 0.0001,
    model: 'Claude Haiku 5.5',
  });
  store.setNote(a.id, 'mias', 'Preguntar quién decide la compra', T0 - 86_400_000 + 1000);
  store.setNote(a.id, 'ia', '## Situación\n- Usan Excel para el inventario.\n\n## Dolores\n- Quiebres de stock tardíos.', T0 - 86_400_000 + 30_000);
  store.endMeeting(a.id, T0 - 86_400_000 + 185_000);
  const b = store.startMeeting({ startedAt: T0 });
  store.addLine(b.id, { speaker: 'ellos', start: 2, end: 5, text: 'Necesitamos integrar HubSpot con la bodega.' });
  return { a: a.id, b: b.id };
}

describe('Central: listar, leer y buscar', () => {
  it('lista las reuniones de la más nueva a la más vieja, con sus cuentas y la que está en curso', () => {
    const { a, b } = seed();
    const list = listMeetings(store, b);
    expect(list.map((m) => m.id)).toEqual([b, a]);
    expect(list[0]).toMatchObject({ live: true, endedAt: null, lines: 1, suggestions: 0, notes: 0, hit: null });
    expect(list[1]).toMatchObject({ live: false, endedAt: T0 - 86_400_000 + 185_000, lines: 2, suggestions: 1, notes: 2, guests: [] });
    // Without a meeting in progress none is live.
    expect(listMeetings(store, null).some((m) => m.live)).toBe(false);
  });

  it('lee una reunión con su transcripción, sus sugerencias y sus dos notas', () => {
    const { a, b } = seed();
    const d = meetingDetail(store, a, b)!;
    expect(d.title).toBe('Reunión del 14 dic, 11:02');
    expect(d.transcript.map((l) => [l.speaker, l.start, l.text])).toEqual([
      ['yo', 0.99, 'Hola, gracias por recibirnos.'],
      ['ellos', 9.4, 'El inventario lo llevamos en una planilla de Excel.'],
    ]);
    expect(d.suggestions[0]).toMatchObject({ question: '¿Cuánto cuesta?', model: 'Claude Haiku 5.5' });
    expect(d.mine).toBe('Preguntar quién decide la compra');
    expect(d.ai).toContain('## Dolores');
    expect(meetingDetail(store, b, b)?.live).toBe(true);
    expect(meetingDetail(store, 999, b)).toBeNull();
  });

  it('busca en las transcripciones, sin acentos y por el comienzo de las palabras, y marca dónde', () => {
    const { a, b } = seed();
    const found = searchMeetings(store, 'planill excel', b);
    expect(found.map((m) => m.id)).toEqual([a]);
    expect(found[0].hit).toBe('El inventario lo llevamos en una [planilla] de [Excel].');
    expect(searchMeetings(store, 'hubspot', b).map((m) => [m.id, m.live])).toEqual([[b, true]]);
    expect(searchMeetings(store, 'nadie dijo esto', b)).toEqual([]);
  });

  it('busca también en el título y los invitados, sin acentos y en cualquier parte de la palabra', () => {
    const { a, b } = seed();
    updateMeeting(store, a, { title: 'Diagnóstico de bodega', guests: ['Andrés Rojas'] });
    expect(searchMeetings(store, 'diagnostico', b).map((m) => [m.id, m.hit])).toEqual([[a, null]]);
    expect(searchMeetings(store, 'andres', b).map((m) => m.id)).toEqual([a]);
    expect(searchMeetings(store, 'AGNÓS', b).map((m) => m.id)).toEqual([a]);
    // «bodega» is in the title of one and in a line of the other: both, the line one with where it was found.
    expect(searchMeetings(store, 'bodega', b).map((m) => [m.id, m.hit])).toEqual([
      [b, 'Necesitamos integrar HubSpot con la [bodega].'],
      [a, null],
    ]);
    // An empty search is the whole list.
    expect(searchMeetings(store, '  ', b).map((m) => m.id)).toEqual([b, a]);
  });
});

describe('Central: renombrar y cambiar los invitados', () => {
  it('cambia el título y los invitados, también de la reunión en curso', () => {
    const { a, b } = seed();
    expect(updateMeeting(store, b, { title: '  Kickoff   con Norte  ' })).toEqual({ ok: true });
    expect(store.meeting(b)?.title).toBe('Kickoff con Norte');
    expect(updateMeeting(store, a, { guests: ['Ana', ' ana ', '', 'Pedro  Pérez', 'Ána'] })).toEqual({ ok: true });
    expect(store.meeting(a)?.guests).toEqual(['Ana', 'Pedro Pérez']);
    // The title stays when only the guests change, and the other way around.
    expect(store.meeting(a)?.title).toBe('Reunión del 14 dic, 11:02');
    updateMeeting(store, a, { title: 'Otro' });
    expect(store.meeting(a)?.guests).toEqual(['Ana', 'Pedro Pérez']);
  });

  it('no deja un título vacío ni cambia una reunión que no está', () => {
    const { a } = seed();
    expect(updateMeeting(store, a, { title: '   ' })).toEqual({ ok: false, message: 'El título no puede quedar vacío.' });
    expect(store.meeting(a)?.title).toBe('Reunión del 14 dic, 11:02');
    expect(updateMeeting(store, 999, { title: 'Hola' }).ok).toBe(false);
  });

  it('limpia títulos e invitados: una línea, con tope de largo y de cantidad', () => {
    expect(cleanTitle('a\n  b')).toBe('a b');
    expect(cleanTitle('x'.repeat(200))).toHaveLength(120);
    expect(cleanGuests(Array.from({ length: 40 }, (_, i) => `Invitado ${i}`))).toHaveLength(30);
    expect(cleanGuests(['y'.repeat(100)])[0]).toHaveLength(80);
  });
});

describe('Central: el objetivo (Fase 10a)', () => {
  it('se guarda con la reunión, no cuenta como nota, y va al detalle, al brief y al .md', () => {
    const { a, b } = seed();
    expect(meetingDetail(store, a, b)?.goal).toBe('');
    store.setNote(a, 'objetivo', 'Entender dónde se atrasan las entregas', T0);
    expect(store.counts(a).notes).toBe(2);
    expect(listMeetings(store, b).find((m) => m.id === a)?.notes).toBe(2);
    expect(meetingDetail(store, a, b)?.goal).toBe('Entender dónde se atrasan las entregas');
    const r = briefInput(store, a, b);
    expect(r.ok && r.input.goal).toBe('Entender dónde se atrasan las entregas');
    expect(meetingMarkdown(store, a)).toContain('- **Objetivo:** Entender dónde se atrasan las entregas');
    expect(meetingMarkdown(store, b)).not.toContain('Objetivo');
  });

  it('se cambia desde la Central, en una línea y con tope; vacío es «sin objetivo»', () => {
    const { a } = seed();
    expect(updateMeeting(store, a, { goal: '  Cerrar\n la visita  ' })).toEqual({ ok: true });
    expect(store.note(a, 'objetivo')).toBe('Cerrar la visita');
    updateMeeting(store, a, { goal: '' });
    expect(meetingDetail(store, a, null)?.goal).toBe('');
    expect(cleanGoal('x'.repeat(400))).toHaveLength(300);
    expect(cleanGoal(7)).toBe('');
  });
});

describe('Central: el brief', () => {
  it('el detalle trae el último brief con su modelo, costo y fecha; sin brief, null', () => {
    const { a, b } = seed();
    expect(meetingDetail(store, a, b)!.brief).toBeNull();
    expect(meetingDetail(store, a, b)!.briefWork).toEqual({ making: false, problem: null, needsKey: false });
    store.replaceDocument(a, { kind: 'brief', body: BRIEF, model: 'claude-haiku-5-5', costUsd: 0.0012, at: T0 });
    expect(meetingDetail(store, a, b)!.brief).toEqual({ text: BRIEF, model: 'claude-haiku-5-5', costUsd: 0.0012, at: T0 });
  });

  it('«Regenerar» reemplaza el brief: queda uno solo por reunión', () => {
    const { a } = seed();
    store.replaceDocument(a, { kind: 'brief', body: '## Resumen\nPrimero.', model: 'claude-haiku-5-5', costUsd: 0.001, at: T0 });
    store.replaceDocument(a, { kind: 'brief', body: '## Resumen\nSegundo.', model: 'claude-haiku-5-5', costUsd: 0.002, at: T0 + 1000 });
    expect(store.countDocuments(a, 'brief')).toBe(1);
    expect(store.latestDocument(a, 'brief')).toMatchObject({ body: '## Resumen\nSegundo.', costUsd: 0.002, at: T0 + 1000 });
  });

  it('borrar la reunión borra su brief, y el buscador sigue sano', () => {
    const { a, b } = seed();
    store.replaceDocument(a, { kind: 'brief', body: BRIEF, model: 'claude-haiku-5-5', costUsd: 0.0012, at: T0 });
    store.replaceDocument(b, { kind: 'brief', body: BRIEF, model: 'claude-haiku-5-5', costUsd: 0.0012, at: T0 });
    expect(deleteMeeting(store, a, null)).toEqual({ ok: true });
    expect(store.latestDocument(a, 'brief')).toBeNull();
    expect(store.countDocuments(a, 'brief')).toBe(0);
    expect(store.latestDocument(b, 'brief')).not.toBeNull();
    expect(() => store.checkSearchIndex()).not.toThrow();
  });

  it('arma lo que va a Claude solo para una reunión que terminó y tiene algo que resumir', () => {
    const { a, b } = seed();
    updateMeeting(store, a, { guests: ['Ana'] });
    const r = briefInput(store, a, b);
    if (!r.ok) throw new Error(r.message);
    expect(r.input).toMatchObject({ title: 'Reunión del 14 dic, 11:02', guests: ['Ana'], mine: 'Preguntar quién decide la compra' });
    expect(r.input.lines.map((l) => l.text)).toEqual(['Hola, gracias por recibirnos.', 'El inventario lo llevamos en una planilla de Excel.']);
    expect(r.input.ai).toContain('## Situación');
    // In progress: not yet.
    expect(briefInput(store, b, b)).toEqual({ ok: false, message: 'El brief se arma cuando la reunión termina.' });
    // Gone.
    expect(briefInput(store, 999, null).ok).toBe(false);
    // Nothing said and nothing written: nothing to summarize.
    const empty = store.startMeeting({ startedAt: T0 + 3_600_000 });
    store.endMeeting(empty.id, T0 + 3_660_000);
    const none = briefInput(store, empty.id, null);
    expect(none.ok).toBe(false);
    if (!none.ok) expect(none.message).toContain('no hay con qué armar un brief');
  });
});

describe('Central: borrar', () => {
  it('borra una reunión con todo lo que tiene, sin dejar huérfanos en el buscador', () => {
    const { a, b } = seed();
    expect(deleteMeeting(store, a, b)).toEqual({ ok: true });
    expect(store.meeting(a)).toBeNull();
    expect(store.lines(a)).toEqual([]);
    expect(store.suggestions(a)).toEqual([]);
    expect(store.note(a, 'mias')).toBeNull();
    expect(store.note(a, 'ia')).toBeNull();
    expect(store.search('planilla')).toEqual([]);
    expect(() => store.checkSearchIndex()).not.toThrow();
    // The other meeting is untouched.
    expect(listMeetings(store, b).map((m) => [m.id, m.lines])).toEqual([[b, 1]]);
    expect(store.search('hubspot')).toHaveLength(1);
  });

  it('no borra la reunión en curso: primero se termina', () => {
    const { b } = seed();
    const r = deleteMeeting(store, b, b);
    expect(r.ok).toBe(false);
    expect(store.meeting(b)).not.toBeNull();
    store.endMeeting(b, T0 + 60_000);
    expect(deleteMeeting(store, b, null)).toEqual({ ok: true });
    expect(deleteMeeting(store, b, null).ok).toBe(false);
  });
});

describe('Central: exportar a .md', () => {
  it('arma el .md con la fecha, los invitados, las notas, las sugerencias y la transcripción', () => {
    const { a } = seed();
    updateMeeting(store, a, { guests: ['Ana', 'Pedro'] });
    const md = meetingMarkdown(store, a)!;
    expect(md).toBe(
      [
        '# Reunión del 14 dic, 11:02',
        '',
        '- **Fecha:** lunes 14 dic 2026, 11:02–11:05 (3 min)',
        '- **Invitados:** Ana, Pedro',
        '',
        '## Brief',
        '',
        '_No se armó un brief para esta reunión._',
        '',
        '## Mis notas',
        '',
        'Preguntar quién decide la compra',
        '',
        '## Notas de Pista',
        '',
        '### Situación',
        '',
        '- Usan Excel para el inventario.',
        '',
        '### Dolores',
        '',
        '- Quiebres de stock tardíos.',
        '',
        '## Sugerencias',
        '',
        '### 0:12 · Te preguntaron «¿Cuánto cuesta?»',
        '',
        'Depende del alcance: lo vemos en ___.\n- Primero el diagnóstico.',
        '',
        '## Transcripción',
        '',
        '**0:00 · Yo:** Hola, gracias por recibirnos.',
        '',
        '**0:09 · Ellos:** El inventario lo llevamos en una planilla de Excel.',
        '',
      ].join('\n'),
    );
  });

  it('dice qué falta en una reunión vacía, y la que está en curso dice desde cuándo', () => {
    const m = store.startMeeting({ startedAt: T0 });
    const md = meetingMarkdown(store, m.id)!;
    expect(md).toContain('- **Fecha:** martes 15 dic 2026, desde las 11:02 (en curso)');
    expect(md).toContain('_No escribiste notas._');
    expect(md).toContain('_El anotador no escribió nada._');
    expect(md).toContain('_No pediste sugerencias en esta reunión._');
    expect(md).toContain('_No hay transcripción._');
    expect(meetingMarkdown(store, 999)).toBeNull();
  });

  it('pone el brief arriba, por secciones, y lo que no salió lo dice', () => {
    const { a } = seed();
    store.replaceDocument(a, { kind: 'brief', body: BRIEF, model: 'claude-haiku-5-5', costUsd: 0.0012, at: T0 });
    const md = meetingMarkdown(store, a)!;
    const top = md.slice(0, md.indexOf('## Mis notas'));
    expect(top).toBe(
      [
        '# Reunión del 14 dic, 11:02',
        '',
        '- **Fecha:** lunes 14 dic 2026, 11:02–11:05 (3 min)',
        '',
        '## Brief',
        '',
        '### Resumen',
        '',
        'Bodega Norte quiere dejar el Excel del inventario. Se acordó partir por un diagnóstico.',
        '',
        '### Puntos clave',
        '',
        '- El inventario se lleva en una planilla de Excel.',
        '',
        '### Decisiones',
        '',
        '_No salió en la reunión._',
        '',
        '### Compromisos',
        '',
        '- Carla: mandar las cotizaciones (___)',
        '',
        '### Preguntas abiertas',
        '',
        '- ¿Quién decide la compra?',
        '',
        '',
      ].join('\n'),
    );
    // The offers (title and people) are not part of the sheet.
    expect(md).not.toContain('Título sugerido');
    expect(md).not.toContain('Participantes');
  });

  it('escribe el archivo con la fecha y el título, sin pisar otro con el mismo nombre', () => {
    const { a } = seed();
    updateMeeting(store, a, { title: 'Diagnóstico: bodega / Norte' });
    const out = path.join(dir, 'Descargas');
    const first = exportMeeting(store, a, out);
    const second = exportMeeting(store, a, out);
    expect(first).toMatchObject({ ok: true, name: '2026-12-14-diagnostico-bodega-norte.md', folder: out });
    expect(second).toMatchObject({ ok: true, name: '2026-12-14-diagnostico-bodega-norte-2.md' });
    if (!first.ok) throw new Error('no exportó');
    expect(fs.readFileSync(first.file, 'utf8')).toBe(meetingMarkdown(store, a));
    expect(exportMeeting(store, 999, out).ok).toBe(false);
    expect(exportName('¡¡¡', T0)).toBe('2026-12-15-reunion.md');
  });
});

describe('Central: el PDF va junto al .md (Fase 10b)', () => {
  it('lleva el nombre del .md con «.pdf» y nunca pisa otro archivo', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pista-pdf-'));
    try {
      const base = exportName('Propuesta a Distribuidora del Sur', new Date(2026, 11, 14, 15, 0).getTime()).replace(/\.md$/, '');
      const pdf = new Uint8Array(Buffer.from('%PDF-1.4 de prueba'));
      const a = saveExport(dir, base, 'pdf', pdf);
      const b = saveExport(dir, base, 'pdf', pdf);
      expect(a).toMatchObject({ ok: true, name: '2026-12-14-propuesta-a-distribuidora-del-sur.pdf' });
      expect(b).toMatchObject({ ok: true, name: '2026-12-14-propuesta-a-distribuidora-del-sur-2.pdf' });
      expect(fs.readFileSync(path.join(dir, '2026-12-14-propuesta-a-distribuidora-del-sur.pdf'), 'latin1')).toBe('%PDF-1.4 de prueba');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
