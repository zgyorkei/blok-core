/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The app's data folder, %APPDATA%\<its dataFolder> (BLOK.AI's blok-ai), and moving
 * in from one it had before under an earlier name (its identity's legacy
 * folders, newest first; BLOK.AI's bluepraint, then apartment-planner). The
 * newest of those with projects is the one moved in from.
 *
 * The first start that finds no data folder of its own but an old one copies
 * what is worth keeping across: the projects and their images, settings.json
 * (its model and endpoint; a key an earlier version kept in it is never read,
 * and is dropped on the next save, see settings.cjs), the browser's own Local
 * State, the page's own storage, and the collector's browser profile less its
 * caches, so the retailers'
 * consent choices stay made. The old folder is left exactly as it was, for
 * the old app or as a backup; a marker in the new one says where it came from,
 * so a folder emptied on purpose is not filled again.
 *
 * The copy is made beside the new folder and renamed into place, so a start
 * cut short leaves either no new folder, and the next start copies again, or a
 * whole one. Plain Node, so it can be tried on copies outside Electron.
 */

'use strict';

const fs = require('node:fs');
const path = require('node:path');

const {appIdentity, legacyFolders} = require('./identity.cjs');

/** The app's own folder name, from its identity. */
const folderName = () => appIdentity().dataFolder;
/** The newest of its earlier folders: the one to fall back on when moving in fails; null when it had none. */
const legacyFolder = () => legacyFolders()[0] ?? null;
const MARKER = 'moved-from.json';
const CARRIED = ['projects', 'media', 'settings.json', 'Local State', 'Local Storage', 'scraper-profile'];
// What a browser rebuilds by itself, and the locks it holds while it runs.
const LEFT_BEHIND = new Set([
  'Cache', 'Code Cache', 'GPUCache', 'DawnGraphiteCache', 'DawnWebGPUCache', 'ShaderCache', 'GrShaderCache',
  'GraphiteDawnCache', 'Crashpad', 'LOCK', 'lockfile', 'SingletonLock', 'SingletonCookie', 'SingletonSocket',
]);

/** Copies what is carried from one data folder into another, and says what went. */
function copyCarried(from, to) {
  const copied = [];
  const skipped = [];
  fs.mkdirSync(to, {recursive: true});
  for (const name of CARRIED) {
    const source = path.join(from, name);
    if (!fs.existsSync(source)) continue;
    try {
      fs.cpSync(source, path.join(to, name), {
        recursive: true,
        force: false,
        errorOnExist: false,
        filter: (entry) => !LEFT_BEHIND.has(path.basename(entry)) && !entry.endsWith('.tmp'),
      });
      copied.push(name);
    } catch (error) {
      // A file the old app holds open is not worth failing the start over,
      // except the projects themselves.
      if (name === 'projects') throw error;
      skipped.push(`${name}: ${error.code ?? error.message}`);
    }
  }
  return {copied, skipped};
}

/**
 * The data folder under `appData`, moved in from the old one first when this
 * is its first start. Returns the folder, and what was moved, if anything.
 */
function resolveDataFolder(appData) {
  const dir = path.join(appData, folderName());
  const settled = fs.existsSync(path.join(dir, MARKER)) || fs.existsSync(path.join(dir, 'projects'));
  const legacy = legacyFolders().map((name) => path.join(appData, name)).find((folder) => fs.existsSync(path.join(folder, 'projects')));
  if (settled || !legacy) return {dir, moved: null};

  const record = (target, result) =>
    fs.writeFileSync(path.join(target, MARKER), JSON.stringify({from: legacy, at: new Date().toISOString(), ...result}, null, 1));

  if (!fs.existsSync(dir)) {
    const staging = path.join(appData, `${folderName()}.moving-${process.pid}`);
    fs.rmSync(staging, {recursive: true, force: true});
    try {
      const result = copyCarried(legacy, staging);
      record(staging, result);
      fs.renameSync(staging, dir);
      return {dir, moved: {from: legacy, ...result}};
    } catch (error) {
      fs.rmSync(staging, {recursive: true, force: true});
      // Another start got there first: its folder is the one.
      if (fs.existsSync(dir)) return {dir, moved: null};
      throw error;
    }
  }
  // A folder of its own already, with nothing in it worth keeping: filled in place.
  const result = copyCarried(legacy, dir);
  record(dir, result);
  return {dir, moved: {from: legacy, ...result}};
}

/**
 * The folder for what is kept per machine rather than per user's data, under
 * %LOCALAPPDATA% (or ~/.cache): the 3D model's weights and the tools' Python
 * environments. Under the app's own name once it is there; until then the one
 * it made under an earlier name, so 1.7 GB of weights are not fetched again.
 */
function machineFolder(base) {
  const own = path.join(base, folderName());
  if (fs.existsSync(own)) return own;
  const old = legacyFolders().map((name) => path.join(base, name)).find((folder) => fs.existsSync(folder));
  return old ?? own;
}

module.exports = {resolveDataFolder, machineFolder, folderName, legacyFolder, MARKER};
