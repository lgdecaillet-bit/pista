// Fase 0, paso 5: ¿funciona node:sqlite dentro de Electron? Se prueba en el proceso principal de Electron.
//   electron sqlite/main.js
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

app.whenReady().then(() => {
  const out = { electron: process.versions.electron, node: process.versions.node };
  const file = path.join(os.tmpdir(), `merlin-sqlite-${process.pid}.db`);
  try {
    const { DatabaseSync } = require('node:sqlite');
    let db = new DatabaseSync(file);
    db.exec(`PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;
      CREATE TABLE meetings (id INTEGER PRIMARY KEY, title TEXT NOT NULL, started_at TEXT NOT NULL);
      CREATE TABLE utterances (id INTEGER PRIMARY KEY, meeting_id INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
        speaker TEXT NOT NULL, text TEXT NOT NULL, t REAL NOT NULL);
      CREATE VIRTUAL TABLE utterances_fts USING fts5(text);`);
    const m = db.prepare('INSERT INTO meetings (title, started_at) VALUES (?, ?)').run('Demo ñandú «ventas»', new Date().toISOString());
    const ins = db.prepare('INSERT INTO utterances (meeting_id, speaker, text, t) VALUES (?, ?, ?, ?)');
    const t0 = performance.now();
    db.exec('BEGIN');
    for (let i = 0; i < 5000; i++) ins.run(m.lastInsertRowid, i % 2 ? 'Ellos' : 'Yo', `Frase número ${i} sobre el presupuesto`, i * 1.5);
    db.exec('COMMIT');
    out.insertar5000Ms = Math.round(performance.now() - t0);
    db.exec("INSERT INTO utterances_fts (text) VALUES ('el presupuesto ronda los 50 millones')");
    out.fts5 = db.prepare("SELECT count(*) n FROM utterances_fts WHERE utterances_fts MATCH 'presupuesto'").get().n === 1;
    db.close();
    db = new DatabaseSync(file);
    out.titulo = db.prepare('SELECT title FROM meetings').get().title;
    db.prepare('DELETE FROM meetings WHERE id = ?').run(m.lastInsertRowid);
    out.filasTrasBorrar = db.prepare('SELECT count(*) n FROM utterances').get().n;
    out.version = db.prepare('SELECT sqlite_version() v').get().v;
    db.close();
    out.ok = out.titulo === 'Demo ñandú «ventas»' && out.filasTrasBorrar === 0 && out.fts5;
  } catch (e) { out.ok = false; out.error = String(e); }
  for (const f of [file, file + '-wal', file + '-shm']) fs.rmSync(f, { force: true });
  console.log(JSON.stringify(out, null, 2));
  app.quit();
});
