/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * What blok-core's build scripts know of the app they build. npm runs an
 * app's scripts from its root, so that is the app: its package.json, and in it
 * a "blokCore" field (each part optional):
 *
 *   "blokCore": {
 *     "identity": "electron/identity.json",          the app's identity, as electron/identity.cjs takes it
 *     "floorplanSteps": ["tools/floorplan-from-pdf"], its own floor plan steps (python/floorplan/runner.py)
 *     "notices": "scripts/notices-sections.mjs"       its own sections of the notices (build/third-party-notices.mjs)
 *   }
 *
 * The identity names the per-machine folder (%LOCALAPPDATA%\<dataFolder>, or a
 * legacy folder that is there instead), where the tools' Python environments
 * are; its env prefix names the settings the scripts read (BLOKAI_VERSION).
 */

import {existsSync, readFileSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

/** blok-core's own folder: its python/ and build/ are here. */
export const LIB = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** The app's root: the nearest folder up from where the script runs that has a package.json. */
export const ROOT = (() => {
  for (let dir = resolve(process.cwd()); ; dir = dirname(dir)) {
    if (existsSync(join(dir, 'package.json'))) return dir;
    if (dirname(dir) === dir) return resolve(process.cwd());
  }
})();

export const PACKAGE = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));

/** The app's "blokCore" settings, with their defaults. */
export const CONFIG = {identity: 'electron/identity.json', floorplanSteps: [], ...(PACKAGE.blokCore ?? {})};

/** The app's identity: its identity file, else what its package.json says. */
export const IDENTITY = (() => {
  const file = join(ROOT, CONFIG.identity);
  const own = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  const name = own.name ?? PACKAGE.productName ?? PACKAGE.name;
  return {name, title: name, dataFolder: PACKAGE.name, ...own, legacy: {folders: [], envPrefixes: [], ...(own.legacy ?? {})}};
})();

/** The prefix of its environment settings, as electron/identity.cjs envPrefixes has it. */
export const ENV_PREFIX = IDENTITY.envPrefix || IDENTITY.name.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** An environment setting of the app's, under its own prefix or a legacy one; undefined when none is set. */
export function setting(name) {
  for (const prefix of [ENV_PREFIX, ...IDENTITY.legacy.envPrefixes]) {
    const value = process.env[`${prefix}_${name}`];
    if (value?.trim()) return value;
  }
  return undefined;
}

/** The app's floor plan step folders, absolute: what FLOORPLAN_STEPS names. */
export const STEP_FOLDERS = CONFIG.floorplanSteps.map((folder) => resolve(ROOT, folder));

const isWindows = process.platform === 'win32';
const CACHE_BASE = isWindows
  ? process.env.LOCALAPPDATA || join(process.env.USERPROFILE || '', 'AppData', 'Local')
  : join(process.env.HOME || '', '.cache');

/** The per-machine folder, as electron/dataFolder.cjs machineFolder: its own once it is there, else a legacy one that is. */
export const MACHINE =
  [IDENTITY.dataFolder, ...IDENTITY.legacy.folders].map((name) => join(CACHE_BASE, name)).find((dir) => existsSync(dir)) ??
  join(CACHE_BASE, IDENTITY.dataFolder);

/** A Python in a virtual environment's folder. */
export const venvPython = (venv) => join(venv, isWindows ? join('Scripts', 'python.exe') : join('bin', 'python'));
