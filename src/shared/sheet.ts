// The sheet of the brief (Phase 10b): what the Central shows in the tab Brief and what «Exportar PDF» prints. One model
// for both, so the PDF is the sheet the user saw. With a brand (shared/brand.ts) it carries the logo, the name and role
// of the profile, the colors and the font; without one, a neutral system font and no header (entry 117).
//
// The header comes from the profile («Tú»), but only its name, role and company, and only here: nothing of this goes
// to Claude. No Electron and no DOM: the overlay draws the model with React, main writes it as HTML for printToPDF.
import { hasBrand, sheetLook, type Brand, type SheetLook } from './brand';
import { NOTHING_SAID, SHEET_SECTIONS, sheetSection, type Brief } from './brief';
import { dayLabel, span } from './format';
import type { Profile } from './profile';

export interface SheetModel {
  title: string;
  /** «martes 15 dic · 11:02–11:47 · 45 min · Carla Méndez, Jorge» */
  meta: string;
  goal: string;
  sections: { name: string; items: string[]; prose: boolean }[];
  look: SheetLook;
  /** On top, with the brand: who sends it (the company, or the name) and a smaller line (name and role, or the role).
   *  null without a brand. Both may be '' (a logo alone). */
  head: { title: string; line: string } | null;
  /** The foot of a branded sheet, on the left; null without a brand. */
  foot: string | null;
}

export const SHEET_FOOT_RIGHT = 'Brief de reunión';

export function sheetMeta(m: { startedAt: number; endedAt: number | null; guests: string[] }): string {
  return [dayLabel(m.startedAt), m.endedAt !== null ? span(m.startedAt, m.endedAt) : '', m.guests.join(', ')].filter(Boolean).join(' · ');
}

/** Who sends the sheet, from «Tú». With «Personal» there is no company or role (entry 115). */
function sender(p: Profile | null | undefined): { title: string; line: string; foot: string } {
  const work = p?.use !== 'personal';
  const name = p?.name.trim() ?? '';
  const company = work ? (p?.company.trim() ?? '') : '';
  const role = work ? (p?.role.trim() ?? '') : '';
  return {
    title: company || name,
    line: company ? [name, role].filter(Boolean).join(' · ') : role,
    foot: company || name,
  };
}

export function sheetModel(
  m: { title: string; startedAt: number; endedAt: number | null; guests: string[]; goal: string },
  brief: Brief,
  brand: Brand | null | undefined,
  profile: Profile | null | undefined,
): SheetModel {
  const branded = hasBrand(brand);
  const who = sender(profile);
  return {
    title: m.title,
    meta: sheetMeta(m),
    goal: m.goal.trim(),
    sections: SHEET_SECTIONS.map((s) => ({ name: s, items: sheetSection(brief, s), prose: s === 'Resumen' })),
    look: sheetLook(brand),
    head: branded ? { title: who.title, line: who.line } : null,
    foot: branded ? who.foot : null,
  };
}

// ---- The sheet as a document of its own, for printToPDF. ----

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** «___» (a fact Pista does not know) as the same mark the Central shows. */
const withBlanks = (s: string) =>
  s
    .split(/_{3,}/)
    .map(esc)
    .join('<span class="blank"></span>');

/**
 * The whole HTML document of the sheet, for an A4 PDF. Its own policy lets nothing in but its styles and the logo as a
 * data: URL, and the window that prints it runs no scripts: an SVG logo is only an <img>, never part of the page.
 */
export function sheetHtml(model: SheetModel, logoUrl: string | null): string {
  const { look } = model;
  const logo = model.head && logoUrl && /^data:image\/(png|svg\+xml);base64,[a-z0-9+/=]+$/i.test(logoUrl) ? logoUrl : null;
  const vars = [
    `--font:${look.font}`,
    look.title ? `--title:${look.title}` : '',
    look.rule ? `--rule:${look.rule}` : '',
    look.mark ? `--mark:${look.mark}` : '',
  ]
    .filter(Boolean)
    .join(';');
  const head =
    model.head && (logo || model.head.title || model.head.line)
      ? `<header class="p-head">${logo ? `<img class="logo" src="${logo}" alt="">` : ''}<div class="who-b">${
          model.head.title ? `<b>${esc(model.head.title)}</b>` : ''
        }${model.head.line ? `<span>${esc(model.head.line)}</span>` : ''}</div></header>`
      : '';
  const sections = model.sections
    .map((s) => {
      const body = !s.items.length
        ? `<p class="none">${esc(NOTHING_SAID)}</p>`
        : s.prose
          ? `<p>${withBlanks(s.items[0])}</p>`
          : `<ul>${s.items.map((i) => `<li>${withBlanks(i)}</li>`).join('')}</ul>`;
      return `<section><h4>${esc(s.name)}</h4>${body}</section>`;
    })
    .join('');
  const foot = model.foot !== null ? `<footer class="p-foot"><span>${esc(model.foot)}</span><span>${SHEET_FOOT_RIGHT}</span></footer>` : '';
  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<title>${esc(model.title)}</title>
<style>
@page { size: A4; margin: 18mm 18mm 20mm; }
* { box-sizing: border-box; }
html, body { margin: 0; background: #fff; }
body { color: #171310; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
/* The variables live on the sheet, so its font goes here and not on body. */
.paper { font: 10.5pt/1.55 var(--font); ${look.rule ? 'border-top: 5px solid var(--rule); padding-top: 14px;' : ''} }
.p-head { display: flex; align-items: center; gap: 12px; padding-bottom: 12px; margin-bottom: 14px; border-bottom: 1px solid #e7e1dc; }
.p-head .logo { max-height: 48px; max-width: 160px; width: auto; height: auto; object-fit: contain; }
.who-b { line-height: 1.3; color: #6f655d; font-size: 9.5pt; }
.who-b b { display: block; color: #171310; font-size: 11pt; }
h2 { font-size: 18pt; line-height: 1.25; margin: 0 0 3px; color: var(--title, #171310); }
.pmeta { color: #6f655d; font-size: 9.5pt; margin: 0 0 4px; }
.p-goal { color: #6f655d; font-size: 9.5pt; margin: 2px 0 0; }
.p-goal b { color: #171310; }
section { break-inside: avoid-page; }
h4 { font-size: 8.5pt; letter-spacing: .09em; text-transform: uppercase; margin: 16px 0 4px; color: var(--title, #6f655d); break-after: avoid; }
p { margin: 0; }
ul { margin: 0; padding-left: 18px; }
li { margin-bottom: 3px; }
li::marker { color: var(--mark, currentColor); }
.none { color: #6f655d; }
.blank { display: inline-block; min-width: 40px; height: 1em; vertical-align: -0.12em; margin: 0 2px; border-radius: 3px; background: rgba(255, 91, 0, .12); border-bottom: 1.5px dashed #c2410c; }
.p-foot { margin-top: 22px; padding-top: 8px; border-top: 1px solid #e7e1dc; color: #6f655d; font-size: 8.5pt; display: flex; justify-content: space-between; }
</style>
</head>
<body>
<article class="paper" style="${esc(vars)}">
${head}<h2>${esc(model.title)}</h2>
<p class="pmeta">${esc(model.meta)}</p>
${model.goal ? `<p class="p-goal"><b>Objetivo:</b> ${esc(model.goal)}</p>` : ''}
${sections}
${foot}
</article>
</body>
</html>
`;
}
