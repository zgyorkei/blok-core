/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The Blender module (electron/blender/index.cjs) run in a plain Node process with no Electron, for
 * blenderPlain.test.ts: `require('electron')` throws here, as it does where the module is not in a desktop app
 * (a local service). Prints one line of JSON, what each step found; the spec reads it.
 *
 *   node blenderPlain.fixture.cjs <root>
 *
 * The folders the module looks in (LOCALAPPDATA, APPDATA, ProgramFiles) are set by the spec to folders under
 * <root>, so nothing of the machine's own is read or written. A program that answers `--version` is faked at
 * child_process, since no real Blender is wanted: the module's version check asks the program itself.
 */

'use strict';

const childProcess = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');

const root = process.argv[2];
const FAKE = path.join(root, 'fake', 'blender.exe');
const OLD = path.join(root, 'fake-old', 'blender.exe');

// No Electron: the require fails the way it does where no electron package is installed.
const load = Module._load;
Module._load = function noElectron(request, parent, isMain) {
  if (request === 'electron') throw Object.assign(new Error("Cannot find module 'electron'"), {code: 'MODULE_NOT_FOUND'});
  return load.call(this, request, parent, isMain);
};

// A fake Blender answers the version check; every other program is really run.
const real = childProcess.spawnSync;
childProcess.spawnSync = (exe, args, options) => {
  if (exe === FAKE) return {status: 0, stdout: 'Blender 4.5.15\n', stderr: ''};
  if (exe === OLD) return {status: 0, stdout: 'Blender 3.6.0\n', stderr: ''};
  return real(exe, args, options);
};

for (const file of [FAKE, OLD]) {
  fs.mkdirSync(path.dirname(file), {recursive: true});
  fs.writeFileSync(file, 'not a program, the version check is faked');
}

const {registerAppIdentity} = require('../../electron/identity.cjs');
registerAppIdentity({name: 'BLOK.AI', appId: 'com.blokai.app', dataFolder: 'blok-ai', title: 'BLOK.AI', mcpName: 'blok-ai', envPrefix: 'BLOKAI'});
const blender = require('../../electron/blender/index.cjs');

/** The message of what a call throws, or of what a promise rejects with; a marker when it does not. */
const refusal = async (act) => {
  try {
    await act();
    return 'it did not refuse';
  } catch (error) {
    return error.message;
  }
};
const clearEnv = () => {
  delete process.env.BLOKAI_BLENDER;
  delete process.env.BLOKAI_DATA_FOLDER;
};
/** What the module says it has, looked for afresh. */
const now = () => {
  blender.locate(true);
  const {ready, path: at, version, source, busy} = blender.status();
  return {ready, path: at, version, source, busy};
};
const exists = (...parts) => fs.existsSync(path.join(root, ...parts));

const BLENDER_FOLDER = path.join(root, 'local', 'blok-ai', 'blender');
const ZIP = path.join(BLENDER_FOLDER, `blender-${blender.VERSION}-windows-x64.zip`);
const CHUNK = 5_000_000;
const TAIL = 1000;
const abortError = () => Object.assign(new Error('This operation was aborted'), {name: 'AbortError'});
/** The sha256 list's text for bytes the stub serves as the zip. */
const listOf = (bytes) => `${crypto.createHash('sha256').update(bytes).digest('hex')}  blender-${blender.VERSION}-windows-x64.zip\n`;
/** A response of the stub: the body is a stream of the chunks, then, if `hang`, it waits for the next bytes for ever (a cancel ends it). */
const answer = (status, chunks, {hang = false} = {}) => {
  let sent = 0;
  const body = new ReadableStream({
    pull(controller) {
      if (sent < chunks.length) controller.enqueue(chunks[sent++]);
      else if (!hang) controller.close();
      else return new Promise(() => {});
    },
  });
  const length = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  return {ok: status < 300, status, headers: new Map([['content-length', String(length)]]), body};
};
/** What a stub's request is waiting on: it fails as fetch does when its signal aborts, and never answers otherwise. */
const waiting = (init) =>
  new Promise((_resolve, reject) => {
    if (init?.signal?.aborted) reject(abortError());
    else init?.signal?.addEventListener('abort', () => reject(abortError()), {once: true});
  });
/** What an install that is stopped rejects with, whichever way it was stopped. */
const stoppedWith = async (act) => {
  try {
    await act();
    return {stopped: false, message: 'it did not reject'};
  } catch (error) {
    return {stopped: error.stopped === true, message: error.message};
  }
};
const leftovers = () => ({
  zip: fs.existsSync(ZIP),
  part: fs.existsSync(`${ZIP}.part`),
  partBytes: fs.existsSync(`${ZIP}.part`) ? fs.statSync(`${ZIP}.part`).size : 0,
  unpack: fs.existsSync(BLENDER_FOLDER) && fs.readdirSync(BLENDER_FOLDER).some((name) => name.startsWith('unpack-')),
});
const clean = () => fs.rmSync(BLENDER_FOLDER, {recursive: true, force: true});

/** What a render of an empty job says where Blender is the fake one (BLOKAI_BLENDER): it cannot be started, and must not be 'busy'. */
async function renderRefusal() {
  const dir = path.join(root, 'job');
  fs.mkdirSync(dir, {recursive: true});
  process.env.BLOKAI_BLENDER = FAKE;
  now();
  try {
    return await refusal(() => blender.render(dir));
  } finally {
    clearEnv();
    now();
  }
}

/**
 * The unpack folder cannot be removed (EBUSY, as where a virus scanner holds the files just unpacked): the install's own
 * error, or its Stop, is still what the caller gets, the lock is let go, and a later install and a later render are not
 * refused as busy. The install ends while it unpacks: it fails (tar cannot read the stub's bytes), or is stopped as the
 * unpacking starts (`stopAtUnpack`). The stub's zip is whole and matches the list, so the install gets as far as the unpacking.
 */
async function unpackHeld(stopAtUnpack) {
  const whole = Buffer.concat([Buffer.alloc(CHUNK, 7), Buffer.alloc(TAIL, 9)]);
  clean();
  fs.mkdirSync(BLENDER_FOLDER, {recursive: true});
  fs.writeFileSync(ZIP, whole);
  globalThis.fetch = async () => ({ok: true, status: 200, headers: new Map(), text: async () => listOf(whole)});
  const held = {answer: null};
  let refused = 0;
  const removeFolder = fs.rmSync;
  fs.rmSync = (target, options) => {
    if (path.basename(String(target)).startsWith('unpack-') && fs.existsSync(target)) {
      refused += 1;
      throw Object.assign(new Error(`EBUSY: resource busy or locked, rmdir '${target}'`), {code: 'EBUSY'});
    }
    return removeFolder(target, options);
  };
  const onEvent = stopAtUnpack
    ? (event) => {
        if (event.step === 'unpack' && held.answer === null) held.answer = blender.stop();
      }
    : undefined;
  try {
    held.ended = await stoppedWith(() => blender.install(onEvent));
    held.refused = refused;
    held.busy = now().busy;
    held.left = leftovers();
  } finally {
    fs.rmSync = removeFolder;
  }
  // The folder that was left is the next install's to remove: it makes its own afresh, and is refused by nothing.
  held.later = await stoppedWith(() => blender.install());
  held.laterLeft = leftovers();
  held.render = await renderRefusal();
  clean();
  return held;
}

/**
 * A Stop (BLOK.CORE.BLENDER-INSTALL-STOP) cuts the install short: in the download, before the answer, in the check, from
 * the caller's own signal; the .part file is kept and the next install resumes it. Node's fetch is stood in for.
 */
async function stops(nodeFetch) {
  const stops = {};
  stops.nothingToStop = blender.stop();

  // In the download: the first chunk is written, then Stop comes with the progress; the body is waiting for more bytes.
  const seen = [];
  globalThis.fetch = async (url, init) => {
    seen.push({url: String(url), signal: init?.signal, range: init?.headers?.Range});
    return answer(200, [Buffer.alloc(CHUNK, 7)], {hang: true});
  };
  let stopAnswer = null;
  const events = [];
  stops.inDownload = await stoppedWith(() =>
    blender.install((event) => {
      events.push(event.event === 'progress' ? `${event.step} ${event.done}` : event.event);
      if (event.event === 'progress' && stopAnswer === null) stopAnswer = blender.stop();
    }),
  );
  stops.downloadStopAnswer = stopAnswer;
  stops.downloadEvents = events;
  stops.downloadGotSignal = seen[0]?.signal instanceof AbortSignal && seen[0].signal.aborted;
  stops.afterDownload = {...leftovers(), busy: now().busy, stopAgain: blender.stop()};

  // The next install resumes the part: asked for the rest, the whole checked against the list, and unpacked (a stub's bytes are no zip, so tar refuses).
  const rest = Buffer.alloc(TAIL, 9);
  const whole = Buffer.concat([Buffer.alloc(CHUNK, 7), rest]);
  const asked = [];
  globalThis.fetch = async (url, init) => {
    asked.push({url: String(url), range: init?.headers?.Range, signal: init?.signal instanceof AbortSignal});
    if (String(url).endsWith('.sha256')) return {ok: true, status: 200, headers: new Map(), text: async () => listOf(whole)};
    return answer(206, [rest]);
  };
  stops.resumedWith = await stoppedWith(() => blender.install());
  stops.resumedAsked = asked;
  stops.afterResume = leftovers();
  clean();

  // Before the answer: the request is waiting when Stop comes; nothing is written.
  const early = [];
  globalThis.fetch = (url, init) => {
    early.push(String(url));
    return waiting(init);
  };
  const pending = stoppedWith(() => blender.install());
  stops.earlyStopAnswer = blender.stop();
  stops.beforeAnswer = await pending;
  stops.beforeAnswerLeft = leftovers();
  stops.beforeAnswerAsked = early;
  clean();

  // In the check: the download is here whole; the checksum list is being asked for when Stop comes. The zip is kept.
  fs.mkdirSync(BLENDER_FOLDER, {recursive: true});
  fs.writeFileSync(ZIP, whole);
  const listed = [];
  globalThis.fetch = (url, init) => {
    listed.push({url: String(url), signal: init?.signal instanceof AbortSignal});
    return waiting(init);
  };
  const checking = stoppedWith(() => blender.install());
  stops.checkStopAnswer = blender.stop();
  stops.inCheck = await checking;
  stops.inCheckAsked = listed;
  stops.afterCheck = leftovers();
  clean();

  // A caller's own signal stops it too, and one that is aborted already stops it before anything is asked.
  const own = new AbortController();
  const ownAsked = [];
  globalThis.fetch = async (url) => {
    ownAsked.push(String(url));
    return answer(200, [Buffer.alloc(CHUNK, 7)], {hang: true});
  };
  stops.ownSignal = await stoppedWith(() =>
    blender.install((event) => {
      if (event.event === 'progress') own.abort();
    }, {signal: own.signal}),
  );
  stops.ownSignalLeft = leftovers();
  stops.ownSignalBusy = now().busy;
  clean();
  const gone = new AbortController();
  gone.abort();
  const goneAsked = [];
  globalThis.fetch = (url) => {
    goneAsked.push(String(url));
    return Promise.reject(new Error('it should not be asked'));
  };
  stops.abortedAlready = await stoppedWith(() => blender.install(undefined, {signal: gone.signal}));
  stops.abortedAlreadyAsked = goneAsked;
  stops.abortedAlreadyMade = fs.existsSync(BLENDER_FOLDER);

  // The unpack folder cannot be removed after an install that fails, or is stopped, while unpacking.
  stops.unpackHeld = {failed: await unpackHeld(false), stopped: await unpackHeld(true)};

  globalThis.fetch = nodeFetch;
  clean();
  return stops;
}

async function main() {
  const out = {loaded: typeof blender.status === 'function'};
  clearEnv();
  out.nothing = now();
  // A Node with no fetch of its own: nothing to download with, so nothing is made.
  const nodeFetch = globalThis.fetch;
  delete globalThis.fetch;
  out.installRefusedWith = await refusal(() => blender.install());
  out.installMadeNothing = !exists('local', 'blok-ai');
  // Node's own fetch: the download is asked of download.blender.org (answered 503 here, so nothing is fetched).
  const asked = [];
  globalThis.fetch = async (url) => {
    asked.push(String(url));
    return {ok: false, status: 503, headers: new Map(), body: null};
  };
  out.installFetchedWith = await refusal(() => blender.install());
  out.installAsked = asked;
  out.installLeftNoDownload = !exists('local', 'blok-ai', 'blender', `blender-${blender.VERSION}-windows-x64.zip`) && !exists('local', 'blok-ai', 'blender', `blender-${blender.VERSION}-windows-x64.zip.part`);
  globalThis.fetch = nodeFetch;

  out.stops = await stops(nodeFetch);

  process.env.BLOKAI_BLENDER = FAKE;
  out.named = now();
  process.env.BLOKAI_BLENDER = `"${FAKE}"`;
  out.namedQuoted = now();
  process.env.BLOKAI_BLENDER = path.join(root, 'nowhere', 'blender.exe');
  out.namedMissing = now();
  process.env.BLOKAI_BLENDER = OLD;
  out.namedOld = now();
  process.env.BLOKAI_BLENDER = process.execPath;
  out.namedNotBlender = now();
  clearEnv();
  out.afterUnset = now();

  // The choice is kept in the data folder: BLOKAI_DATA_FOLDER's, else %APPDATA%\blok-ai.
  process.env.BLOKAI_DATA_FOLDER = path.join(root, 'given');
  blender.choose(FAKE);
  out.chosenInGiven = now();
  out.choiceInGiven = exists('given', 'blender.json');
  out.choiceInRoaming = exists('roaming', 'blok-ai', 'blender.json');
  delete process.env.BLOKAI_DATA_FOLDER;
  out.otherFolderHasNoChoice = now();
  blender.choose(FAKE);
  out.choiceInRoamingNow = exists('roaming', 'blok-ai', 'blender.json');
  out.chosenFromRoaming = now();
  out.chooseOldRefusedWith = await refusal(() => blender.choose(OLD));
  console.log(JSON.stringify(out));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
