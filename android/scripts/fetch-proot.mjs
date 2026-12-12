#!/usr/bin/env node
// Récupère le pack proot publié par DroidDeck (GPL-2.0+) et copie les deux
// bibliothèques dans jniLibs/arm64-v8a. Le SHA-256 est épinglé.
//
// Source : https://github.com/Droid-Deck/DroidDeck (tools/proot)
// Pack   : https://github.com/Droid-Deck/DroidDeck-Components/releases

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { zstdDecompressSync } from 'node:zlib';

const SHA256 = '7800e188363f2b99485e8b9e4f68ea77eb65b088ca66b9e508a3a0938acea394';
const URL = `https://github.com/Droid-Deck/DroidDeck-Components/releases/download/pack-proot-${SHA256.slice(0, 16)}/proot.tar.zst`;
const REQUIRED = ['libproot.so', 'libproot-loader.so'];

const here = path.dirname(fileURLToPath(import.meta.url));
const target = path.resolve(here, '..', 'app', 'src', 'main', 'jniLibs', 'arm64-v8a');
const marker = path.join(target, `.proot-${SHA256}`);

if (fs.existsSync(marker) && REQUIRED.every((name) => fs.existsSync(path.join(target, name)))) {
  console.log('[proot] déjà présent');
  process.exit(0);
}

console.log(`[proot] téléchargement ${URL}`);
const response = await fetch(URL, { redirect: 'follow' });
if (!response.ok) {
  console.error(`[proot] HTTP ${response.status}`);
  process.exit(1);
}

const archive = Buffer.from(await response.arrayBuffer());
const digest = createHash('sha256').update(archive).digest('hex');
if (digest !== SHA256) {
  console.error(`[proot] SHA-256 inattendu : ${digest}`);
  process.exit(1);
}

const files = readTar(zstdDecompressSync(archive));
fs.mkdirSync(target, { recursive: true });
for (const name of REQUIRED) {
  const data = files.get(name);
  if (!data) {
    console.error(`[proot] ${name} absent du pack`);
    process.exit(1);
  }
  const destination = path.join(target, name);
  fs.writeFileSync(destination, data, { mode: 0o755 });
  fs.chmodSync(destination, 0o755);
}
fs.writeFileSync(marker, `${SHA256}\n`);
console.log('[proot] prêt');

/** Lecture minimale d'une archive ustar (2 fichiers, pas de dossier). */
function readTar(buffer) {
  const files = new Map();
  let offset = 0;
  while (offset + 512 <= buffer.length) {
    const header = buffer.subarray(offset, offset + 512);
    const rawName = header.subarray(0, 100).toString('utf8').replace(/\0.*$/s, '');
    if (!rawName) break;
    const prefix = header.subarray(345, 500).toString('utf8').replace(/\0.*$/s, '');
    const name = prefix ? `${prefix}/${rawName}` : rawName;
    const size = parseInt(header.subarray(124, 136).toString('ascii').replace(/\0.*$/s, '').trim(), 8) || 0;
    const type = String.fromCharCode(header[156]);
    const start = offset + 512;
    if (type === '0' || type === '\0') {
      files.set(name, buffer.subarray(start, start + size));
    }
    offset = start + Math.ceil(size / 512) * 512;
  }
  return files;
}
