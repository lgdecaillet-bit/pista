import { contextBridge, ipcRenderer } from 'electron';
import type { OverlayApi, OverlayEvent } from '../shared/ipc';

const api: OverlayApi = {
  onEvent: (cb) => ipcRenderer.on('overlay:event', (_e, ev: OverlayEvent) => cb(ev)),
  ready: () => ipcRenderer.send('overlay:ready'),
  setKey: (key) => ipcRenderer.invoke('overlay:set-key', key),
  setBrainKey: (key) => ipcRenderer.invoke('overlay:set-brain-key', key),
  skipBrain: () => ipcRenderer.send('overlay:skip-brain'),
  togglePause: () => ipcRenderer.send('overlay:toggle-pause'),
  startMeeting: (goal) => ipcRenderer.send('overlay:start-meeting', goal),
  setGoal: (goal) => ipcRenderer.send('overlay:set-goal', goal),
  endMeeting: () => ipcRenderer.send('overlay:end-meeting'),
  hide: () => ipcRenderer.send('overlay:hide'),
  resize: (size) => ipcRenderer.send('overlay:resize', size),
  setModule: (m) => ipcRenderer.send('overlay:set-module', m),
  central: {
    list: () => ipcRenderer.invoke('central:list'),
    search: (text) => ipcRenderer.invoke('central:search', text),
    get: (id) => ipcRenderer.invoke('central:get', id),
    update: (id, patch) => ipcRenderer.invoke('central:update', id, patch),
    delete: (id) => ipcRenderer.invoke('central:delete', id),
    export: (id) => ipcRenderer.invoke('central:export', id),
    brief: (id) => ipcRenderer.invoke('central:brief', id),
  },
  profile: {
    get: () => ipcRenderer.invoke('profile:get'),
    save: (fields) => ipcRenderer.invoke('profile:save', fields),
    addDoc: (name, data) => ipcRenderer.invoke('profile:add-doc', name, data),
    summarize: (id) => ipcRenderer.invoke('profile:summarize', id),
    setSummary: (id, text) => ipcRenderer.invoke('profile:set-summary', id, text),
    removeDoc: (id) => ipcRenderer.invoke('profile:remove-doc', id),
    clear: () => ipcRenderer.invoke('profile:clear'),
  },  openKeys: () => ipcRenderer.send('overlay:open-keys'),
  openBrainKeys: () => ipcRenderer.send('overlay:open-brain-keys'),
  suggest: () => ipcRenderer.send('overlay:suggest'),
  copy: (text) => ipcRenderer.send('overlay:copy', text),
  showWelcome: () => ipcRenderer.send('overlay:show-welcome'),
  setNotes: (text) => ipcRenderer.send('overlay:set-notes', text),
  setAnnotator: (on) => ipcRenderer.send('overlay:set-annotator', on),
};
contextBridge.exposeInMainWorld('overlay', api);
