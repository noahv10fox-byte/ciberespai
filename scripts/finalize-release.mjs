import { copyFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

const root = join(import.meta.dirname, '..');
const exe = join(root, 'release', 'win-unpacked', 'Ciberespai.exe');

copyFileSync(join(root, 'node_modules', 'electron', 'dist', 'electron.exe'), exe);

for (const script of ['start-headless.cmd', 'stop-headless.cmd', 'status-headless.cmd']) {
  copyFileSync(join(root, 'scripts', script), join(root, 'release', 'win-unpacked', script));
}

const expected = createHash('sha256').update(readFileSync(join(root, 'node_modules', 'electron', 'dist', 'electron.exe'))).digest('hex');
const actual = createHash('sha256').update(readFileSync(exe)).digest('hex');

if (expected !== actual) {
  console.error(`Ciberespai.exe NO coincide con electron.exe:\n  esperado  ${expected}\n  obtenido  ${actual}`);
  process.exit(1);
}

console.log(`Ciberespai.exe SHA256  ${actual}  (coincide con electron.exe)`);
console.log('start-headless.cmd, stop-headless.cmd y status-headless.cmd <- scripts/');
