// Graba al usuario leyendo las frases de stt/frases.json (16 kHz, mono) para comparar motores de Whisper.
//   electron stt/grabar/main.js --out=<carpeta>
const { app, BrowserWindow, session, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const arg = (k) => process.argv.find((a) => a.startsWith(k + '='))?.slice(k.length + 1);
const outDir = path.resolve(arg('--out') || path.join(__dirname, '..', 'audios'));
fs.mkdirSync(outDir, { recursive: true });
app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === 'media'));
  session.defaultSession.setPermissionCheckHandler(() => true);
  const win = new BrowserWindow({ width: 900, height: 420, title: 'Merlin: grabar frases',
    webPreferences: { nodeIntegration: true, contextIsolation: false } });
  win.loadFile(path.join(__dirname, 'index.html'), { query: { out: outDir } });
});
ipcMain.on('done', () => app.quit());
