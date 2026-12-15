import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { defaultTitle, ftsQuery, Store } from './store';

const T0 = new Date(2026, 11, 14, 11, 2, 30).getTime();
let store: Store;
afterEach(() => store?.close());

describe('Store', () => {
  it('crea una reunión con el título por defecto, en consultoría y con el anotador apagado (entrada 96)', () => {
    store = new Store(':memory:');
    const m = store.startMeeting({ startedAt: T0 });
    expect(m.title).toBe('Reunión del 14 dic, 11:02');
    expect(store.meeting(m.id)).toEqual({
      id: m.id,
      title: 'Reunión del 14 dic, 11:02',
      mode: 'consultoria',
      startedAt: T0,
      endedAt: null,
      guests: [],
      annotator: false,
    });
    store.endMeeting(m.id, T0 + 60_000);
    expect(store.meeting(m.id)?.endedAt).toBe(T0 + 60_000);
    // Ending twice keeps the first end.
    store.endMeeting(m.id, T0 + 99_000);
    expect(store.meeting(m.id)?.endedAt).toBe(T0 + 60_000);
  });

  it('guarda líneas y sugerencias en orden, y las cuenta', () => {
    store = new Store(':memory:');
    const m = store.startMeeting({ startedAt: T0 });
    store.addLine(m.id, { speaker: 'ellos', start: 9.4, end: 11.8, text: 'El presupuesto ronda los 50 millones.' });
    const first = store.addLine(m.id, { speaker: 'yo', start: 1, end: 5.9, text: 'Hola, gracias por recibirnos.' });
    store.addSuggestion(m.id, { at: T0 + 12_000, question: '¿Cuánto cuesta?', text: 'Depende del alcance.', costUsd: 0.00012, model: 'Claude Haiku 5.5' });
    store.addSuggestion(m.id, { at: T0 + 30_000, question: '', text: 'Pregunta por los plazos.', costUsd: 0.0001 });
    expect(store.lines(m.id).map((l) => l.id)[0]).toBe(first);
    expect(store.lines(m.id)[1]).toMatchObject({ speaker: 'ellos', start: 9.4, end: 11.8 });
    expect(store.suggestions(m.id).map((s) => s.question)).toEqual(['¿Cuánto cuesta?', '']);
    expect(store.suggestions(m.id)[0].costUsd).toBeCloseTo(0.00012);
    expect(store.suggestions(m.id).map((s) => s.model)).toEqual(['Claude Haiku 5.5', null]);
    expect(store.counts(m.id)).toEqual({ lines: 2, suggestions: 2, notes: 0 });
  });

  it('quita líneas sueltas, también del buscador', () => {
    store = new Store(':memory:');
    const m = store.startMeeting({ startedAt: T0 });
    const echo = store.addLine(m.id, { speaker: 'yo', start: 3, end: 4, text: 'Integración con HubSpot' });
    store.addLine(m.id, { speaker: 'ellos', start: 3, end: 4, text: 'Integración con HubSpot' });
    store.removeLines([echo]);
    expect(store.lines(m.id).map((l) => l.speaker)).toEqual(['ellos']);
    expect(store.search('hubspot')).toHaveLength(1);
    expect(() => store.checkSearchIndex()).not.toThrow();
  });

  it('borrar una reunión borra en cascada sus líneas, sugerencias, notas, documentos y su rastro en el buscador', () => {
    store = new Store(':memory:');
    const a = store.startMeeting({ startedAt: T0 });
    const b = store.startMeeting({ startedAt: T0 + 3_600_000 });
    for (const m of [a, b]) {
      store.addLine(m.id, { speaker: 'ellos', start: 1, end: 2, text: 'Hablemos del presupuesto' });
      store.addSuggestion(m.id, { at: T0, question: '', text: 'x', costUsd: 0 });
      store.setNote(m.id, 'mias', 'llevar la propuesta', T0);
      store.setNote(m.id, 'ia', '## Situación', T0);
      store.addDocument(m.id, { kind: 'brief', body: '# Brief', model: 'claude-haiku-5-5', costUsd: 0.001, at: T0 });
    }
    store.deleteMeeting(a.id);
    // The cascade also runs the triggers: the search index has no leftovers of the deleted lines.
    expect(() => store.checkSearchIndex()).not.toThrow();
    expect(store.meeting(a.id)).toBeNull();
    expect(store.counts(a.id)).toEqual({ lines: 0, suggestions: 0, notes: 0 });
    expect(store.note(a.id, 'mias')).toBeNull();
    expect(store.search('presupuesto').map((h) => h.meetingId)).toEqual([b.id]);
    // The other meeting is untouched.
    expect(store.counts(b.id)).toEqual({ lines: 1, suggestions: 1, notes: 2 });
    expect(store.note(b.id, 'mias')).toBe('llevar la propuesta');
  });

  it('busca con y sin acentos, por el comienzo de la palabra, y marca dónde', () => {
    store = new Store(':memory:');
    const old = store.startMeeting({ startedAt: T0 });
    const recent = store.startMeeting({ startedAt: T0 + 86_400_000 });
    store.addLine(old.id, { speaker: 'ellos', start: 1, end: 2, text: 'La reunión de logística es el martes.' });
    store.addLine(recent.id, { speaker: 'yo', start: 1, end: 2, text: 'Revisemos la LOGISTICA del almacén.' });
    store.addLine(recent.id, { speaker: 'ellos', start: 3, end: 4, text: 'Nada que ver.' });
    expect(store.search('logistica').map((h) => h.meetingId)).toEqual([recent.id, old.id]);
    expect(store.search('Logística').map((h) => h.meetingId)).toEqual([recent.id, old.id]);
    expect(store.search('reunion')).toHaveLength(1);
    expect(store.search('almacen')[0].snippet).toBe('Revisemos la LOGISTICA del [almacén].');
    expect(store.search('logís mart')).toHaveLength(1); // every word, each as a prefix
    expect(store.search('ñandú')).toEqual([]);
    expect(store.search('  «»?  ')).toEqual([]);
  });

  it('cierra las reuniones que quedaron abiertas en su última línea o sugerencia', () => {
    store = new Store(':memory:');
    const a = store.startMeeting({ startedAt: T0 });
    store.addLine(a.id, { speaker: 'ellos', start: 10, end: 42.5, text: 'Hasta luego.' });
    store.addSuggestion(a.id, { at: T0 + 20_000, question: '', text: 'x', costUsd: 0 });
    const b = store.startMeeting({ startedAt: T0 + 100_000 });
    const c = store.startMeeting({ startedAt: T0 + 200_000 });
    store.endMeeting(c.id, T0 + 250_000);
    expect(store.endOrphans()).toBe(2);
    expect(store.meeting(a.id)?.endedAt).toBe(T0 + 42_500);
    expect(store.meeting(b.id)?.endedAt).toBe(T0 + 100_000);
    expect(store.meeting(c.id)?.endedAt).toBe(T0 + 250_000);
  });

  it('nunca reutiliza el id de una reunión ni de una línea borradas', () => {
    store = new Store(':memory:');
    const a = store.startMeeting({ startedAt: T0 });
    const line = store.addLine(a.id, { speaker: 'yo', start: 1, end: 2, text: 'hola' });
    store.deleteMeeting(a.id);
    const b = store.startMeeting({ startedAt: T0 + 1000 });
    expect(b.id).toBeGreaterThan(a.id);
    expect(store.addLine(b.id, { speaker: 'yo', start: 1, end: 2, text: 'hola' })).toBeGreaterThan(line);
  });

  it('lista, renombra y guarda invitados y el anotador', () => {
    store = new Store(':memory:');
    const a = store.startMeeting({ startedAt: T0 });
    const b = store.startMeeting({ startedAt: T0 + 1000, annotator: false });
    store.renameMeeting(a.id, 'Kickoff con «Acme»');
    store.setGuests(a.id, ['Ana', 'José Ñúñez']);
    store.setAnnotator(b.id, true);
    expect(store.meetings().map((m) => m.id)).toEqual([b.id, a.id]);
    expect(store.meeting(a.id)).toMatchObject({ title: 'Kickoff con «Acme»', guests: ['Ana', 'José Ñúñez'] });
    expect(store.meeting(b.id)?.annotator).toBe(true);
  });

  it('sobrevive a cerrar y abrir el archivo', () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pista-store-')), 'pista.db');
    store = new Store(file);
    const m = store.startMeeting({ startedAt: T0 });
    store.addLine(m.id, { speaker: 'ellos', start: 1, end: 2, text: 'Presupuesto' });
    store.close();
    store = new Store(file);
    expect(store.counts(m.id).lines).toBe(1);
    expect(store.search('presupuesto')).toHaveLength(1);
    store.close();
    fs.rmSync(path.dirname(file), { recursive: true, force: true });
    store = new Store(':memory:');
  });
});

describe('defaultTitle y ftsQuery', () => {
  it('pone ceros en la hora y usa los meses en castellano', () => {
    expect(defaultTitle(new Date(2027, 0, 3, 9, 5).getTime())).toBe('Reunión del 3 ene, 09:05');
    expect(defaultTitle(new Date(2027, 8, 30, 23, 59).getTime())).toBe('Reunión del 30 sept, 23:59');
  });
  it('deja solo palabras, cada una como prefijo, sin que las comillas rompan la consulta', () => {
    expect(ftsQuery('  ')).toBeNull();
    expect(ftsQuery('el "presu" OR x')).toBe('"el"* "presu"* "OR"* "x"*');
  });
});
