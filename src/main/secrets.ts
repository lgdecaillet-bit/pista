// The user's keys (Groq for transcription, Anthropic for the answers), encrypted with the operating system
// (DPAPI on Windows) in the user's data folder. Never written in plain text, never logged, never sent to a window.
import { app, safeStorage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

export type KeyName = 'groq' | 'anthropic';

const file = (name: KeyName) => path.join(app.getPath('userData'), `${name}.key`);

export function readKey(name: KeyName): string | null {
  try {
    if (!fs.existsSync(file(name)) || !safeStorage.isEncryptionAvailable()) return null;
    const key = safeStorage.decryptString(fs.readFileSync(file(name))).trim();
    return key || null;
  } catch {
    return null;
  }
}

export function saveKey(name: KeyName, key: string): void {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Este equipo no permite guardar la clave cifrada.');
  fs.mkdirSync(path.dirname(file(name)), { recursive: true });
  fs.writeFileSync(file(name), safeStorage.encryptString(key.trim()));
}
