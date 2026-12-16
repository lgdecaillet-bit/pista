import { describe, expect, it } from 'vitest';
import { EMPTY_BRAND, legible, MARK_CONTRAST, type Brand } from './brand';
import { emptyBrief, NOTHING_SAID, type Brief } from './brief';
import { EMPTY_PROFILE, type Profile } from './profile';
import { sheetHtml, sheetMeta, sheetModel } from './sheet';

const T0 = new Date(2026, 11, 14, 15, 0).getTime();
const MEETING = { title: 'Propuesta a Distribuidora del Sur', startedAt: T0, endedAt: T0 + 34 * 60_000, guests: ['Jorge Paredes', 'Marta Ríos'], goal: '' };
const BRIEF: Brief = {
  ...emptyBrief(),
  summary: 'Presentaste el diagnóstico. Les interesa partir en enero.',
  commitments: ['Tú: mandar la propuesta (___)'],
};
const PROFILE: Profile = { ...EMPTY_PROFILE, name: 'Laura Pérez', role: 'Consultora de operaciones', company: 'Rumbo Operaciones' };
const BRAND: Brand = { ...EMPTY_BRAND, main: '#1f4e79', accent: '#d98e04', font: 'serif' };

describe('la hoja del brief', () => {
  it('sin marca va limpia: sin encabezado ni pie, con las cinco secciones y lo que no salió', () => {
    const m = sheetModel(MEETING, BRIEF, EMPTY_BRAND, PROFILE);
    expect(m.head).toBeNull();
    expect(m.foot).toBeNull();
    expect(m.look.branded).toBe(false);
    expect(m.meta).toBe('lunes 14 dic · 15:00–15:34 · 34 min · Jorge Paredes, Marta Ríos');
    expect(m.sections.map((s) => [s.name, s.items.length])).toEqual([
      ['Resumen', 1],
      ['Puntos clave', 0],
      ['Decisiones', 0],
      ['Compromisos', 1],
      ['Preguntas abiertas', 0],
    ]);
  });

  it('con marca lleva la empresa, el nombre y el rol de «Tú», y la empresa al pie', () => {
    const m = sheetModel({ ...MEETING, goal: 'Salir con fecha para la visita' }, BRIEF, BRAND, PROFILE);
    expect(m.head).toEqual({ title: 'Rumbo Operaciones', line: 'Laura Pérez · Consultora de operaciones' });
    expect(m.foot).toBe('Rumbo Operaciones');
    expect(m.goal).toBe('Salir con fecha para la visita');
  });

  it('sin empresa va el nombre arriba y el rol debajo; con «Personal», solo el nombre', () => {
    expect(sheetModel(MEETING, BRIEF, BRAND, { ...PROFILE, company: '' }).head).toEqual({ title: 'Laura Pérez', line: 'Consultora de operaciones' });
    const personal = sheetModel(MEETING, BRIEF, BRAND, { ...PROFILE, use: 'personal' });
    expect(personal.head).toEqual({ title: 'Laura Pérez', line: '' });
    expect(personal.foot).toBe('Laura Pérez');
    expect(sheetModel(MEETING, BRIEF, BRAND, null).head).toEqual({ title: '', line: '' });
  });

  it('una reunión en curso no tiene hora de fin en la línea de la fecha', () => {
    expect(sheetMeta({ startedAt: T0, endedAt: null, guests: [] })).toBe('lunes 14 dic');
  });
});

describe('la hoja como documento, para el PDF', () => {
  const LOGO = 'data:image/png;base64,iVBORw0KGgo=';

  it('lleva su política propia, la fuente y los colores de la marca, el logo como <img> y el pie', () => {
    const html = sheetHtml(sheetModel(MEETING, BRIEF, BRAND, PROFILE), LOGO);
    expect(html).toContain(`content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"`);
    expect(html).toContain('@page { size: A4;');
    expect(html).toContain(`<img class="logo" src="${LOGO}" alt="">`);
    expect(html).toContain('--title:#1f4e79');
    // #d98e04 does not reach 3:1 on white: the points go a little darker.
    expect(html).toContain(`--mark:${legible('#d98e04', MARK_CONTRAST)}`);
    expect(html).toContain('--rule:#1f4e79');
    expect(html).toContain('Georgia');
    expect(html).toContain('<b>Rumbo Operaciones</b><span>Laura Pérez · Consultora de operaciones</span>');
    expect(html).toContain('<footer class="p-foot"><span>Rumbo Operaciones</span><span>Brief de reunión</span></footer>');
    expect(html).toContain(`<p class="none">${NOTHING_SAID}</p>`);
    expect(html).toContain('<li>Tú: mandar la propuesta (<span class="blank"></span>)</li>');
    expect(html).not.toContain('<script');
  });

  it('sin marca no lleva logo, encabezado ni pie, y usa la fuente neutra', () => {
    const html = sheetHtml(sheetModel(MEETING, BRIEF, EMPTY_BRAND, PROFILE), LOGO);
    expect(html).not.toContain('<img');
    expect(html).not.toContain('p-head"');
    expect(html).not.toContain('<footer');
    expect(html).not.toContain('Rumbo');
    expect(html).toContain('Segoe UI');
  });

  it('escapa todo lo escrito y no acepta como logo nada que no sea una imagen en data:', () => {
    const evil = { ...MEETING, title: '<script>alert(1)</script>', guests: ['"><img src=x onerror=alert(1)>'] };
    const html = sheetHtml(
      sheetModel(evil, { ...BRIEF, summary: '</p><script>x()</script>' }, BRAND, { ...PROFILE, company: '<b onclick=x>' }),
      'javascript:alert(1)',
    );
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<b onclick');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(sheetHtml(sheetModel(MEETING, BRIEF, BRAND, PROFILE), 'data:text/html;base64,PHNjcmlwdD4=')).not.toContain('<img');
  });
});
