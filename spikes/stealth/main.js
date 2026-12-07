// Fase 0, invisibility spike. Throwaway code.
// Opens two windows side by side:
//   - "protected": magenta (#FF00FF), with content protection and the overlay flags Merlin will use.
//   - "control":   green (#00FF00), a normal window, so the capture script can prove it sees the screen.
// It writes its state to <stateDir>/state.json and obeys commands written to <stateDir>/cmd.txt:
//   reshow -> hide the protected window and show it again (Electron once lost protection here)
//   quit   -> exit
const { app, BrowserWindow, screen } = require('electron');
const fs = require('fs');
const path = require('path');

const stateDir = path.resolve(process.argv.find(a => a.startsWith('--state='))?.slice(8) || path.join(__dirname, 'captures'));
fs.mkdirSync(stateDir, { recursive: true });
const cmdFile = path.join(stateDir, 'cmd.txt');
const stateFile = path.join(stateDir, 'state.json');
try { fs.unlinkSync(cmdFile); } catch {}

const W = 420, H = 300;
let prot, ctrl, phase = 'starting', reshows = 0;

function page(color, label) {
  return 'data:text/html,' + encodeURIComponent(
    `<html><body style="margin:0;background:${color};font:600 22px system-ui;color:#000;display:grid;place-items:center;height:100vh;-webkit-app-region:drag">${label}</body></html>`);
}

function hwnd(win) {
  const b = win.getNativeWindowHandle();
  return (b.length >= 8 ? b.readBigUInt64LE(0) : BigInt(b.readUInt32LE(0))).toString();
}

function writeState() {
  const d = screen.getPrimaryDisplay();
  const px = r => ({ x: Math.round(r.x * d.scaleFactor), y: Math.round(r.y * d.scaleFactor), w: Math.round(r.width * d.scaleFactor), h: Math.round(r.height * d.scaleFactor) });
  const s = {
    phase, reshows, electron: process.versions.electron, scale: d.scaleFactor,
    display: { w: Math.round(d.bounds.width * d.scaleFactor), h: Math.round(d.bounds.height * d.scaleFactor) },
    protected: { hwnd: hwnd(prot), rect: px(prot.getBounds()), visible: prot.isVisible(), contentProtected: prot.isContentProtected?.() },
    control: { hwnd: hwnd(ctrl), rect: px(ctrl.getBounds()) },
  };
  fs.writeFileSync(stateFile, JSON.stringify(s, null, 2));
}

async function fadeIn(win) {
  win.setOpacity(0);
  win.showInactive();
  for (let i = 1; i <= 6; i++) { await new Promise(r => setTimeout(r, 25)); win.setOpacity(i / 6); }
}

app.whenReady().then(async () => {
  const { x, y } = screen.getPrimaryDisplay().workArea;
  ctrl = new BrowserWindow({ x: x + 560, y: y + 120, width: W, height: H, frame: false, show: false, alwaysOnTop: true, title: 'merlin-control' });
  ctrl.loadURL(page('#00FF00', 'Control: se debe ver'));

  prot = new BrowserWindow({
    x: x + 100, y: y + 120, width: W, height: H,
    frame: false, transparent: true, alwaysOnTop: true, skipTaskbar: true,
    focusable: false, resizable: false, show: false, hasShadow: false,
    type: 'toolbar', // Windows: WS_EX_TOOLWINDOW, keeps it out of Alt-Tab
    title: 'merlin-protected',
  });
  prot.setAlwaysOnTop(true, 'screen-saver');
  prot.setContentProtection(true);
  prot.loadURL(page('#FF00FF', 'Merlin: no se debe ver'));

  await Promise.all([prot, ctrl].map(w => new Promise(r => w.webContents.once('did-finish-load', r))));
  ctrl.showInactive();
  await fadeIn(prot);
  await new Promise(r => setTimeout(r, 800));
  phase = 'initial';
  writeState();

  setInterval(async () => {
    let cmd = '';
    try { cmd = fs.readFileSync(cmdFile, 'utf8').trim(); fs.unlinkSync(cmdFile); } catch { return; }
    if (cmd === 'reshow') {
      phase = 'reshowing'; writeState();
      prot.hide();
      await new Promise(r => setTimeout(r, 500));
      await fadeIn(prot);
      await new Promise(r => setTimeout(r, 800));
      reshows++; phase = 'reshown'; writeState();
    } else if (cmd === 'quit') {
      app.quit();
    }
  }, 150);
});
