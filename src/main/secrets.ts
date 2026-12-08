// The Groq key, encrypted with the operating system (DPAPI on Windows) in the user's data folder.
// It is never written in plain text, never logged and never sent to a window.
import { app, safeStorage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

const file = () => path.join(app.getPath('userData'), 'groq.key');

export function readGroqKey(): string | null {
  try {
    if (!fs.existsSync(file()) || !safeStorage.isEncryptionAvailable()) return null;
    const key = safeStorage.decryptString(fs.readFileSync(file())).trim();
    return key || null;
  } catch {
    return null;
  }
}

export function saveGroqKey(key: string): void {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Este equipo no permite guardar la clave cifrada.');
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), safeStorage.encryptString(key.trim()));
}
