/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Blender, which the app's still pictures are rendered with (render.py): the
 * visualiser's 3D picture, the base of an AI render, the walkthrough's
 * picture of where you stand. It is a program of its own, run as one, so it
 * is not shipped with the app: an existing copy is used, the one chosen in
 * the app, else one found on this machine (a portable copy another of the
 * user's apps fetched, or one installed in Program Files); failing those,
 * the app fetches Blender 4.5 LTS from download.blender.org once, checks it
 * against the checksum Blender publishes, and unpacks it with the system's
 * own tar into the app's machine folder (%LOCALAPPDATA%\<its data folder>\blender), where app updates leave it.
 *
 * It also loads and works in plain Node, with no Electron (a local service, a spec): Electron's app and net are taken
 * only when needed. There the data folder is <PREFIX>_DATA_FOLDER (BLOKAI_DATA_FOLDER) when set, else
 * %APPDATA%\<its data folder>; <PREFIX>_BLENDER (BLOKAI_BLENDER), a path to a blender.exe, is the first copy looked for
 * among those found; and the download is made with Node's own fetch (a local service sets Blender up for a browser's
 * page, as the desktop app does for its window), refused with a plain message only in a Node that has none.
 *
 * A render job is a folder: scene.json, the pieces' models and the room's
 * textures beside it, and render.py, copied out of the app's archive for
 * Blender to read. Blender writes its pictures into the same folder. One job
 * runs at a time; it can be stopped, a picture's and the install's download alike.
 */

'use strict';

const crypto = require('node:crypto');
const {spawn, spawnSync} = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');
const {folderName, machineFolder} = require('../dataFolder.cjs');
const {env, envPrefixes, hasAppIdentity} = require('../identity.cjs');

/**
 * Electron's app and net, when this runs in the desktop app's main process; null in plain Node (a local service,
 * a spec), where `electron` is missing or is only the npm package's path to the program. Taken when needed, never
 * as the module loads, so everything here but the download works without it.
 */
function electron() {
  try {
    const loaded = require('electron');
    return loaded && typeof loaded === 'object' && loaded.app ? loaded : null;
  } catch {
    return null;
  }
}

const VERSION = '4.5.15';
const SERIES = '4.5';
const ZIP = `blender-${VERSION}-windows-x64.zip`;
const URL_BASE = `https://download.blender.org/release/Blender${SERIES}`;
/** What the download is, for the page to say before it starts. */
const DOWNLOAD_BYTES = 398_649_826;

/** The system's own tar: Windows has had one since 2018; Git's, which may come first on PATH, misreads drive letters. */
const TAR = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';

/** An environment setting of the app's (BLOKAI_BLENDER, by its identity's prefix), quotes and blanks off; undefined when none or no identity. */
function setting(name) {
  const value = hasAppIdentity() ? env(name) : undefined;
  return value ? value.trim().replace(/^"(.*)"$/, '$1').trim() || undefined : undefined;
}

/**
 * The app's data folder, where its choice of Blender is kept: <PREFIX>_DATA_FOLDER (BLOKAI_DATA_FOLDER) when that
 * is set; else Electron's userData, in the desktop app; else, in plain Node, %APPDATA%\<its data folder>, the
 * folder the desktop app's userData is.
 */
function dataFolder() {
  const set = setting('DATA_FOLDER');
  if (set) return path.resolve(set);
  const desktop = electron();
  if (desktop) return desktop.app.getPath('userData');
  return path.join(process.env.APPDATA || path.join(os.homedir(), '.config'), folderName());
}

// The machine's own folder is %LOCALAPPDATA%'s (where the desktop app fetched Blender to), the data folder only where that is unset.
const base = () => path.join(machineFolder(process.env.LOCALAPPDATA || dataFolder()), 'blender');
const ownCopy = () => path.join(base(), `blender-${VERSION}-windows-x64`, 'blender.exe');
const choiceFile = () => path.join(dataFolder(), 'blender.json');

/** Why the download is not made here, for a caller with neither Electron nor a fetch of Node's own. */
const desktopOnly = () =>
  `Blender is not set up on this machine, and this program cannot fetch it: set it up in the desktop app (Settings, Blender), or point ${hasAppIdentity() ? `${envPrefixes()[0]}_BLENDER` : 'BLENDER'} at a blender.exe (4.2 or newer).`;

/** What the download is fetched with: Electron's net in the desktop app, else Node's own fetch (a local service). */
function netOf() {
  const net = electron()?.net;
  if (net) return net;
  if (typeof globalThis.fetch === 'function') return {fetch: (url, init) => globalThis.fetch(url, init)};
  throw new Error(desktopOnly());
}

/** The copy chosen in the app, if one was. */
function chosen() {
  try {
    const file = JSON.parse(fs.readFileSync(choiceFile(), 'utf8')).path;
    return typeof file === 'string' && file ? file : null;
  } catch {
    return null;
  }
}

/** Copies of Blender already on this machine: the one <PREFIX>_BLENDER names (BLOKAI_BLENDER), another app's portable one, an installed one. */
function found() {
  const out = [];
  const named = setting('BLENDER');
  if (named && fs.existsSync(named)) out.push(path.resolve(named));
  const portable = path.join(process.env.LOCALAPPDATA || '', 'BrickBudgetArt', 'blender');
  for (const root of [portable, path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Blender Foundation')]) {
    let names;
    try {
      names = fs.readdirSync(root);
    } catch {
      continue;
    }
    for (const name of names.sort().reverse()) {
      const exe = path.join(root, name, 'blender.exe');
      if (fs.existsSync(exe)) out.push(exe);
    }
  }
  return out;
}

/** The Blender version a program is, by asking it; null for one that is not Blender or does not start. */
function versionOf(exe) {
  if (!exe || !fs.existsSync(exe)) return null;
  const run = spawnSync(exe, ['-b', '--factory-startup', '--version'], {encoding: 'utf8', windowsHide: true, timeout: 60_000});
  const match = /Blender (\d+)\.(\d+)\.(\d+)/.exec(run.stdout || '');
  return match ? {text: `${match[1]}.${match[2]}.${match[3]}`, major: Number(match[1]), minor: Number(match[2])} : null;
}

/** A version render.py is written for: 4.2 LTS to 4.x, whose Cycles and glTF importer it uses. */
const usable = (version) => Boolean(version && version.major === 4 && version.minor >= 2);

let located = null;

/** The Blender to render with, and where it came from; null when there is none yet. */
function locate(fresh = false) {
  if (located && !fresh && fs.existsSync(located.path)) return located;
  located = null;
  for (const [source, exe] of [['chosen', chosen()], ['own', ownCopy()], ...found().map((exe) => ['found', exe])]) {
    const version = exe ? versionOf(exe) : null;
    if (usable(version)) {
      located = {path: exe, version: version.text, source};
      break;
    }
  }
  return located;
}

let current = null;

function status() {
  const at = locate();
  return {ready: Boolean(at), path: at?.path ?? null, version: at?.version ?? null, source: at?.source ?? null, fetches: VERSION, download: DOWNLOAD_BYTES, busy: current?.kind ?? null};
}

/** Uses the Blender at this path, if it is one render.py can work with. */
function choose(exe) {
  const version = versionOf(exe);
  if (!usable(version)) throw new Error(version ? `Blender ${version.text} is not one the app can render with: 4.2 to 4.x are.` : 'That is not a Blender program.');
  fs.mkdirSync(path.dirname(choiceFile()), {recursive: true});
  fs.writeFileSync(choiceFile(), JSON.stringify({path: exe}, null, 2));
  return {...locate(true), ...status()};
}

/** What a stop ends an install or a picture with: `stopped` is true, the message is 'Stopped.' (the page and the service read either). */
const stoppedError = () => Object.assign(new Error('Stopped.'), {stopped: true});

/**
 * The download, resumed where a part of it is already here, reporting as it goes. The signal cuts it short (the
 * request, and the read of the body): what is written stays in the .part file, so the next install resumes from it.
 */
async function download(target, onEvent, signal) {
  const part = `${target}.part`;
  const have = fs.existsSync(part) ? fs.statSync(part).size : 0;
  const response = await netOf().fetch(`${URL_BASE}/${ZIP}`, {headers: have ? {Range: `bytes=${have}-`} : {}, signal});
  if (!response.ok && response.status !== 206) throw new Error(`download.blender.org answered ${response.status}.`);
  const resumed = response.status === 206;
  const total = Number(response.headers.get('content-length') || 0) + (resumed ? have : 0) || DOWNLOAD_BYTES;
  const reader = response.body.getReader();
  // A read waiting for the next bytes ends at once with the stop, whatever the fetch in use does with its signal.
  const cancel = () => void reader.cancel().catch(() => {});
  signal.addEventListener('abort', cancel, {once: true});
  const out = fs.createWriteStream(part, {flags: resumed ? 'a' : 'w'});
  let done = resumed ? have : 0;
  let shown = 0;
  try {
    if (signal.aborted) cancel();
    for (;;) {
      const {value, done: end} = await reader.read();
      if (signal.aborted) throw stoppedError();
      if (end) break;
      if (!out.write(Buffer.from(value))) await new Promise((resolve) => out.once('drain', resolve));
      done += value.length;
      if (done - shown > 4_000_000) {
        shown = done;
        onEvent?.({event: 'progress', step: 'download', done, total});
      }
    }
  } finally {
    signal.removeEventListener('abort', cancel);
    await new Promise((resolve) => out.end(resolve));
  }
  fs.renameSync(part, target);
}

/** The checksum Blender publishes for the download, from its .sha256 list. */
async function publishedChecksum(signal) {
  const response = await netOf().fetch(`${URL_BASE}/blender-${VERSION}.sha256`, {signal});
  if (!response.ok) throw new Error(`The checksum list could not be read: download.blender.org answered ${response.status}.`);
  const line = (await response.text()).split('\n').find((each) => each.trim().endsWith(ZIP));
  const sum = line?.trim().split(/\s+/)[0];
  if (!/^[0-9a-f]{64}$/i.test(sum || '')) throw new Error(`The checksum list has no line for ${ZIP}.`);
  return sum.toLowerCase();
}

/** The download's checksum; a stop ends the read (with the stream's abort error: install turns that into its stop). */
function checksumOf(file, signal) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    fs.createReadStream(file, {signal}).on('data', (chunk) => hash.update(chunk)).on('error', reject).on('end', () => resolve(hash.digest('hex')));
  });
}

/**
 * Fetches Blender 4.5 LTS once, checks it, and unpacks it into a folder of its
 * own per machine; a no-op when a usable Blender is here already. The zip is
 * kept until the copy is whole, so a run cut short resumes.
 *
 * stop() ends it, and so does the signal of `{signal}`, a caller's own: the download (the request and the read of it),
 * the checksum list, the check and the unpacking. It then rejects with an error whose `stopped` is true and whose message
 * is 'Stopped.', as a stopped picture's. The .part file of a download stopped is kept, so the next install resumes.
 */
async function install(onEvent, {signal: caller} = {}) {
  const at = locate(true);
  if (at) return status();
  // Refused before anything is made or fetched: with neither Electron nor Node's fetch there is no download to make.
  netOf();
  if (current) throw new Error('Blender is busy; it can wait its turn.');
  if (caller?.aborted) throw stoppedError();
  const control = new AbortController();
  const {signal} = control;
  // The caller's own signal stops it too; no AbortSignal.any, which an older Electron's Node has not.
  const follow = () => control.abort();
  caller?.addEventListener('abort', follow, {once: true});
  current = {kind: 'install', abort: control};
  let unpacking = null;
  try {
    fs.mkdirSync(base(), {recursive: true});
    const zip = path.join(base(), ZIP);
    if (!fs.existsSync(zip)) await download(zip, onEvent, signal);
    if (signal.aborted) throw stoppedError();
    onEvent?.({event: 'step', step: 'check'});
    const [want, got] = await Promise.all([publishedChecksum(signal), checksumOf(zip, signal)]);
    if (want !== got) {
      fs.rmSync(zip, {force: true});
      throw new Error('The download did not match the checksum Blender publishes, and was thrown away. Try again.');
    }
    if (signal.aborted) throw stoppedError();
    onEvent?.({event: 'step', step: 'unpack'});
    const part = path.join(base(), `unpack-${process.pid}`);
    unpacking = part;
    fs.rmSync(part, {recursive: true, force: true});
    fs.mkdirSync(part, {recursive: true});
    await new Promise((resolve, reject) => {
      const child = spawn(TAR, ['-xf', zip, '-C', part], {windowsHide: true, stdio: ['ignore', 'ignore', 'pipe']});
      let stderr = '';
      // A stop ends the unpacking; the copy that is here is not touched until it has been unpacked whole.
      const kill = () => child.kill();
      signal.addEventListener('abort', kill, {once: true});
      child.stderr.on('data', (chunk) => (stderr = (stderr + chunk).slice(-2000)));
      child.on('error', (error) => {
        signal.removeEventListener('abort', kill);
        reject(new Error(`Blender could not be unpacked: ${error.message}`));
      });
      child.on('close', (code) => {
        signal.removeEventListener('abort', kill);
        if (code === 0) resolve();
        else reject(new Error(`Blender could not be unpacked${stderr.trim() ? `: ${stderr.trim()}` : '.'}`));
      });
      if (signal.aborted) kill();
    });
    const folder = path.dirname(ownCopy());
    fs.rmSync(folder, {recursive: true, force: true});
    fs.renameSync(path.join(part, path.basename(folder)), folder);
    fs.rmSync(part, {recursive: true, force: true});
    unpacking = null;
    fs.rmSync(zip, {force: true});
    onEvent?.({event: 'log', message: `Blender ${VERSION} is ready.`});
  } catch (error) {
    // Whatever a stop broke off (a fetch's abort error, a read's, a killed tar's exit) is the stop itself.
    if (signal.aborted && !error?.stopped) throw Object.assign(stoppedError(), {cause: error});
    throw error;
  } finally {
    caller?.removeEventListener('abort', follow);
    // What an unpacking that did not finish left (a stop's, or tar's own failure) is no use to the next one, which makes its
    // own folder afresh. Its removal is best effort: where it fails (EBUSY or EPERM, a virus scanner holding the files) the folder
    // is left, and neither the install's own error nor the lock is touched: `current` is cleared last, after the removal is over.
    try {
      if (unpacking) fs.rmSync(unpacking, {recursive: true, force: true});
    } catch {
      // Left for the next install.
    } finally {
      current = null;
    }
  }
  locate(true);
  return status();
}

/**
 * The scripts a job is rendered by, and what each takes with it into the job's folder: the library's render.py
 * (a view of a project), and those an app registers (registerScript), each with the files beside it it imports
 * (addScriptHelper: an app's plants.py for render.py, say). By file name; each file by its full path.
 */
const SCRIPTS = new Map([['render.py', [path.join(__dirname, 'render.py')]]]);

/** A script a job can be rendered by: its name, the file itself and the files it imports, each a full path. */
function registerScript(name, {file, helpers = []}) {
  if (!/^[A-Za-z0-9_-]+\.py$/.test(String(name))) throw new Error(`${name} is not a script's name.`);
  if (SCRIPTS.has(name)) throw new Error(`A script ${name} is registered already.`);
  if (path.basename(file) !== name) throw new Error(`The script ${name} is the file ${name}, not ${path.basename(file)}.`);
  SCRIPTS.set(name, [path.resolve(file), ...helpers.map((helper) => path.resolve(helper))]);
}

/** A file a script imports, copied beside it into each job: render.py looks for plants.py, and does without it. */
function addScriptHelper(name, file) {
  if (!SCRIPTS.has(name)) throw new Error(`There is no script ${name}.`);
  const files = SCRIPTS.get(name);
  if (!files.some((other) => path.basename(other) === path.basename(file))) files.push(path.resolve(file));
}

/** The files a script takes into a job's folder, the script first. */
const scriptFiles = (name) => [...(SCRIPTS.get(name) ?? [])];

/**
 * Renders a job folder: scene.json and what it names beside it (site.json, for site.py). `passes` are
 * the pictures to make (full, index, base, items, shadows); resolves with the
 * files made. Cycles' sample counts come through as progress.
 */
function render(dir, {samples = 96, passes = ['full'], kind = 'render', script = 'render.py'} = {}, onEvent) {
  const at = locate();
  if (!at) return Promise.reject(new Error('Blender is not set up yet.'));
  if (current) return Promise.reject(new Error('Blender is busy with another picture; it can wait its turn.'));
  // A project's view (render.py, with what the app adds to it), or a script the app registered (a site's, say).
  if (!SCRIPTS.has(script)) return Promise.reject(new Error(`There is no script ${script}.`));
  for (const file of SCRIPTS.get(script)) fs.copyFileSync(file, path.join(dir, path.basename(file)));
  return new Promise((resolve, reject) => {
    const child = spawn(at.path, ['-b', '--factory-startup', '--python', path.join(dir, script), '--', dir, String(samples), passes.join(',')], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    current = {kind, child};
    const made = [];
    let stderr = '';
    let pass = 0;
    readline.createInterface({input: child.stdout}).on('line', (line) => {
      const sample = /Sample (\d+)\/(\d+)/.exec(line);
      if (sample) onEvent?.({event: 'progress', step: passes[pass] ?? 'render', pass, passes: passes.length, done: Number(sample[1]), total: Number(sample[2])});
      const wrote = /^rendered (\S+)/.exec(line);
      if (wrote) {
        made.push(wrote[1]);
        pass += 1;
        onEvent?.({event: 'log', message: `Rendered ${wrote[1]}`});
      }
    });
    child.stderr.on('data', (chunk) => (stderr = (stderr + chunk.toString('utf8')).slice(-4000)));
    child.on('error', (error) => {
      current = null;
      reject(new Error(`Blender could not be started: ${error.message}`));
    });
    child.on('close', (code) => {
      current = null;
      if (child.stoppedByUs) reject(stoppedError());
      else if (code === 0 && made.length) resolve({files: made});
      else reject(new Error(`Blender stopped${stderr.trim() ? `: ${stderr.trim().split(/\r?\n/).filter(Boolean).at(-1)}` : ' without a picture.'}`));
    });
  });
}

/**
 * Stops what Blender is doing: the picture being rendered (its program is killed), or the install (the download, the
 * check or the unpacking is cut short, a download's .part file kept to resume). True when there was something to stop.
 */
function stop() {
  if (current?.abort) {
    current.abort.abort();
    return true;
  }
  if (!current?.child) return false;
  current.child.stoppedByUs = true;
  current.child.kill();
  return true;
}

module.exports = {status, choose, install, render, stop, locate, registerScript, addScriptHelper, scriptFiles, VERSION};
