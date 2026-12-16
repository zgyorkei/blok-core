/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Points git at the app's own hooks in .githooks, so the pre-push hook (the
 * type check and the tests; blok-core's build/githooks/pre-push is one to copy)
 * runs in every clone. Run from the app's root (build/app.mjs), as its prepare
 * step. Outside a git checkout, an unpacked source archive say, or where the
 * app has no .githooks, it does nothing.
 */

import {spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {join} from 'node:path';

import {ROOT} from './app.mjs';

if (existsSync(join(ROOT, '.git')) && existsSync(join(ROOT, '.githooks'))) {
  const result = spawnSync('git', ['config', 'core.hooksPath', '.githooks'], {cwd: ROOT, stdio: 'inherit'});
  if (result.status !== 0) console.warn('install-hooks: could not set core.hooksPath; the pre-push hook is not on.');
}
