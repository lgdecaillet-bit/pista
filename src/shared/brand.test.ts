import { describe, expect, it } from 'vitest';
import {
  cleanBrand,
  cleanColor,
  contrast,
  EMPTY_BRAND,
  hasBrand,
  legible,
  LOGO_MAX_BYTES,
  logoDataUrl,
  logoKind,
  logoProblem,
  MARK_CONTRAST,
  sheetLook,
  TEXT_CONTRAST,
} from './brand';

const text = (s: string) => new Uint8Array(Buffer.from(s, 'utf8'));
/** The smallest PNG there is: its signature and an IHDR chunk of 1 × 1. */
const PNG = new Uint8Array(
  Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c63f80f0000010101005cc2a8b00000000049454e44ae426082', 'hex'),
);
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" fill="#1f4e79"/></svg>';

describe('la marca: lo que se guarda', () => {
  it('los colores quedan como «#rrggbb», o vacíos si no se entienden', () => {
    expect(cleanColor('#1F4E79')).toBe('#1f4e79');
    expect(cleanColor('d98e04')).toBe('#d98e04');
    expect(cleanColor('#abc')).toBe('#aabbcc');
    expect(cleanColor('red')).toBe('');
    expect(cleanColor('#12345g')).toBe('');
    expect(cleanColor('url(javascript:alert(1))')).toBe('');
    expect(cleanColor(42)).toBe('');
  });

  it('una marca rota o a medias se limpia: fuente conocida, logo con id válido', () => {
    expect(cleanBrand(null)).toEqual(EMPTY_BRAND);
    expect(cleanBrand({ main: '#1f4e79', font: 'comic', logo: { id: '../../x', kind: 'png' } })).toEqual({ ...EMPTY_BRAND, main: '#1f4e79' });
    expect(cleanBrand({ font: 'serif', logo: { id: 'logo-abc', kind: 'svg', name: 'mi-logo.svg', bytes: 900 } })).toEqual({
      ...EMPTY_BRAND,
      font: 'serif',
      logo: { id: 'logo-abc', kind: 'svg', name: 'mi-logo.svg', bytes: 900 },
    });
    expect(cleanBrand({ logo: { id: 'logo-abc', kind: 'gif' } }).logo).toBeNull();
  });

  it('hay marca con un logo, un color o una fuente que no sea la neutra', () => {
    expect(hasBrand(EMPTY_BRAND)).toBe(false);
    expect(hasBrand(null)).toBe(false);
    expect(hasBrand({ ...EMPTY_BRAND, accent: '#d98e04' })).toBe(true);
    expect(hasBrand({ ...EMPTY_BRAND, font: 'mono' })).toBe(true);
    expect(hasBrand({ ...EMPTY_BRAND, logo: { id: 'l', kind: 'png', name: 'l.png', bytes: 1 } })).toBe(true);
  });
});

describe('el logo se revisa por lo que trae, no por su nombre', () => {
  it('reconoce un PNG y un SVG, con o sin declaración, comentarios o BOM', () => {
    expect(logoKind(PNG)).toBe('png');
    expect(logoKind(text(SVG))).toBe('svg');
    expect(logoKind(text(`﻿<?xml version="1.0" encoding="UTF-8"?>\n<!-- hecho a mano -->\n<!DOCTYPE svg>\n${SVG}\n`))).toBe('svg');
    expect(logoKind(text('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBe('svg');
  });

  it('rechaza lo demás: un JPG, un HTML, texto suelto, un PNG cortado o un SVG a medias', () => {
    expect(logoKind(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46]))).toBeNull();
    expect(logoKind(text('<html><body><svg></svg></body></html>'))).toBeNull();
    expect(logoKind(text('esto no es un logo'))).toBeNull();
    expect(logoKind(PNG.subarray(0, 10))).toBeNull();
    expect(logoKind(text('<svg viewBox="0 0 1 1"><rect'))).toBeNull();
    expect(logoKind(new Uint8Array([0x3c, 0x73, 0x76, 0x67, 0xff, 0xfe]))).toBeNull();
  });

  it('dice por qué no sirve: vacío, más de 2 MB o ni PNG ni SVG', () => {
    expect(logoProblem(new Uint8Array())).toBe('El archivo está vacío.');
    expect(logoProblem(new Uint8Array(LOGO_MAX_BYTES + 1))).toBe('El logo pesa más de 2 MB. Usa uno más liviano.');
    expect(logoProblem(text('GIF89a'))).toBe('El logo tiene que ser una imagen PNG o SVG.');
    expect(logoProblem(PNG)).toBeNull();
  });

  it('se muestra como data: URL con su tipo, para dibujarlo siempre con <img>', () => {
    expect(logoDataUrl('png', PNG)).toMatch(/^data:image\/png;base64,iVBORw0KGgo/);
    const svg = logoDataUrl('svg', text(SVG));
    expect(svg.startsWith('data:image/svg+xml;base64,')).toBe(true);
    expect(Buffer.from(svg.split(',')[1], 'base64').toString()).toBe(SVG);
  });
});

describe('los colores siempre se leen sobre la hoja blanca', () => {
  it('un color oscuro queda igual; uno claro se oscurece hasta leerse', () => {
    expect(legible('#1f4e79', TEXT_CONTRAST)).toBe('#1f4e79');
    for (const c of ['#ffffff', '#ffeb3b', '#9ad0ff', '#d98e04', '#ff5b00']) {
      expect(contrast(legible(c, TEXT_CONTRAST), '#ffffff')).toBeGreaterThanOrEqual(TEXT_CONTRAST);
      expect(contrast(legible(c, MARK_CONTRAST), '#ffffff')).toBeGreaterThanOrEqual(MARK_CONTRAST);
    }
  });

  it('la hoja usa la versión legible y avisa que la cambió; la raya de arriba va con el color elegido', () => {
    const look = sheetLook({ ...EMPTY_BRAND, main: '#ffeb3b', accent: '#1f4e79', font: 'serif' });
    expect(look.branded).toBe(true);
    expect(look.rule).toBe('#ffeb3b');
    expect(contrast(look.title!, '#ffffff')).toBeGreaterThanOrEqual(TEXT_CONTRAST);
    expect(look.mark).toBe('#1f4e79');
    expect(look.darkened).toEqual({ main: true, accent: false });
    expect(look.font).toContain('Georgia');
  });

  it('sin marca: fuente neutra del sistema, sin colores ni raya', () => {
    expect(sheetLook(EMPTY_BRAND)).toEqual({
      branded: false,
      font: expect.stringContaining('Segoe UI'),
      title: null,
      rule: null,
      mark: null,
      darkened: { main: false, accent: false },
    });
  });
});
