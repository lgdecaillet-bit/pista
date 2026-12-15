import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { carryDraft, NotesDraft, PrefsFile, ProfileFile } from './local';
import { Store } from './store';

const dirs: string[] = [];
const tmp = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pista-local-'));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

const T0 = new Date(2026, 11, 15, 10, 0).getTime();

describe('borrador de «Mis notas»', () => {
  it('se guarda en su archivo y se lee al volver a abrir Pista', () => {
    const file = path.join(tmp(), 'borrador-notas.json');
    new NotesDraft(file).set('— ¿Quién más decide?\n— Pedir la planilla');
    expect(new NotesDraft(file).get()).toBe('— ¿Quién más decide?\n— Pedir la planilla');
  });

  it('vacío borra el archivo; roto o ausente es un borrador vacío', () => {
    const dir = tmp();
    const file = path.join(dir, 'borrador-notas.json');
    const d = new NotesDraft(file);
    d.set('algo');
    d.set('  ');
    expect(fs.existsSync(file)).toBe(false);
    fs.writeFileSync(file, '{ roto');
    expect(new NotesDraft(file).get()).toBe('');
    expect(new NotesDraft(path.join(dir, 'no-existe.json')).get()).toBe('');
  });

  it('al empezar la reunión pasa a ella como «Mis notas» y el borrador queda vacío', () => {
    const file = path.join(tmp(), 'borrador-notas.json');
    const store = new Store(':memory:');
    const draft = new NotesDraft(file);
    draft.set('Ojo: el chofer ve el quiebre');
    const m = store.startMeeting({ startedAt: T0 });
    expect(carryDraft(draft, store, m.id, T0)).toBe('Ojo: el chofer ve el quiebre');
    expect(store.note(m.id, 'mias')).toBe('Ojo: el chofer ve el quiebre');
    expect(draft.get()).toBe('');
    expect(fs.existsSync(file)).toBe(false);
    expect(store.counts(m.id).notes).toBe(1);
    // The next meeting starts with nothing.
    const next = store.startMeeting({ startedAt: T0 + 3_600_000 });
    expect(carryDraft(draft, store, next.id, T0)).toBe('');
    expect(store.note(next.id, 'mias')).toBeNull();
    store.close();
  });

  it('si la base falla, el borrador se queda: no se pierde', () => {
    const file = path.join(tmp(), 'borrador-notas.json');
    const store = new Store(':memory:');
    const draft = new NotesDraft(file);
    draft.set('No perder esto');
    expect(() => carryDraft(draft, store, 999, T0)).toThrow(); // no meeting 999: the foreign key refuses it
    expect(new NotesDraft(file).get()).toBe('No perder esto');
    store.close();
  });

  it('sin archivo (modo de prueba) vive solo en memoria', () => {
    const d = new NotesDraft(null);
    d.set('en memoria');
    expect(d.get()).toBe('en memoria');
  });
});

describe('preferencias', () => {
  it('el anotador viene apagado la primera vez (entrada 96) y se recuerda lo que se eligió', () => {
    const file = path.join(tmp(), 'preferencias.json');
    expect(new PrefsFile(file).get()).toEqual({ annotator: false, module: 'central' });
    new PrefsFile(file).set({ annotator: true });
    expect(new PrefsFile(file).get()).toEqual({ annotator: true, module: 'central' });
    fs.writeFileSync(file, '[1, 2]');
    expect(new PrefsFile(file).get()).toEqual({ annotator: false, module: 'central' });
  });

  it('los ajustes abren en el último módulo usado; uno desconocido vuelve a la Central (Fase 8)', () => {
    const file = path.join(tmp(), 'preferencias.json');
    new PrefsFile(file).set({ module: 'conexiones' });
    expect(new PrefsFile(file).get()).toEqual({ annotator: false, module: 'conexiones' });
    // Changing one preference keeps the other.
    new PrefsFile(file).set({ annotator: true });
    expect(new PrefsFile(file).get()).toEqual({ annotator: true, module: 'conexiones' });
    new PrefsFile(file).set({ module: 'perfil' });
    expect(new PrefsFile(file).get().module).toBe('perfil');
    fs.writeFileSync(file, JSON.stringify({ anotador: true, ajustes: 'modos' }));
    expect(new PrefsFile(file).get()).toEqual({ annotator: true, module: 'central' });
  });
});

describe('perfil (Fase 10a)', () => {
  const bytes = (s: string) => new Uint8Array(Buffer.from(s, 'utf8'));

  it('se guarda en perfil.json y se lee al volver a abrir Pista; los documentos quedan con su copia', () => {
    const dir = tmp();
    const file = path.join(dir, 'perfil.json');
    const docs = path.join(dir, 'perfil');
    const p = new ProfileFile(file, docs);
    p.setFields({ name: 'Ana Rojas', offer: 'Diagnóstico en 3 semanas.', tone: 'formal' });
    const r = p.addDoc('C:\\carpeta\\tarifas.pdf', bytes('%PDF-1.7'), null, T0);
    if (!r.ok) throw new Error(r.message);
    expect(r.doc).toMatchObject({ name: 'tarifas.pdf', kind: 'pdf', bytes: 8, summary: '', direct: false });
    expect(fs.readdirSync(docs)).toEqual([`${r.doc.id}.pdf`]);
    expect(p.setSummary(r.doc.id, '- Visita: 350 USD.')).toBe(true);
    const again = new ProfileFile(file, docs);
    expect(again.get()).toMatchObject({ name: 'Ana Rojas', tone: 'formal', docs: [{ id: r.doc.id, summary: '- Visita: 350 USD.' }] });
    expect(Buffer.from(again.docData(r.doc.id)!).toString()).toBe('%PDF-1.7');
    // Editing «Tú» keeps the documents.
    again.setFields({ name: 'Ana' });
    expect(new ProfileFile(file, docs).get().docs).toHaveLength(1);
  });

  it('un texto corto queda como su propio resumen; lo que no lee, lo dice', () => {
    const p = new ProfileFile(null, null);
    const r = p.addDoc('reglas.md', bytes('- Nunca dar descuentos.'), '- Nunca dar descuentos.', T0);
    expect(r.ok && r.doc).toMatchObject({ kind: 'md', summary: '- Nunca dar descuentos.', direct: true });
    expect(p.addDoc('viejo.doc', bytes('x'), null, T0)).toEqual({ ok: false, message: 'Pista lee archivos .pdf, .docx, .txt o .md.' });
    expect(p.addDoc('vacio.txt', new Uint8Array(), null, T0).ok).toBe(false);
    expect(p.addDoc('enorme.pdf', new Uint8Array(10 * 1024 * 1024 + 1), null, T0)).toEqual({ ok: false, message: 'El archivo pesa más de 10 MB.' });
    // In memory (the test mode) the copy is there too.
    expect(r.ok && Buffer.from(p.docData(r.doc.id)!).toString()).toBe('- Nunca dar descuentos.');
  });

  it('«Quitar» borra la copia y el resumen; «Borrar mi perfil», todo', () => {
    const dir = tmp();
    const file = path.join(dir, 'perfil.json');
    const docs = path.join(dir, 'perfil');
    const p = new ProfileFile(file, docs);
    p.setFields({ name: 'Ana' });
    const a = p.addDoc('a.txt', bytes('uno'), 'uno', T0);
    const b = p.addDoc('b.pdf', bytes('%PDF'), null, T0 + 1);
    if (!a.ok || !b.ok) throw new Error('no');
    expect(p.removeDoc(a.doc.id)).toBe(true);
    expect(p.removeDoc(a.doc.id)).toBe(false);
    expect(fs.readdirSync(docs)).toEqual([`${b.doc.id}.pdf`]);
    expect(p.get().docs.map((d) => d.id)).toEqual([b.doc.id]);
    p.clear();
    expect(fs.existsSync(file)).toBe(false);
    expect(fs.existsSync(docs)).toBe(false);
    expect(new ProfileFile(file, docs).get().name).toBe('');
  });

  it('el modo de prueba parte del perfil que se le pasa, sin tocar archivos', () => {
    const p = new ProfileFile(null, null, { name: 'De relleno', use: 'personal' });
    expect(p.get()).toMatchObject({ name: 'De relleno', use: 'personal' });
  });
});