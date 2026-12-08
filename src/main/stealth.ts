// Settings that keep a window out of screen sharing, screenshots and recordings (tested in Fase 0:
// Snipping Tool, Meet in Chrome, Teams, GDI and Desktop Duplication captures).
import { BrowserWindow, BrowserWindowConstructorOptions } from 'electron';

export const STEALTH_OPTIONS: BrowserWindowConstructorOptions = {
  frame: false,
  transparent: true,
  alwaysOnTop: true,
  skipTaskbar: true,
  resizable: false,
  hasShadow: false,
  show: false,
  type: 'toolbar', // Windows: tool window, out of Alt-Tab
};

export function makeStealth(win: BrowserWindow): void {
  win.setContentProtection(true); // WDA_EXCLUDEFROMCAPTURE
  win.setAlwaysOnTop(true, 'screen-saver');
}

/** Shows without taking focus, starting fully transparent so no frame is ever captured unprotected. */
export async function fadeIn(win: BrowserWindow): Promise<void> {
  win.setOpacity(0);
  win.showInactive();
  for (let i = 1; i <= 6; i++) {
    await new Promise((r) => setTimeout(r, 25));
    win.setOpacity(i / 6);
  }
}
