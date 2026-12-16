/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Postinstall step: delete the 7-Zip executables vendored by `7zip-bin`.
 *
 * `7zip-bin@5.2.0` ships 7za 21.07 (and 21.02-alpha for win/arm64), which
 * security scanners flag. There is no fix available upstream: 5.2.0 is the
 * newest release the package has ever had. electron-builder dropped the
 * dependency in 26.x (checked on 26.18, where nothing in the tree needs it any
 * more), so this is now a no-op that guards against a package bringing it back.
 *
 * Those binaries are build-time only — they compress the installer payload and
 * never end up inside the shipped app — so instead of keeping flagged
 * executables in the tree we remove them here and drive electron-builder from a
 * current system 7-Zip instead. See build/build-desktop.mjs. Run from the
 * app's root (build/app.mjs), as its postinstall step.
 */

import {readdirSync, rmSync, statSync} from 'node:fs';
import {join} from 'node:path';

import {ROOT} from './app.mjs';

const NODE_MODULES = join(ROOT, 'node_modules');
const BINARY = /^7za(\.exe)?$/i;

/** Every `7zip-bin` directory in the tree, including hoisted nested copies. */
function findPackageDirs(dir, found = []) {
  let entries;
  try {
    entries = readdirSync(dir, {withFileTypes: true});
  } catch {
    return found;
  }

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const full = join(dir, entry.name);
    if (entry.name === '7zip-bin') {
      found.push(full);
    } else if (entry.name.startsWith('@') || entry.name === 'node_modules') {
      findPackageDirs(full, found);
    } else {
      findPackageDirs(join(full, 'node_modules'), found);
    }
  }

  return found;
}

function removeBinaries(dir, removed, failed) {
  let entries;
  try {
    entries = readdirSync(dir, {withFileTypes: true});
  } catch {
    return;
  }

  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      removeBinaries(full, removed, failed);
    } else if (BINARY.test(entry.name)) {
      const relative = full.slice(ROOT.length + 1);
      try {
        const {size} = statSync(full);
        rmSync(full, {force: true});
        removed.push({path: relative, size});
      } catch (error) {
        // A locked or access-denied binary must not fail `npm install`.
        failed.push({path: relative, reason: error.code || String(error)});
      }
    }
  }
}

const removed = [];
const failed = [];
for (const dir of findPackageDirs(NODE_MODULES)) {
  removeBinaries(dir, removed, failed);
}

if (removed.length > 0) {
  console.log(`purge-7zip-bin: removed ${removed.length} vendored 7-Zip binaries`);
  for (const {path, size} of removed) {
    console.log(`  - ${path} (${(size / 1024).toFixed(0)} kB)`);
  }
}

if (failed.length > 0) {
  console.warn(`purge-7zip-bin: could not remove ${failed.length} binaries (in use or access denied)`);
  for (const {path, reason} of failed) {
    console.warn(`  ! ${path} (${reason})`);
  }
  console.warn('purge-7zip-bin: re-run `npm run purge:7zip` once nothing is holding them open');
}

if (removed.length > 0 || failed.length > 0) {
  console.log('purge-7zip-bin: desktop builds use a system 7-Zip via blok-core\'s build/build-desktop.mjs');
}
