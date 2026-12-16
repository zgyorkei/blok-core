/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * `npm test`: runs `vitest run` from the folder as the file system spells it.
 *
 * On Windows a shell or a tool can stand in the checkout with the drive letter
 * in lower case (c:\git_personal\blok.ai), and npm passes that on. Vitest then
 * loads itself from c:\...\node_modules\vitest, but spells the project root
 * C:/... (pathe upper-cases the drive letter). When its own dist folder lies
 * inside the root, as it does in a checkout with its own node_modules, a test
 * file's `import ... from 'vitest'` is resolved to a root-relative id, and
 * Vitest turns that into a URL with the root's spelling (getCachedVitestImport
 * in vitest 5.0.5 to 5.1.1). Node caches modules by URL, so the test file gets
 * a second copy of Vitest, whose worker state was never set: every suite then
 * fails at load with "Cannot read properties of undefined (reading 'config')".
 * That is what held back the pre-push hook when a push ran from c:\.
 *
 * Starting Vitest in the on-disk spelling (C:\git_personal\blok.ai) gives the
 * root and Vitest's own files one spelling, so there is one copy. Off Windows,
 * and in a folder already spelled that way, nothing changes.
 *
 * Arguments after `npm test --` go on to `vitest run`.
 */

import {spawnSync} from 'node:child_process';
import {readFileSync, realpathSync} from 'node:fs';
import {createRequire} from 'node:module';
import {dirname, join} from 'node:path';

const cwd = realpathSync.native(process.cwd());
const manifest = createRequire(join(cwd, 'package.json')).resolve('vitest/package.json');
const {bin} = JSON.parse(readFileSync(manifest, 'utf8'));
const entry = join(dirname(manifest), typeof bin === 'string' ? bin : bin.vitest);

const result = spawnSync(process.execPath, [entry, 'run', ...process.argv.slice(2)], {cwd, stdio: 'inherit'});
if (result.error) {
  console.error(`test: could not start Vitest: ${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);
