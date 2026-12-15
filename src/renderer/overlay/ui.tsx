// Small pieces shared by the bar, the Central and Conexiones.
import type { ReactNode } from 'react';
import type { OverlayApi } from '../../shared/ipc';

declare global {
  interface Window {
    overlay: OverlayApi;
  }
}
export const api = window.overlay;

/** The window: the column alone, or the column with the settings on its left (Phase 8). The settings panel measures
 *  600 px, as in the mockup; main keeps the window inside the screen. */
export const COLUMN_WIDTH = 456;
export const SETTINGS_WIDTH = 600;
export const GAP = 8;
export const WIDE_WIDTH = COLUMN_WIDTH + GAP + SETTINGS_WIDTH;

export const who = (s: 'yo' | 'ellos') => (s === 'yo' ? 'Yo' : 'Ellos');

export function State({ ok, text }: { ok: boolean; text: string }) {
  return (
    <span className={'state' + (ok ? '' : ' bad')}>
      <i />
      {text}
    </span>
  );
}

export function Link({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <a href="#" onClick={(e) => (e.preventDefault(), onClick())}>
      {children}
    </a>
  );
}

export function Dots() {
  return (
    <span className="dots" aria-label="Hablando">
      <span />
      <span />
      <span />
    </span>
  );
}

/** "___" becomes a marked blank: a fact Pista does not know, for the user to fill in. */
export function Blanks({ text }: { text: string }) {
  const parts = text.split(/_{3,}/);
  return (
    <>
      {parts.map((p, i) => (
        <span key={i}>
          {p}
          {i < parts.length - 1 && <span className="blank" title="Pista no sabe este dato: complétalo tú" />}
        </span>
      ))}
    </>
  );
}

/** A suggestion as Claude wrote it: what to say, then up to two supports («- »). */
export function splitSuggestion(text: string): { main: string; supports: string[] } {
  const [main = '', ...rest] = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  return { main, supports: rest.map((l) => l.replace(/^[-•]\s*/, '')) };
}
