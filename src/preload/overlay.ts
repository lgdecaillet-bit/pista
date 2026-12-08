import { contextBridge, ipcRenderer } from 'electron';
import type { OverlayApi, OverlayEvent } from '../shared/ipc';

const api: OverlayApi = {
  onEvent: (cb) => ipcRenderer.on('overlay:event', (_e, ev: OverlayEvent) => cb(ev)),
  ready: () => ipcRenderer.send('overlay:ready'),
  setKey: (key) => ipcRenderer.invoke('overlay:set-key', key),
  togglePause: () => ipcRenderer.send('overlay:toggle-pause'),
  hide: () => ipcRenderer.send('overlay:hide'),
  resize: (h) => ipcRenderer.send('overlay:resize', h),
  openKeys: () => ipcRenderer.send('overlay:open-keys'),
};
contextBridge.exposeInMainWorld('merlin', api);
