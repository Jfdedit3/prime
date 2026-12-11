#!/usr/bin/env node
// Construit l'application Windows (Electron castlabs ECS + Widevine) :
// décompresse le runtime, ajoute l'application, renomme l'exécutable,
// applique l'icône et les informations de version, puis crée l'archive ZIP.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const extract = require('extract-zip');
const archiver = require('archiver');
const ResEdit = require('resedit');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

const ECS_VERSION = process.env.ECS_VERSION || '45.5.0+wvcus';
const ARCH = 'win32-x64';
const CACHE_DIR = path.join(root, '.cache');
const DIST_DIR = path.join(root, 'dist');
const UNPACKED = path.join(DIST_DIR, 'win-unpacked');
const APP_NAME = pkg.productName || 'YTM Desktop';
const APP_EXE = `${APP_NAME}.exe`;
const ARCHIVE_SLUG = APP_NAME.replace(/[^A-Za-z0-9]+/g, '') || 'YTMDesktop';
const ZIP_NAME = `${ARCHIVE_SLUG}-${pkg.version}-${ARCH}.zip`;
const SKIP_ZIP = process.argv.includes('--no-zip');

const runtimeZip = path.join(CACHE_DIR, `electron-v${ECS_VERSION}-${ARCH}.zip`);
const runtimeUrl =
  'https://github.com/castlabs/electron-releases/releases/download/' +
  `${encodeURIComponent(`v${ECS_VERSION}`)}/${encodeURIComponent(`electron-v${ECS_VERSION}-${ARCH}.zip`)}`;

function log(message) {
  console.log(`[build] ${message}`);
}

function fail(message) {
  console.error(`[build] ERREUR : ${message}`);
  process.exit(1);
}

function sizeLabel(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
}

async function download(url, target) {
  log(`Téléchargement du runtime castlabs : ${url}`);
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok || !response.body) {
    fail(`Téléchargement impossible (HTTP ${response.status}).`);
  }

  const total = Number(response.headers.get('content-length') || 0);
  const temp = `${target}.part`;
  fs.mkdirSync(path.dirname(target), { recursive: true });

  let received = 0;
  let nextReport = 25;
  const source = Readable.fromWeb(response.body);
  source.on('data', (chunk) => {
    received += chunk.length;
    if (total) {
      const percent = Math.floor((received / total) * 100);
      if (percent >= nextReport) {
        log(`  ${percent} % (${sizeLabel(received)} / ${sizeLabel(total)})`);
        nextReport += 25;
      }
    }
  });

  await pipeline(source, fs.createWriteStream(temp));

  if (total && received !== total) {
    fail(`Téléchargement incomplet : ${received} octets sur ${total}.`);
  }

  fs.renameSync(temp, target);
  log(`Runtime téléchargé : ${sizeLabel(fs.statSync(target).size)}`);
}

function removeDir(target) {
  fs.rmSync(target, { recursive: true, force: true });
}

function findIconGroupEntries(entries) {
  return entries
    .filter((entry) => entry.type === 14 || entry.type === 3)
    .map((entry) => `type=${entry.type} id=${entry.id} lang=${entry.lang}`);
}

async function prepareRuntime() {
  removeDir(UNPACKED);

  const installedDist = path.join(root, 'node_modules', 'electron', 'dist');
  if (process.platform === 'win32' && fs.existsSync(path.join(installedDist, 'electron.exe'))) {
    log('Copie du runtime Electron installé dans node_modules.');
    fs.cpSync(installedDist, UNPACKED, { recursive: true });
    return;
  }

  if (!fs.existsSync(runtimeZip)) {
    await download(runtimeUrl, runtimeZip);
  } else {
    log(`Runtime en cache : ${path.relative(root, runtimeZip)} (${sizeLabel(fs.statSync(runtimeZip).size)})`);
  }

  log('Décompression du runtime…');
  await extract(runtimeZip, { dir: UNPACKED });

  if (!fs.existsSync(path.join(UNPACKED, 'electron.exe'))) {
    fail('electron.exe absent du runtime décompressé.');
  }
}

function copyApplication() {
  const appDir = path.join(UNPACKED, 'resources', 'app');
  removeDir(appDir);
  fs.mkdirSync(appDir, { recursive: true });

  for (const item of ['package.json', 'src']) {
    fs.cpSync(path.join(root, item), path.join(appDir, item), { recursive: true });
  }

  // Icône utilisée par la fenêtre (icône de la barre des tâches en développement).
  fs.mkdirSync(path.join(appDir, 'build'), { recursive: true });
  fs.copyFileSync(path.join(root, 'build', 'icon.ico'), path.join(appDir, 'build', 'icon.ico'));

  // L'application livrée ne doit pas charger l'application de démonstration.
  fs.rmSync(path.join(UNPACKED, 'resources', 'default_app.asar'), { force: true });

  log(`Application copiée : ${path.relative(root, appDir)}`);
}

function renameExecutable() {
  const source = path.join(UNPACKED, 'electron.exe');
  const target = path.join(UNPACKED, APP_EXE);
  fs.rmSync(target, { force: true });
  fs.renameSync(source, target);
  log(`Exécutable renommé : ${APP_EXE}`);
}

function patchExecutable() {
  const exePath = path.join(UNPACKED, APP_EXE);
  const iconPath = path.join(root, 'build', 'icon.ico');
  const data = fs.readFileSync(exePath);
  const iconData = fs.readFileSync(iconPath);

  const exe = ResEdit.NtExecutable.from(data, { ignoreCert: true });
  const resources = ResEdit.NtExecutableResource.from(exe);

  const versionInfos = ResEdit.Resource.VersionInfo.fromEntries(resources.entries);
  if (versionInfos.length === 0) {
    fail('Ressource de version absente de l’exécutable.');
  }

  const versionInfo = versionInfos[0];
  const translation = { lang: 1033, codepage: 1200 };
  versionInfo.removeAllStringValues(translation, false);
  versionInfo.setStringValues(
    translation,
    {
      ProductName: APP_NAME,
      FileDescription: APP_NAME,
      CompanyName: pkg.author || 'Projet communautaire non officiel',
      LegalCopyright: 'Projet non officiel, sans affiliation avec Google ou YouTube.',
      OriginalFilename: APP_EXE,
      InternalName: APP_NAME,
      ProductVersion: pkg.version,
      FileVersion: pkg.version,
    },
    false
  );
  versionInfo.setFileVersion(pkg.version);
  versionInfo.setProductVersion(pkg.version);
  versionInfo.outputToResourceEntries(resources.entries);

  log(`Icônes existantes : ${findIconGroupEntries(resources.entries).join(', ') || 'aucune'}`);
  for (let index = resources.entries.length - 1; index >= 0; index -= 1) {
    const type = resources.entries[index].type;
    if (type === 14 || type === 3) {
      resources.entries.splice(index, 1);
    }
  }

  const iconFile = ResEdit.Data.IconFile.from(iconData);
  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(
    resources.entries,
    1,
    1033,
    iconFile.icons.map((item) => item.data)
  );

  resources.outputResource(exe);
  const output = Buffer.from(exe.generate());
  fs.writeFileSync(exePath, output);

  const header = output.subarray(0, 2).toString('latin1');
  if (header !== 'MZ') {
    fail('L’exécutable produit n’a pas d’en-tête PE valide.');
  }

  const containsName = output.includes(Buffer.from(APP_NAME, 'utf16le'));
  if (!containsName) {
    fail('Les informations de version n’ont pas été écrites.');
  }

  log(`Exécutable habillé : ${sizeLabel(output.length)}, version ${pkg.version}, icône appliquée.`);
}

function verifyExecutable() {
  const exePath = path.join(UNPACKED, APP_EXE);
  const stat = fs.statSync(exePath);
  if (stat.size < 50 * 1024 * 1024) {
    fail(`Taille inattendue pour l’exécutable : ${stat.size} octets.`);
  }

  const appPackage = path.join(UNPACKED, 'resources', 'app', 'package.json');
  const parsed = JSON.parse(fs.readFileSync(appPackage, 'utf8'));
  if (parsed.version !== pkg.version || parsed.main !== pkg.main) {
    fail('package.json copié incohérent.');
  }

  for (const file of ['src/main/main.js', 'src/preload/preload.js', 'src/renderer/index.html']) {
    if (!fs.existsSync(path.join(UNPACKED, 'resources', 'app', file))) {
      fail(`Fichier manquant dans le paquet : ${file}`);
    }
  }

  log('Contenu du paquet vérifié.');
}

function sha256(file) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(file));
  return hash.digest('hex');
}

async function createArchive() {
  const zipPath = path.join(DIST_DIR, ZIP_NAME);
  fs.rmSync(zipPath, { force: true });

  await new Promise((resolve, reject) => {
    const output = fs.createWriteStream(zipPath);
    const archive = archiver('zip', { zlib: { level: 5 } });

    output.on('close', resolve);
    output.on('error', reject);
    archive.on('error', reject);
    archive.on('warning', (error) => console.warn(`[build] avertissement : ${error.message}`));

    archive.pipe(output);
    archive.directory(UNPACKED, APP_NAME);
    archive.finalize();
  });

  const digest = sha256(zipPath);
  const sumFile = `${zipPath}.sha256`;
  fs.writeFileSync(sumFile, `${digest}  ${ZIP_NAME}\n`);

  log(`Archive : ${path.relative(root, zipPath)} (${sizeLabel(fs.statSync(zipPath).size)})`);
  log(`SHA-256 : ${digest}`);
  return { zipPath, digest };
}

async function main() {
  log(`Version ${pkg.version} — runtime ECS ${ECS_VERSION}`);
  fs.mkdirSync(DIST_DIR, { recursive: true });
  fs.mkdirSync(CACHE_DIR, { recursive: true });

  await prepareRuntime();
  copyApplication();
  renameExecutable();
  patchExecutable();
  verifyExecutable();

  if (!SKIP_ZIP) {
    await createArchive();
  } else {
    log('Archive ignorée (--no-zip).');
  }

  log('Terminé.');
}

main().catch((error) => {
  fail(error && error.stack ? error.stack : String(error));
});
