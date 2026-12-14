// Packs dist/win-unpacked into dist/Pista-Windows.zip inside one "Pista" folder (entry 72),
// so extracting the zip leaves a single folder instead of twenty loose files.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const dist = 'dist';
const unpacked = join(dist, 'win-unpacked');
if (!existsSync(join(unpacked, 'Pista.exe'))) {
  console.error('Falta dist/win-unpacked/Pista.exe: corre electron-builder --win dir antes.');
  process.exit(1);
}
const zip = join(dist, 'Pista-Windows.zip');
rmSync(zip, { force: true });

// The folder goes into the zip under the name "Pista": it is moved there for the packing and moved back after.
const stage = join(dist, 'zip-tmp');
rmSync(stage, { recursive: true, force: true });
mkdirSync(stage);
renameSync(unpacked, join(stage, 'Pista'));
try {
  // The tar that ships with Windows (bsdtar): -a picks zip from the extension. Called by full path
  // because Git's GNU tar can come first in PATH and cannot write zips.
  const tar = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
  execFileSync(tar, ['-a', '-c', '-f', join('..', 'Pista-Windows.zip'), 'Pista'], { cwd: stage, stdio: 'inherit' });
} finally {
  renameSync(join(stage, 'Pista'), unpacked);
  rmSync(stage, { recursive: true, force: true });
}
console.log(`Listo: ${zip}`);
