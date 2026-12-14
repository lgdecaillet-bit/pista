/// <reference types="electron-vite/node" />
// The icon next to the clock (entry 70): Pista stays open in the background and comes back from there.
import { app, Menu, MenuItemConstructorOptions, Tray } from 'electron';
import icon from '../../build/icon.ico?asset';

/** Windows passes it when it opens Pista at sign-in: Pista starts hidden and paused. */
export const STARTUP_ARG = '--al-iniciar';

export interface TrayHooks {
  isShown: () => boolean;
  toggle: () => void;
  isPaused: () => boolean;
  togglePause: () => void;
}

let tray: Tray | null = null;
let hooks: TrayHooks | null = null;

export function createTray(h: TrayHooks): void {
  hooks = h;
  tray = new Tray(icon);
  tray.on('click', () => hooks?.toggle());
  refreshTray();
}

export function refreshTray(): void {
  if (!tray || !hooks) return;
  const paused = hooks.isPaused();
  tray.setToolTip(paused ? 'Pista: en pausa' : 'Pista: escuchando');
  const items: MenuItemConstructorOptions[] = [
    {
      label: hooks.isShown() ? 'Ocultar la ventanita' : 'Mostrar la ventanita',
      accelerator: 'CommandOrControl+Alt+H',
      registerAccelerator: false,
      click: hooks.toggle,
    },
    {
      label: paused ? 'Seguir escuchando' : 'Pausar',
      accelerator: 'CommandOrControl+Alt+M',
      registerAccelerator: false,
      click: hooks.togglePause,
    },
    { type: 'separator' },
  ];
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
