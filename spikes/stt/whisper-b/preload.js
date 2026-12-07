const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('merlin', {
  datos: () => ipcRenderer.invoke('datos'),
  resultado: (out) => ipcRenderer.send('resultado', out),
  log: (s) => ipcRenderer.send('log', s),
});
