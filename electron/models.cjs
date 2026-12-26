/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * 3D models made from product photos, by the model tool
 * (blok-core's python/model-from-photo), in the main process.
 *
 * The tool runs frozen, as the installer ships it (resources/model-tools.tar,
 * unpacked on first use: see shippedTool), or
 * from its sources in a dev build, in the Python environment
 * blok-core's build/build-tools.mjs makes for it. A program run from the app's
 * sources with neither (a local service, as BLOK.AI's for its Chrome app, loads
 * this file with a stand-in for Electron) uses the tool the installed app has
 * unpacked on this machine (unpackedTool). It reconstructs with TripoSR, whose
 * weights, about 1.7 GB, are fetched from Hugging Face the first time and kept
 * per machine, under %LOCALAPPDATA%\<the app's data folder>\models (or the
 * folder of an earlier name of the app they were fetched into), not in the data
 * folder, which roams.
 *
 * The page names a product photo's cut-out in the media folder and the
 * piece's width and depth; the model is written beside it, as
 * "<photo>-model-<time>.glb". One job runs at a time, a fetch or a model.
 */

'use strict';

const {app} = require('electron');
const {spawn, spawnSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const {machineFolder} = require('./dataFolder.cjs');

/** What the page may name: a cut-out the app made, in the media folder. */
const CUTOUT_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,100}-cutout\.png$/;
const WEIGHT_FILES = ['config.yaml', 'model.ckpt', path.join('dino', 'config.json'), path.join('dino', 'preprocessor_config.json')];
/** Roughly what a first fetch downloads, for the page to say before it starts. */
const DOWNLOAD_BYTES = 1_680_000_000;

function weightsDir() {
  return process.platform === 'win32'
    ? path.join(machineFolder(process.env.LOCALAPPDATA || app.getPath('userData')), 'models', 'TripoSR')
    : path.join(app.getPath('userData'), 'models', 'TripoSR');
}

function weightsReady() {
  return WEIGHT_FILES.every((name) => fs.existsSync(path.join(weightsDir(), name)));
}

function sourceCommand() {
  const python = process.platform === 'win32'
    ? path.join(machineFolder(process.env.LOCALAPPDATA || ''), 'model-build', 'Scripts', 'python.exe')
    : path.join(machineFolder(path.join(process.env.HOME || '', '.cache')), 'model-build', 'bin', 'python');
  return {command: python, args: ['-I', '-X', 'utf8', path.join(__dirname, '..', 'python', 'model-from-photo', 'model.py')]};
}

const EXE = process.platform === 'win32' ? 'model-tools.exe' : 'model-tools';

/**
 * The installed app's tool, as the installer ships it: one archive,
 * resources/model-tools.tar, with its fingerprint in model-tools.version. Its
 * 4,800 files written one by one made every install and upgrade crawl, so it is
 * unpacked once instead, on first use, into a folder of its own per machine:
 * %LOCALAPPDATA%\<the app's data folder>\model-tools\<fingerprint>, beside the weights. An
 * upgrade that brings the same tool finds it there and unpacks nothing.
 */
function shippedTool() {
  const archive = path.join(process.resourcesPath, 'model-tools.tar');
  let version = '';
  try {
    version = fs.readFileSync(path.join(process.resourcesPath, 'model-tools.version'), 'utf8').trim().slice(0, 16);
  } catch {
    // No fingerprint: an archive without one is not this build's.
  }
  const base = toolsBase();
  const dir = path.join(base, version || 'unversioned');
  return {archive, version, base, dir, command: path.join(dir, 'model-tools', EXE)};
}

/** The folder the installed app unpacks its tool into, one folder per fingerprint. */
function toolsBase() {
  return process.platform === 'win32'
    ? path.join(machineFolder(process.env.LOCALAPPDATA || app.getPath('userData')), 'model-tools')
    : path.join(app.getPath('userData'), 'model-tools');
}

/**
 * The tool the installed app unpacked on this machine, the newest if there are several; null where it has unpacked none.
 * A program run from the app's sources (a dev build, or a local service such as BLOK.AI's for its Chrome app) makes its
 * models with it where it has neither a dev environment nor a tool of its own build.
 */
function unpackedTool() {
  const base = toolsBase();
  let names = [];
  try {
    names = fs.readdirSync(base);
  } catch {
    return null;
  }
  const found = names
    // A folder still being unpacked (unpackTool's .part-<pid>) is not a tool yet.
    .filter((name) => !name.includes('.part-'))
    .map((name) => path.join(base, name, 'model-tools', EXE))
    .filter((command) => fs.existsSync(command))
    .map((command) => ({command, at: fs.statSync(command).mtimeMs}))
    .sort((a, b) => b.at - a.at);
  return found[0]?.command ?? null;
}

/** The system's own tar: Windows has had one since 2018; Git's, which may come first on PATH, misreads drive letters. */
const TAR = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';

/**
 * Unpacks the shipped tool if it is not unpacked yet: into a folder beside its
 * own, renamed into place when whole, so a run cut short leaves nothing half
 * there. Then the other versions' folders go, as their builds are gone.
 */
async function unpackTool(kind, onEvent) {
  const tool = shippedTool();
  if (fs.existsSync(tool.command)) return tool.command;
  if (!fs.existsSync(tool.archive)) throw new Error('The 3D model tool is not installed with this copy of the app.');
  onEvent?.({kind, event: 'step', step: 'unpack'});
  const part = `${tool.dir}.part-${process.pid}`;
  fs.rmSync(part, {recursive: true, force: true});
  fs.mkdirSync(part, {recursive: true});
  await new Promise((resolve, reject) => {
    const child = spawn(TAR, ['-xf', tool.archive, '-C', part], {windowsHide: true, stdio: ['ignore', 'ignore', 'pipe']});
    let stderr = '';
    child.stderr.on('data', (chunk) => (stderr = (stderr + chunk).slice(-2000)));
    child.on('error', (error) => reject(new Error(`The 3D model tool could not be unpacked: ${error.message}`)));
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`The 3D model tool could not be unpacked${stderr.trim() ? `: ${stderr.trim()}` : '.'}`))));
  }).catch((error) => {
    fs.rmSync(part, {recursive: true, force: true});
    throw error;
  });
  fs.rmSync(tool.dir, {recursive: true, force: true});
  fs.renameSync(part, tool.dir);
  for (const other of fs.readdirSync(tool.base)) {
    if (other === path.basename(tool.dir)) continue;
    try {
      fs.rmSync(path.join(tool.base, other), {recursive: true, force: true});
    } catch {
      // Still in use, or another copy of the app unpacking: next time.
    }
  }
  onEvent?.({kind, event: 'log', step: 'unpack', message: 'Unpacked the 3D model tool'});
  return tool.command;
}

/**
 * How to run the tool here: frozen when installed, from its sources when there
 * is a dev environment for them. `packed` says the installed tool is still to
 * be unpacked before it can run.
 */
function toolCommand() {
  const identity = require('./identity.cjs');
  const override = identity.hasAppIdentity() ? identity.env('MODEL_TOOLS') : undefined;
  if (override === 'source') return sourceCommand();
  if (override) return {command: override, args: []};
  if (app.isPackaged) {
    const tool = shippedTool();
    return {command: tool.command, args: [], packed: !fs.existsSync(tool.command) && fs.existsSync(tool.archive)};
  }
  const source = sourceCommand();
  if (fs.existsSync(source.command)) return source;
  const paths = require('./paths.cjs');
  const built = path.join(paths.hasAppPaths() ? paths.appDir() : path.join(__dirname, '..'), 'build', 'model-tools', 'model-tools', EXE);
  if (fs.existsSync(built)) return {command: built, args: []};
  // Neither: the installed app's own tool, where it has unpacked one here; else the build's, which status says is missing.
  return {command: unpackedTool() ?? built, args: []};
}

/** The one job running, if any: its process and what it is. */
let current = null;
/** The unpacking under way, if any, which every job waits for. */
let unpacking = null;

async function runTool(kind, args, onEvent) {
  const tool = toolCommand();
  if (tool.packed) {
    unpacking ??= unpackTool(kind, onEvent).finally(() => {
      unpacking = null;
    });
    await unpacking;
  }
  const {command, args: lead} = tool;
  if (!fs.existsSync(command)) {
    throw new Error('The 3D model tool is not installed with this copy of the app.');
  }
  if (current) throw new Error('Another model is being made; it can wait its turn.');
  return new Promise((resolve, reject) => {
    const child = spawn(command, [...lead, ...args], {
      windowsHide: true,
      env: {...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8', HF_HUB_DISABLE_TELEMETRY: '1'},
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    current = {child, kind};
    let done = null;
    let failure = null;
    let stderr = '';
    readline.createInterface({input: child.stdout}).on('line', (line) => {
      let event;
      try {
        event = JSON.parse(line);
      } catch {
        return; // a stray print, not part of the report
      }
      if (event.event === 'done') done = event;
      else if (event.event === 'error') failure = event;
      onEvent?.({kind, ...event});
    });
    child.stderr.on('data', (chunk) => {
      stderr = (stderr + chunk.toString('utf8')).slice(-4000);
    });
    child.on('error', (error) => {
      current = null;
      reject(new Error(`The 3D model tool could not be started: ${error.message}`));
    });
    child.on('close', (code, signal) => {
      current = null;
      if (done && code === 0) resolve(done);
      else if (signal || child.killedByUs) reject(Object.assign(new Error('Stopped.'), {stopped: true}));
      else if (failure) reject(new Error(failure.message));
      else reject(new Error(`The 3D model tool stopped unexpectedly${stderr.trim() ? `: ${stderr.trim().split(/\r?\n/).at(-1)}` : '.'}`));
    });
  });
}

/** Whether models can be made here, and whether the weights are on this machine yet. */
function status() {
  const {command, packed} = toolCommand();
  return {
    // Still packed counts: it is unpacked when first needed.
    tool: Boolean(packed) || fs.existsSync(command),
    weights: weightsReady(),
    download: DOWNLOAD_BYTES,
    busy: current?.kind ?? null,
  };
}

/** Fetches the weights; a no-op when they are already here. */
async function fetchWeights(onEvent) {
  if (weightsReady()) return {weights: true};
  await runTool('fetch', ['fetch', '--weights', weightsDir()], onEvent);
  return {weights: weightsReady()};
}

/** How a model is drawn: simplified to straight lines and flat colours, or TripoSR's own surface. */
const STYLES = ['outline', 'reconstruction'];
/** What kind of thing it is, for the simplifying: a case, a box, a round thing, or anything else. */
const FORMS = ['general', 'case', 'box', 'round'];

/**
 * Makes a model from a cut-out in the media folder, for a piece this wide and
 * deep, fetching the weights first if they are not here. Resolves with the
 * model's file name in the media folder, its style, which making of that
 * style it is, and whether it came out clean enough to show.
 */
async function make({cutout, width, depth, form = 'general', style = 'outline', mediaDir}, onEvent) {
  const name = String(cutout ?? '');
  if (!CUTOUT_NAME.test(name)) throw new Error('That is not a cut-out the app made.');
  const w = Number(width);
  const d = Number(depth);
  if (!(w > 0 && w < 50 && d > 0 && d < 50)) throw new Error('The piece needs a width and depth to fit its model to.');
  if (!STYLES.includes(style)) throw new Error('That is not a style models are made in.');
  if (!FORMS.includes(form)) throw new Error('That is not a kind of thing models are made of.');
  const input = path.join(mediaDir, name);
  if (!fs.existsSync(input)) throw new Error('The cut-out is missing from the media folder.');
  await fetchWeights(onEvent);
  // A name of its own each time: a model made again must not be taken for
  // the old one the page has loaded. The old file stays, as other projects
  // may show it.
  const file = name.replace(/-cutout\.png$/, `-model-${Date.now().toString(36)}.glb`);
  const done = await runTool(
    'make',
    ['make', '--weights', weightsDir(), '--input', input, '--output', path.join(mediaDir, file), '--width', String(w), '--depth', String(d), '--style', style, '--form', form],
    onEvent,
  );
  return {file, style, confident: done.confident !== false, version: Number.isInteger(done.version) ? done.version : null};
}

/** Stops the job running, if any. */
function cancel() {
  const child = current?.child;
  if (!child || child.exitCode !== null) return;
  child.killedByUs = true;
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], {windowsHide: true});
  else child.kill('SIGKILL');
}

module.exports = {status, fetchWeights, make, cancel, weightsDir, unpackedTool};
