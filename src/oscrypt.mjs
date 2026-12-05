import { execFileSync } from 'node:child_process';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// safeStorage en Windows usa OSCrypt: una clave AES-256 guardada en `Local
// State` (`os_crypt.encrypted_key`, envuelta con DPAPI del usuario) y valores
// "v10" + nonce de 12 bytes + AES-256-GCM + etiqueta de 16 bytes, sin AAD.
// Fuera de Electron no hay safeStorage, así que se replica el mismo formato con
// DPAPI para que la app y el modo sin ventana se lean entre sí.
const MARK = Buffer.from('v10', 'latin1');
const DPAPI_PREFIX = Buffer.from('DPAPI', 'latin1');

const PS = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
$raw = [Console]::In.ReadToEnd()
$bytes = [Convert]::FromBase64String($raw.Trim())
$scope = [Security.Cryptography.DataProtectionScope]::CurrentUser
if ($env:CIBERESPAI_DPAPI_MODE -eq 'encrypt') {
  $out = [Security.Cryptography.ProtectedData]::Protect($bytes, $null, $scope)
} else {
  $out = [Security.Cryptography.ProtectedData]::Unprotect($bytes, $null, $scope)
}
[Console]::Out.Write([Convert]::ToBase64String($out))
`.trim();

function dpapi(mode, data) {
  const output = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', PS], {
    input: Buffer.from(data).toString('base64'),
    env: { ...process.env, CIBERESPAI_DPAPI_MODE: mode },
    encoding: 'utf8',
    windowsHide: true,
    timeout: 30000,
  });
  return Buffer.from(output.trim(), 'base64');
}

function readLocalState(userData) {
  try {
    return JSON.parse(readFileSync(join(userData, 'Local State'), 'utf8')) || {};
  } catch {
    return {};
  }
}

// Clave de la app desde Local State; si aún no existe, se crea y se guarda
// envuelta con DPAPI para que Electron use la misma.
function loadKey(userData) {
  const state = readLocalState(userData);
  const stored = state.os_crypt?.encrypted_key;
  if (typeof stored === 'string' && stored) {
    try {
      let blob = Buffer.from(stored, 'base64');
      if (blob.subarray(0, DPAPI_PREFIX.length).equals(DPAPI_PREFIX)) {
        blob = blob.subarray(DPAPI_PREFIX.length);
      }
      const key = dpapi('decrypt', blob);
      if (key.length === 32) return key;
    } catch {}
  }

  const key = randomBytes(32);
  state.os_crypt = {
    ...state.os_crypt,
    encrypted_key: Buffer.concat([DPAPI_PREFIX, dpapi('encrypt', key)]).toString('base64'),
  };
  try {
    writeFileSync(join(userData, 'Local State'), JSON.stringify(state), 'utf8');
  } catch {}
  return key;
}

export function createWindowsCipher(userData) {
  let key = null;
  const getKey = () => (key ||= loadKey(userData));

  return {
    available: () => process.platform === 'win32',
    encrypt: (text) => {
      const nonce = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', getKey(), nonce);
      const body = Buffer.concat([cipher.update(String(text), 'utf8'), cipher.final()]);
      return Buffer.concat([MARK, nonce, body, cipher.getAuthTag()]).toString('base64');
    },
    decrypt: (token) => {
      const blob = Buffer.from(String(token), 'base64');
      if (!blob.subarray(0, MARK.length).equals(MARK)) return '';
      const nonce = blob.subarray(MARK.length, MARK.length + 12);
      const tag = blob.subarray(blob.length - 16);
      const body = blob.subarray(MARK.length + 12, blob.length - 16);
      const decipher = createDecipheriv('aes-256-gcm', getKey(), nonce);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8');
    },
  };
}
