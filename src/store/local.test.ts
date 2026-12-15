import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { carryDraft, NotesDraft, PrefsFile } from './local';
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
    fs.writeFileSync(file, JSON.stringify({ anotador: true, ajustes: 'perfil' }));
    expect(new PrefsFile(file).get()).toEqual({ annotator: true, module: 'central' });
  });
});
