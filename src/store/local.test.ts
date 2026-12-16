import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { briefContext } from '../brain/brief';
import { profileBlock } from '../shared/profile';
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

describe('marca de los briefs (Fase 10b)', () => {
  const bytes = (s: string) => new Uint8Array(Buffer.from(s, 'utf8'));
  const PNG = new Uint8Array(Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex'));
  const SVG = bytes('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><circle cx="2" cy="2" r="2"/></svg>');

  it('se guarda en perfil.json, aparte del perfil, y el logo se copia con un nombre generado', () => {
    const dir = tmp();
    const file = path.join(dir, 'perfil.json');
    const folder = path.join(dir, 'perfil');
    const p = new ProfileFile(file, folder);
    p.setFields({ name: 'Ana Rojas', company: 'Rumbo Logística' });
    p.setBrand({ main: '#1F4E79', accent: 'd98e04', font: 'serif' });
    const r = p.setLogo('C:\\Mis cosas\\logo rumbo.png', PNG, T0);
    if (!r.ok) throw new Error(r.message);
    expect(r.logo).toMatchObject({ kind: 'png', name: 'logo rumbo.png', bytes: PNG.byteLength });
    expect(r.logo.id).toMatch(/^logo-[a-z0-9]+-[0-9a-f]{6}$/);
    expect(fs.readdirSync(folder)).toEqual([`${r.logo.id}.png`]);
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    expect(saved.marca).toEqual({ logo: r.logo, main: '#1f4e79', accent: '#d98e04', font: 'serif' });
    expect(saved.name).toBe('Ana Rojas');
    const again = new ProfileFile(file, folder);
    expect(again.getBrand()).toEqual(saved.marca);
    expect(Buffer.from(again.logoData()!.data).equals(Buffer.from(PNG))).toBe(true);
    // Editing «Tú» or the documents keeps the brand, and the brand keeps «Tú».
    again.setFields({ role: 'Gerente' });
    again.setBrand({ font: 'mono' });
    expect(new ProfileFile(file, folder).getBrand()).toMatchObject({ font: 'mono', main: '#1f4e79', logo: { id: r.logo.id } });
    expect(new ProfileFile(file, folder).get()).toMatchObject({ name: 'Ana Rojas', role: 'Gerente' });
  });

  it('el logo se revisa por su contenido: un texto llamado .png no entra, un SVG sí', () => {
    const p = new ProfileFile(null, null);
    expect(p.setLogo('logo.png', bytes('no soy una imagen'), T0)).toEqual({ ok: false, message: 'El logo tiene que ser una imagen PNG o SVG.' });
    expect(p.setLogo('logo.svg', new Uint8Array(2 * 1024 * 1024 + 1), T0)).toEqual({ ok: false, message: 'El logo pesa más de 2 MB. Usa uno más liviano.' });
    const r = p.setLogo('logo.jpg', SVG, T0);
    expect(r.ok && r.logo.kind).toBe('svg');
    expect(p.logoData()?.kind).toBe('svg');
  });

  it('cambiar el logo borra la copia del anterior; «Quitar logo» deja los colores', () => {
    const dir = tmp();
    const folder = path.join(dir, 'perfil');
    const p = new ProfileFile(path.join(dir, 'perfil.json'), folder);
    p.setBrand({ main: '#1f4e79' });
    const a = p.setLogo('a.png', PNG, T0);
    const b = p.setLogo('b.svg', SVG, T0 + 1);
    if (!a.ok || !b.ok) throw new Error('no');
    expect(fs.readdirSync(folder)).toEqual([`${b.logo.id}.svg`]);
    expect(p.removeLogo()).toBe(true);
    expect(p.removeLogo()).toBe(false);
    expect(fs.readdirSync(folder)).toEqual([]);
    expect(p.getBrand()).toMatchObject({ logo: null, main: '#1f4e79' });
    expect(p.logoData()).toBeNull();
  });

  it('«Borrar mi perfil» borra también la marca y el logo', () => {
    const dir = tmp();
    const file = path.join(dir, 'perfil.json');
    const folder = path.join(dir, 'perfil');
    const p = new ProfileFile(file, folder);
    p.setBrand({ main: '#1f4e79', font: 'serif' });
    p.setLogo('logo.png', PNG, T0);
    p.clear();
    expect(fs.existsSync(folder)).toBe(false);
    expect(fs.existsSync(file)).toBe(false);
    expect(p.getBrand()).toEqual({ logo: null, main: '', accent: '', font: 'sistema' });
    expect(new ProfileFile(file, folder).getBrand().main).toBe('');
  });

  it('la marca nunca llega a lo que va a Claude: ni el perfil ni el pedido del brief la llevan', () => {
    const p = new ProfileFile(null, null, { name: 'Ana Rojas', offer: 'Diagnóstico.', marca: { main: '#1f4e79', accent: '#d98e04', font: 'serif' } });
    p.setLogo('logo-secreto.png', PNG, T0);
    const profile = p.get();
    expect(Object.keys(profile)).not.toContain('marca');
    expect(Object.keys(profile)).not.toContain('brand');
    const sent = [
      profileBlock(profile),
      briefContext({ title: 'R', startedAt: T0, endedAt: T0 + 1, guests: [], lines: [], mine: '', ai: '', goal: '', profile }),
    ].join('\n');
    expect(sent).toContain('Ana Rojas');
    for (const leak of ['#1f4e79', '#d98e04', 'serif', 'logo-secreto', 'Georgia']) expect(sent).not.toContain(leak);
  });

  it('el modo de prueba toma la marca del perfil que se le pasa, en memoria', () => {
    const p = new ProfileFile(null, null, { name: 'De relleno', marca: { accent: '#d98e04', font: 'redonda' } });
    expect(p.getBrand()).toEqual({ logo: null, main: '', accent: '#d98e04', font: 'redonda' });
  });
});
