/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Freezes blok-core's Python tools into folders the app's desktop build ships,
 * so the installed app needs no Python of its own. Run from the app's root
 * (build/app.mjs); what it makes goes into the app's build/ folder:
 *
 *   - the floor plan tool (blok-core's python/floorplan, with the app's own step
 *     folders, its package.json's blokCore.floorplanSteps, in one bundle),
 *     build/plan-tools/plan-tools/plan-tools.exe;
 *   - the 3D model tool (python/model-from-photo), build/model-tools/model-tools/model-tools.exe,
 *     also packed into build/model-tools/model-tools.tar for the installer to ship.
 *
 * Each builds in a Python environment of its own, beside the tool's own one:
 * <the app's per-machine folder>\<tool>-build (%LOCALAPPDATA%\<its dataFolder>,
 * or a legacy folder while that is the one there), made on first use from the
 * Python on PATH (or PLAN_TOOLS_PYTHON) with the tool's requirements.txt and
 * PyInstaller. A build is skipped when the tool's files (the library's and the
 * app's steps), its requirements and that Python are the same as last time.
 * Each build also records what went into it, with the licences, in
 * build/<tool>/notices.json (blok-core's build/plan-tools-notices.py).
 *
 *   node node_modules/blok-core/build/build-tools.mjs                 # build both, if anything changed
 *   node node_modules/blok-core/build/build-tools.mjs model-tools     # just the one
 *   node node_modules/blok-core/build/build-tools.mjs --force         # build regardless
 */

import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {basename, delimiter, join, relative} from 'node:path';

import {LIB, MACHINE as CACHE, ROOT, STEP_FOLDERS, venvPython} from './app.mjs';

const isWindows = process.platform === 'win32';
const PYINSTALLER = 'pyinstaller==6.19.0';

const TOOLS = [
  {
    name: 'plan-tools',
    title: 'floor plan tool',
    dir: join(LIB, 'python', 'floorplan'),
    // The app's own steps, bundled with the library's (plan-tools.spec reads FLOORPLAN_STEPS).
    steps: STEP_FOLDERS,
    venv: join(CACHE, 'floorplan-build'),
    // RapidOCR asks for the full OpenCV, which shares the headless one's cv2
    // folder and adds a video library the tool never uses. Only one may stay:
    // the full one out, the headless one put back whole over what it left.
    afterInstall(python, requirements) {
      const headless = requirements.match(/^opencv-python-headless==\S+/m)?.[0];
      run(python, ['-m', 'pip', 'uninstall', '--disable-pip-version-check', '-q', '-y', 'opencv-python']);
      run(python, ['-m', 'pip', 'install', '--disable-pip-version-check', '-q', '--force-reinstall', '--no-deps', headless]);
    },
  },
  {
    name: 'model-tools',
    title: '3D model tool',
    dir: join(LIB, 'python', 'model-from-photo'),
    venv: join(CACHE, 'model-build'),
    // Shipped as one archive rather than its 4,800 files (PyTorch, mostly), which
    // made every install and upgrade crawl; the app unpacks it on first use
    // (electron/models.cjs). See packTool.
    archive: true,
  },
];

/** The system's own tar: Windows has had one since 2018, and Git's, earlier on PATH, writes paths it cannot read. */
const TAR = isWindows ? join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';

/**
 * Packs a frozen tool into build/<tool>/<tool>.tar, uncompressed, as the
 * installer compresses its whole payload anyway, with the tool's fingerprint
 * beside it in <tool>.version. The app unpacks it into a folder named by the
 * fingerprint, so an upgrade that brings the same tool unpacks nothing.
 */
function packTool(tool, print) {
  const out = join(ROOT, 'build', tool.name);
  const archive = join(out, `${tool.name}.tar`);
  const version = join(out, `${tool.name}.version`);
  if (existsSync(archive) && existsSync(version) && readFileSync(version, 'utf8') === print) return;
  console.log(`build-tools: packing the ${tool.title} into ${archive}`);
  rmSync(archive, {force: true});
  run(TAR, ['-cf', archive, '-C', out, tool.name]);
  writeFileSync(version, print);
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {stdio: 'inherit', ...options});
  if (result.status !== 0) {
    console.error(`build-tools: ${command} ${args.join(' ')} failed (${result.error?.message ?? `status ${result.status}`})`);
    process.exit(1);
  }
  return result;
}

function systemPython() {
  for (const candidate of [process.env.PLAN_TOOLS_PYTHON, 'python', 'py'].filter(Boolean)) {
    const probe = spawnSync(candidate, ['-c', 'import sys; print(sys.version_info >= (3, 10))'], {encoding: 'utf8'});
    if (probe.status === 0 && probe.stdout.trim() === 'True') return candidate;
  }
  console.error('build-tools: no Python 3.10 or later found. Install one, or point PLAN_TOOLS_PYTHON at it.');
  process.exit(1);
}

/** The tool's own sources, its spec and its requirements, sorted: what a build is made from. */
function sources(dir) {
  const found = [];
  const walk = (at) => {
    for (const entry of readdirSync(at).sort()) {
      // The regression set is not part of the tool, nor its work folders: changing a case rebuilds nothing.
      if (entry === '__pycache__' || entry === 'regress') continue;
      const path = join(at, entry);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.(py|spec|txt)$/.test(entry)) found.push(path);
    }
  };
  walk(dir);
  return found;
}

function buildTool(tool, force) {
  const out = join(ROOT, 'build', tool.name);
  const python = venvPython(tool.venv);
  const steps = (tool.steps ?? []).filter((dir) => existsSync(dir));
  const env = {...process.env, FLOORPLAN_STEPS: steps.join(delimiter)};
  const exe = join(out, tool.name, isWindows ? `${tool.name}.exe` : tool.name);
  const stamp = join(out, 'stamp.txt');
  /** What the frozen tool is made of, for build/third-party-notices.mjs. */
  const notices = join(out, 'notices.json');

  if (!existsSync(python)) {
    console.log(`build-tools: making the ${tool.title}'s build environment in ${tool.venv}`);
    run(systemPython(), ['-m', 'venv', tool.venv]);
  }
  const marker = join(tool.venv, 'requirements.installed');
  const requirements = readFileSync(join(tool.dir, 'requirements.txt'), 'utf8');
  const wanted = requirements + PYINSTALLER;
  if (!existsSync(marker) || readFileSync(marker, 'utf8') !== wanted) {
    run(python, ['-m', 'pip', 'install', '--disable-pip-version-check', '-q', '-r', join(tool.dir, 'requirements.txt'), PYINSTALLER]);
    tool.afterInstall?.(python, requirements);
    writeFileSync(marker, wanted);
  }

  // Change any of it and the tool is built again.
  const hash = createHash('sha256');
  for (const file of sources(tool.dir)) hash.update(relative(tool.dir, file)).update(readFileSync(file));
  for (const dir of steps) for (const file of sources(dir)) hash.update(join(basename(dir), relative(dir, file))).update(readFileSync(file));
  hash.update(PYINSTALLER);
  hash.update(spawnSync(python, ['-c', 'import sys; print(sys.version)'], {encoding: 'utf8'}).stdout || '');
  const print = hash.digest('hex');

  /**
   * Traces every file the freeze in `work` took in back to its package, with
   * that package's licence, into notices.json. Run with any Python: it reads
   * the build environment's package records from where the files came from.
   */
  const writeNotices = (work) => run(python, ['-I', join(LIB, 'build', 'plan-tools-notices.py'), work, notices], {env});

  if (!force && existsSync(exe) && existsSync(stamp) && readFileSync(stamp, 'utf8') === print) {
    if (!existsSync(notices)) {
      // A freeze from before the notices: its work folder still says what went in.
      const work = readdirSync(out).filter((n) => n.startsWith('work')).sort().at(-1);
      if (!work) {
        console.error(`build-tools: the ${tool.title} has no notices and its build record is gone; run with --force`);
        process.exit(1);
      }
      writeNotices(join(out, work));
    }
    console.log(`build-tools: the ${tool.title} is up to date`);
    if (tool.archive) packTool(tool, print);
    return;
  }

  mkdirSync(out, {recursive: true});
  // A fresh work folder each time: a virus scan or the indexer often still holds
  // the last build's files open for a while after it, and PyInstaller fails on
  // any it cannot delete. The old ones go when they can.
  for (const old of readdirSync(out).filter((n) => n.startsWith('work'))) {
    try {
      rmSync(join(out, old), {recursive: true, force: true});
    } catch {
      // Still held; next time.
    }
  }
  console.log(`build-tools: freezing the ${tool.title}`);
  const work = join(out, `work-${Date.now()}`);
  rmSync(notices, {force: true});
  const spec = readdirSync(tool.dir).find((n) => n.endsWith('.spec'));
  run(python, ['-m', 'PyInstaller', '--noconfirm', '--log-level', 'WARN', '--distpath', out, '--workpath', work, join(tool.dir, spec)], {
    cwd: tool.dir,
    env,
  });

  // It must at least start, load what it bundles and answer.
  const check = spawnSync(exe, ['inspect'], {encoding: 'utf8', env: {...process.env, PYTHONUTF8: '1'}});
  const lines = (check.stdout || '').trim().split(/\r?\n/).filter(Boolean);
  if (check.status !== 0 || !lines.length || JSON.parse(lines.at(-1)).event !== 'done') {
    console.error(`build-tools: the frozen ${tool.title} does not answer:\n${check.stdout}\n${check.stderr}`);
    process.exit(1);
  }
  writeNotices(work);
  writeFileSync(stamp, print);
  console.log(`build-tools: built ${exe}`);
  if (tool.archive) packTool(tool, print);
}

const force = process.argv.includes('--force');
const named = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));
const unknown = named.filter((name) => !TOOLS.some((tool) => tool.name === name));
if (unknown.length) {
  console.error(`build-tools: no tool called ${unknown.join(', ')}; there are ${TOOLS.map((tool) => tool.name).join(' and ')}`);
  process.exit(1);
}
for (const tool of TOOLS.filter((entry) => named.length === 0 || named.includes(entry.name))) buildTool(tool, force);
