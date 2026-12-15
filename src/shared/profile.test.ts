import { describe, expect, it } from 'vitest';
import { EMPTY_PROFILE, PROFILE_MAX_CHARS, cleanProfile, docKind, profileBlock, profileChars, profileEmpty, toneLine, usedProfile, type Profile } from './profile';

// A made-up profile: nothing of a real company (Pista is for everyone).
const WORK: Profile = {
  ...EMPTY_PROFILE,
  name: 'Ana Rojas',
  role: 'Consultora de operaciones',
  company: 'Rumbo Logística',
  offer: 'Diagnóstico de bodega en 3 semanas, 2.400 USD. Implementación aparte.',
  clients: 'Distribuidoras medianas',
  meetings: 'Esto no va con «Trabajo»',
  tone: 'cercano',
  know: 'No prometer fechas sin revisar la agenda.',
  docs: [
    { id: 'a1', name: 'tarifas-2026.pdf', kind: 'pdf', bytes: 120_000, addedAt: 1, summary: 'Visita a bodega: 350 USD por jornada.', direct: false },
    { id: 'a2', name: 'sin-resumir.docx', kind: 'docx', bytes: 9_000, addedAt: 2, summary: '', direct: false },
  ],
};

describe('perfil', () => {
  it('vacío no manda nada', () => {
    expect(profileBlock(EMPTY_PROFILE)).toBe('');
    expect(profileBlock(null)).toBe('');
    expect(profileEmpty({ ...EMPTY_PROFILE, name: '   ', tone: 'formal' })).toBe(true);
  });

  it('con «Trabajo» manda sus campos y los resúmenes, y nada de un archivo sin resumir', () => {
    const b = profileBlock(WORK);
    expect(b).toContain('Nombre: Ana Rojas');
    expect(b).toContain('Empresa: Rumbo Logística');
    expect(b).toContain('2.400 USD');
    expect(b).toContain('Resumen del documento «tarifas-2026.pdf»:\nVisita a bodega: 350 USD por jornada.');
    expect(b).not.toContain('sin-resumir.docx');
    expect(b).not.toContain('Esto no va');
  });

  it('con «Personal» deja fuera la empresa, lo que ofrece y los clientes', () => {
    const b = profileBlock({ ...WORK, use: 'personal', meetings: 'Trámites y citas médicas' });
    expect(b).toContain('no en nombre de una empresa');
    expect(b).toContain('Para qué reuniones usa Pista: Trámites y citas médicas');
    expect(b).not.toContain('Rumbo');
    expect(b).not.toContain('2.400');
    expect(b).not.toContain('Distribuidoras');
  });

  it('cuenta los caracteres que viajan, y corta lo que pase del tope', () => {
    const n = profileChars(WORK);
    expect(n).toBe(['Ana Rojas', 'Consultora de operaciones', 'Rumbo Logística', WORK.offer, WORK.clients, WORK.know, WORK.docs[0].summary].join('').length);
    const big = { ...EMPTY_PROFILE, know: 'x'.repeat(5000), docs: [{ ...WORK.docs[0], summary: 'y'.repeat(9000) }] };
    expect(profileBlock(big)).toContain('se cortó aquí');
    expect(profileBlock(big).length).toBeLessThan(PROFILE_MAX_CHARS + 200);
  });

  it('el tono es una línea, y sin elegir no hay línea', () => {
    expect(toneLine(WORK)).toContain('cercano');
    expect(toneLine(EMPTY_PROFILE)).toBe('');
  });

  it('lee lo que venga y deja vacío lo que no sirve', () => {
    const p = cleanProfile({ use: 'otro', name: 7, tone: 'gritón', docs: [{ id: '../x', kind: 'pdf' }, { id: 'ok-1', kind: 'exe' }, { id: 'ok-2', kind: 'md', name: 'a.md', summary: 'hola', direct: true }] });
    expect(p.use).toBe('trabajo');
    expect(p.name).toBe('');
    expect(p.tone).toBe('');
    expect(p.docs.map((d) => d.id)).toEqual(['ok-2']);
    expect(cleanProfile(null)).toEqual(EMPTY_PROFILE);
  });

  it('conoce los archivos que lee', () => {
    expect(docKind('Tarifas 2026.PDF')).toBe('pdf');
    expect(docKind('propuesta.docx')).toBe('docx');
    expect(docKind('notas.md')).toBe('md');
    expect(docKind('viejo.doc')).toBeNull();
    expect(docKind('sin-extension')).toBeNull();
  });
});

describe('usedProfile («Usó tu perfil: …»)', () => {
  it('nombra lo del perfil que aparece en la sugerencia y no se dijo en la reunión', () => {
    const conv = 'Ellos: ¿Cuánto cuesta el diagnóstico y cuánto tarda?';
    expect(usedProfile('El diagnóstico cuesta 2.400 USD y toma 3 semanas.', WORK, conv)).toEqual(['Qué ofreces']);
    expect(usedProfile('La visita a bodega son 350 USD por jornada.', WORK, conv)).toEqual(['tarifas-2026.pdf']);
  });

  it('sin perfil, o si la sugerencia solo repite la reunión, no nombra nada', () => {
    expect(usedProfile('Cuesta 2.400 USD.', null, '')).toEqual([]);
    expect(usedProfile('¿Qué es lo más urgente para ustedes?', WORK, '')).toEqual([]);
    expect(usedProfile('Entonces son 350 al día.', WORK, 'Ellos: nos dijeron 350 al día')).toEqual([]);
  });
});
