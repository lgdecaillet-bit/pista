// The brand of the briefs (Phase 10b, entries 117 and 119 of the bitácora): a logo of the user's own (PNG or SVG), two
// colors and one font from a short list of system fonts. It shows on the sheet of the brief in the Central and in
// «Exportar PDF»; «Copiar brief» and the .md stay without it. It lives in perfil.json, apart from the profile: the brand
// never goes to Claude (it is not part of `Profile`, so profileBlock cannot carry it).
//
// No Electron and no DOM here: main keeps it (store/local.ts) and both main (the PDF) and the overlay draw with it.

export type BrandFont = 'sistema' | 'serif' | 'redonda' | 'mono';
export type LogoKind = 'png' | 'svg';

/** The four fonts (entry 119): all of the system, none is downloaded. The first one is the sheet without a brand. */
export const BRAND_FONTS: Record<BrandFont, { label: string; css: string }> = {
  sistema: { label: 'Neutra del sistema', css: "'Segoe UI', system-ui, -apple-system, 'Helvetica Neue', Arial, sans-serif" },
  serif: { label: 'Serif clásica', css: "Georgia, 'Times New Roman', serif" },
  redonda: { label: 'Redonda', css: "'Trebuchet MS', 'Segoe UI', sans-serif" },
  mono: { label: 'Monoespaciada', css: "Consolas, ui-monospace, 'Courier New', monospace" },
};
const FONT_IDS = Object.keys(BRAND_FONTS) as BrandFont[];

/** The logo Pista keeps a copy of, in the folder «perfil», with a generated name. */
export interface BrandLogo {
  id: string;
  kind: LogoKind;
  /** The name the file had, to show it. */
  name: string;
  bytes: number;
}

export interface Brand {
  logo: BrandLogo | null;
  /** Titles and the line on top: «#rrggbb», or '' if none was chosen. */
  main: string;
  /** Details (the points of the lists): «#rrggbb», or ''. */
  accent: string;
  font: BrandFont;
}

export const EMPTY_BRAND: Brand = { logo: null, main: '', accent: '', font: 'sistema' };

/** Entry 119 asks for a reasonable limit: a logo is small. */
export const LOGO_MAX_BYTES = 2 * 1024 * 1024;

/** «#1F4E79» or «1f4e79» → «#1f4e79»; anything else → ''. A three-digit color is spelled out. */
export function cleanColor(v: unknown): string {
  if (typeof v !== 'string') return '';
  const s = v.trim().replace(/^#/, '').toLowerCase();
  if (/^[0-9a-f]{6}$/.test(s)) return `#${s}`;
  if (/^[0-9a-f]{3}$/.test(s)) return `#${[...s].map((c) => c + c).join('')}`;
  return '';
}

/** A brand read from perfil.json or sent by the renderer: anything missing or wrong becomes empty. */
export function cleanBrand(v: unknown): Brand {
  const o = v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  const l = o.logo && typeof o.logo === 'object' ? (o.logo as Record<string, unknown>) : null;
  const logo: BrandLogo | null =
    l && typeof l.id === 'string' && /^[a-z0-9-]{1,40}$/i.test(l.id) && (l.kind === 'png' || l.kind === 'svg')
      ? {
          id: l.id,
          kind: l.kind,
          name: typeof l.name === 'string' && l.name.trim() ? l.name.slice(0, 200) : `logo.${l.kind}`,
          bytes: typeof l.bytes === 'number' && l.bytes >= 0 ? l.bytes : 0,
        }
      : null;
  return {
    logo,
    main: cleanColor(o.main),
    accent: cleanColor(o.accent),
    font: FONT_IDS.includes(o.font as BrandFont) ? (o.font as BrandFont) : 'sistema',
  };
}

/** The user chose something: the sheet carries the brand (the header with the logo, name and role, and the foot). */
export const hasBrand = (b: Brand | null | undefined): boolean => !!b && (!!b.logo || !!b.main || !!b.accent || b.font !== 'sistema');

// ---- The logo, checked by what it holds, not by its name. ----

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/**
 * What the file is, by its bytes: a PNG (its signature and its first chunk, IHDR) or an SVG (UTF-8 text whose first
 * element is <svg>, after an optional XML declaration, comments or a doctype). null for anything else.
 */
export function logoKind(data: Uint8Array): LogoKind | null {
  if (data.byteLength >= 24 && PNG_MAGIC.every((b, i) => data[i] === b) && String.fromCharCode(...data.subarray(12, 16)) === 'IHDR') return 'png';
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    return null;
  }
  text = text.replace(/^﻿/, '');
  const start = /^\s*(?:<\?xml[^>]*\?>\s*)?(?:(?:<!--[\s\S]*?-->|<!DOCTYPE[^>]*>)\s*)*<svg[\s>/]/i;
  return start.test(text) && /<\/svg\s*>\s*$|\/>\s*$/i.test(text.trim()) ? 'svg' : null;
}

/** Why a logo is refused, in words for the user; null if it is fine. */
export function logoProblem(data: Uint8Array): string | null {
  if (!data.byteLength) return 'El archivo está vacío.';
  if (data.byteLength > LOGO_MAX_BYTES) return 'El logo pesa más de 2 MB. Usa uno más liviano.';
  if (!logoKind(data)) return 'El logo tiene que ser una imagen PNG o SVG.';
  return null;
}

/** The logo as a data: URL. It is only ever drawn with <img>, so a script inside an SVG never runs. */
export function logoDataUrl(kind: LogoKind, data: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < data.length; i += 0x8000) bin += String.fromCharCode(...data.subarray(i, i + 0x8000));
  return `data:${kind === 'png' ? 'image/png' : 'image/svg+xml'};base64,${btoa(bin)}`;
}

// ---- The colors, always legible on the white sheet. ----

const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
const toHex = (c: number[]) => `#${c.map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, '0')).join('')}`;

function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The WCAG contrast between two colors, from 1 to 21. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** The same color, darkened step by step until it reaches `min` against white. A dark color stays as it is. */
export function legible(hex: string, min: number): string {
  let c = rgb(hex);
  for (let i = 0; i < 40 && contrast(toHex(c), '#ffffff') < min; i++) c = c.map((x) => x * 0.94) as [number, number, number];
  return toHex(c);
}

/** Text needs 4.5:1 (WCAG AA); the points of a list, which are not text, 3:1. */
export const TEXT_CONTRAST = 4.5;
export const MARK_CONTRAST = 3;

/** How the sheet looks with a brand: what the overlay puts in CSS variables and the PDF in its styles. */
export interface SheetLook {
  branded: boolean;
  font: string;
  /** Titles: the main color, darkened if it does not read on white; null keeps the ink of the sheet. */
  title: string | null;
  /** The line on top of the sheet: the main color as chosen (it is not text); null, no line. */
  rule: string | null;
  /** The points of the lists: the accent, darkened if needed; null keeps the default. */
  mark: string | null;
  /** The chosen color did not read on white, so a darker one is used. */
  darkened: { main: boolean; accent: boolean };
}

export function sheetLook(b: Brand | null | undefined): SheetLook {
  const brand = b ?? EMPTY_BRAND;
  const title = brand.main ? legible(brand.main, TEXT_CONTRAST) : null;
  const mark = brand.accent ? legible(brand.accent, MARK_CONTRAST) : null;
  return {
    branded: hasBrand(brand),
    font: BRAND_FONTS[brand.font].css,
    title,
    rule: brand.main || null,
    mark,
    darkened: { main: !!title && title !== brand.main, accent: !!mark && mark !== brand.accent },
  };
}
