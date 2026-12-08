import { contextBridge, ipcRenderer } from 'electron';
import type { EngineApi, EngineEvent } from '../shared/ipc';

const api: EngineApi = {
  config: () => ipcRenderer.invoke('engine:config'),
  send: (e: EngineEvent) => ipcRenderer.send('engine:event', e),
  onCommand: (cb) => ipcRenderer.on('engine:command', (_e, c) => cb(c)),
};
contextBridge.exposeInMainWorld('engine', api);
