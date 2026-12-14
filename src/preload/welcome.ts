import { contextBridge, ipcRenderer } from 'electron';
import type { WelcomeApi, WelcomeState } from '../shared/ipc';

// The keys use the same channels as the overlay: one place saves and checks them.
const api: WelcomeApi = {
  onState: (cb) => ipcRenderer.on('welcome:state', (_e, s: WelcomeState) => cb(s)),
  ready: () => ipcRenderer.send('welcome:ready'),
  setKey: (key) => ipcRenderer.invoke('overlay:set-key', key),
  setBrainKey: (key) => ipcRenderer.invoke('overlay:set-brain-key', key),
  skipBrain: () => ipcRenderer.send('overlay:skip-brain'),
  open: (page) => ipcRenderer.send('welcome:open', page),
  done: () => ipcRenderer.send('welcome:done'),
};
contextBridge.exposeInMainWorld('pista', api);
