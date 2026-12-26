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
