/**
 * Comprobaciones estáticas del proyecto, sin dependencias:
 *   - cada módulo compila (sintaxis) con `bun build --no-bundle`
 *   - las cinco tablas de idioma tienen exactamente las mismas claves
 *   - toda clave `log.*`, `tray.*` o `steam.err*` usada en el código existe
 *
 * Se ejecuta con `bun run check` y en CI. No necesita node_modules.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dictionaries, DEFAULT_LANGUAGE } from '../src/i18n.mjs';

const ROOT = join(import.meta.dirname, '..');
const MODULES = [
  ['electron/main.mjs', 'node'],
  ['src/farm.mjs', 'node'],
  ['src/headless.mjs', 'node'],
  ['src/history.mjs', 'node'],
  ['src/i18n.mjs', 'node'],
  ['src/oscrypt.mjs', 'node'],
  ['src/steam.mjs', 'node'],
  ['src/steamstore.mjs', 'node'],
  ['src/store.mjs', 'node'],
  ['renderer/app.js', 'browser'],
];
const SCANNED = ['electron/main.mjs', 'src/farm.mjs', 'src/steam.mjs', 'renderer/app.js'];
const KEY_PATTERN = /'(log\.[A-Za-z0-9_.]+|tray\.[A-Za-z0-9_]+|steam\.err[A-Za-z0-9]+)'/g;

const work = mkdtempSync(join(tmpdir(), 'ciberespai-check-'));
let failures = 0;

function fail(message) {
  failures += 1;
  console.error(`FAIL ${message}`);
}

function checkSyntax(file, target) {
  const out = join(work, `${file.replace(/[\\/]/g, '_')}.js`);
  const result = spawnSync(
    process.execPath,
    ['build', join(ROOT, file), '--no-bundle', `--target=${target}`, `--outfile=${out}`],
    { encoding: 'utf8' },
  );
  if (result.error || result.status !== 0) {
    fail(`${file} no compila\n${result.error?.message || result.stderr || result.stdout || ''}`);
    return;
  }
  console.log(`ok   ${file}`);
}

for (const [file, target] of MODULES) checkSyntax(file, target);

const tables = dictionaries();
const codes = Object.keys(tables);
const base = tables[DEFAULT_LANGUAGE];

for (const code of codes) {
  const table = tables[code];
  const missing = Object.keys(base).filter((key) => !(key in table));
  const extra = Object.keys(table).filter((key) => !(key in base));
  if (missing.length) fail(`${code}: faltan ${missing.length} claves (${missing.slice(0, 5).join(', ')})`);
  if (extra.length) fail(`${code}: sobran ${extra.length} claves (${extra.slice(0, 5).join(', ')})`);
}
if (!failures) console.log(`ok   ${codes.length} idiomas × ${Object.keys(base).length} claves`);

const used = new Set();
for (const file of SCANNED) {
  const text = readFileSync(join(ROOT, file), 'utf8');
  for (const match of text.matchAll(KEY_PATTERN)) used.add(match[1]);
}
const unknown = [...used].filter((key) => !(key in base));
if (unknown.length) fail(`claves usadas sin texto: ${unknown.join(', ')}`);
else console.log(`ok   ${used.size} claves referenciadas`);

rmSync(work, { recursive: true, force: true });

if (failures) {
  console.error(`\n${failures} comprobación(es) fallidas`);
  process.exit(1);
}
console.log('\nTodo correcto.');
