/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// The floor plan tool's regression set (python/floorplan/regress), the library's cases and the app's, run in the
// tool's own Python environment under the app's per-machine folder (build/app.mjs), as python/floorplan/run.ps1
// makes it. The app's step folders (its package.json's blokCore.floorplanSteps) go to it as FLOORPLAN_STEPS, with
// their cases and the kinds of case and commands their regress/*_cases.py add:
//   npm run regress                         every case
//   npm run regress -- run <case> ...       some
//   npm run regress -- accept <case> "why"  a new reading accepted, with why
//   npm run regress -- add-flat <pdf> <page> <flat> <case> "what it is"
import {spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {delimiter, join} from 'node:path';

import {LIB, MACHINE, STEP_FOLDERS, venvPython} from './app.mjs';

const python = venvPython(join(MACHINE, 'floorplan-tools'));
if (!existsSync(python)) {
  const run = join(LIB, 'python', 'floorplan', 'run.ps1');
  console.error(`The floor plan tool's Python environment is not at ${python}: make it with ${run} -Machine "${MACHINE}".`);
  process.exit(2);
}
const run = spawnSync(python, ['-I', '-X', 'utf8', join(LIB, 'python', 'floorplan', 'regress', 'regress.py'), ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: {...process.env, PYTHONUTF8: '1', FLOORPLAN_STEPS: STEP_FOLDERS.join(delimiter)},
});
process.exit(run.status ?? 1);
