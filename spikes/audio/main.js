// Spike de audio (desechable). Captura el micrófono y el audio del computador (loopback),
// pasa el micrófono por la compuerta de eco y mide cuánto eco se cuela.
//   electron audio/main.js --out=<carpeta> [--play=<wav>] [--speak]
// --play: WAV que se reproduce por los parlantes durante la prueba (hace de «Ellos»).
// --speak: al final pide al usuario hablar 6 s para comprobar que la compuerta deja pasar su voz.
const { app, BrowserWindow, session, desktopCapturer, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

const arg = (k) => process.argv.find((a) => a.startsWith(k + '='))?.slice(k.length + 1);
const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
const outDir = path.resolve(arg('--out') || path.join(__dirname, 'captures', stamp()));
const playFile = arg('--play') ? path.resolve(arg('--play')) : null;
const speak = process.argv.includes('--speak');
fs.mkdirSync(outDir, { recursive: true });

app.whenReady().then(() => {
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === 'media' || perm === 'display-capture'));
  ses.setPermissionCheckHandler(() => true);
  ses.setDisplayMediaRequestHandler(async (_req, cb) => {
    const sources = await desktopCapturer.getSources({ types: ['screen'] });
    cb({ video: sources[0], audio: 'loopback' });
  });

  const win = new BrowserWindow({
    width: 620, height: 420, title: 'Merlin: prueba de audio',
    webPreferences: { nodeIntegration: true, contextIsolation: false },
  });
  win.loadFile(path.join(__dirname, 'index.html'), {
    query: { out: outDir, play: playFile ? '1' : '0', speak: speak ? '1' : '0' },
  });
});

ipcMain.handle('play', () => new Promise((resolve) => {
  if (!playFile) return resolve('sin archivo');
  const p = spawn('powershell.exe', ['-NoProfile', '-Command',
    `(New-Object Media.SoundPlayer '${playFile.replace(/'/g, "''")}').PlaySync()`]);
  p.on('exit', (code) => resolve(code));
}));
ipcMain.on('done', () => app.quit());
