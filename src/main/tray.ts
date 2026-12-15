/// <reference types="electron-vite/node" />
// The icon next to the clock (entry 70): Pista stays open in the background and comes back from there.
// The meeting starts and ends from here too (entry 81).
import { app, Menu, MenuItemConstructorOptions, Tray } from 'electron';
import icon from '../../build/icon.ico?asset';

/** Windows passes it when it opens Pista at sign-in: Pista starts hidden, with no meeting. */
export const STARTUP_ARG = '--al-iniciar';

export type MeetingStatus = 'none' | 'live' | 'paused';

export interface TrayHooks {
  isShown: () => boolean;
  toggle: () => void;
  meeting: () => MeetingStatus;
  /** Starts the meeting, or pauses and resumes it. */
  playPause: () => void;
  end: () => void;
  /** Shows the overlay with the settings open on the Central (Phase 8). */
  openCentral: () => void;
}

let tray: Tray | null = null;
let hooks: TrayHooks | null = null;

export function createTray(h: TrayHooks): void {
  hooks = h;
  tray = new Tray(icon);
  tray.on('click', () => hooks?.toggle());
  refreshTray();
}

const TIPS: Record<MeetingStatus, string> = {
  none: 'Pista: sin reunión',
  live: 'Pista: escuchando',
  paused: 'Pista: reunión en pausa',
};

export function refreshTray(): void {
  if (!tray || !hooks) return;
  const meeting = hooks.meeting();
  tray.setToolTip(TIPS[meeting]);
  const shortcut = { accelerator: 'CommandOrControl+Alt+M', registerAccelerator: false };
  const items: MenuItemConstructorOptions[] = [
    {
      label: hooks.isShown() ? 'Ocultar la ventanita' : 'Mostrar la ventanita',
      accelerator: 'CommandOrControl+Alt+H',
      registerAccelerator: false,
      click: hooks.toggle,
    },
    { label: 'Abrir la Central', click: hooks.openCentral },
    { type: 'separator' },
  ];
  if (meeting === 'none') items.push({ label: 'Empezar reunión', ...shortcut, click: hooks.playPause });
  else
    items.push(
      { label: meeting === 'paused' ? 'Seguir escuchando' : 'Pausar', ...shortcut, click: hooks.playPause },
      // From the menu it is already a deliberate choice: no second confirmation, unlike the panel.
      { label: 'Terminar reunión', click: hooks.end },
    );
  items.push({ type: 'separator' });
  // Only the packaged app: in development it would register electron.exe.
  if (app.isPackaged)
    items.push(
      {
        label: 'Abrir al iniciar Windows',
        type: 'checkbox',
        checked: app.getLoginItemSettings({ args: [STARTUP_ARG] }).openAtLogin,
        click: (item) => {
          app.setLoginItemSettings({ openAtLogin: item.checked, args: [STARTUP_ARG] });
          refreshTray();
        },
      },
      { type: 'separator' },
    );
  items.push({ label: 'Salir de Pista', click: () => app.quit() });
  tray.setContextMenu(Menu.buildFromTemplate(items));
}
