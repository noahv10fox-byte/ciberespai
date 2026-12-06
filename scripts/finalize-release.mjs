import { copyFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

const root = join(import.meta.dirname, '..');
const exe = join(root, 'release', 'win-unpacked', 'Ciberespai.exe');
const sourceExe = join(root, 'node_modules', 'electron', 'dist', 'electron.exe');

if (!existsSync(exe)) {
  console.error(`No existe el ejecutable empaquetado: ${exe}`);
  process.exit(1);
}

// En CI, Bun puede instalar Electron sin su carpeta dist; electron-builder ya
// deja el ejecutable correcto en win-unpacked y no hace falta sustituirlo.
if (!existsSync(sourceExe)) {
  console.log('electron.exe no está en node_modules; se conserva el ejecutable empaquetado.');
} else {
  copyFileSync(sourceExe, exe);

  const expected = createHash('sha256').update(readFileSync(sourceExe)).digest('hex');
  const actual = createHash('sha256').update(readFileSync(exe)).digest('hex');

  if (expected !== actual) {
    console.error(`Ciberespai.exe NO coincide con electron.exe:\n  esperado  ${expected}\n  obtenido  ${actual}`);
    process.exit(1);
  }

  console.log(`Ciberespai.exe SHA256  ${actual}  (coincide con electron.exe)`);
}

for (const script of ['start-headless.cmd', 'stop-headless.cmd', 'status-headless.cmd']) {
  copyFileSync(join(root, 'scripts', script), join(root, 'release', 'win-unpacked', script));
}

console.log('start-headless.cmd, stop-headless.cmd y status-headless.cmd <- scripts/');
