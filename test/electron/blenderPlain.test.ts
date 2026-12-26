/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// BLOK.WEB.DESIGNER-NODE: the Blender module (electron/blender/index.cjs) loads and works in plain Node, with no
// Electron, for a local service that runs the item designer. It is run in a child process whose `require('electron')`
// throws (blenderPlain.fixture.cjs); no real Blender is started and nothing is fetched (Node's fetch is stood in for).
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';

const FIXTURE = fileURLToPath(new URL('./blenderPlain.fixture.cjs', import.meta.url));
// The ignored .checks folder of the repository, never the machine's temp folder.
const ROOT = path.join(fileURLToPath(new URL('../../.checks/', import.meta.url)), `blender-plain-${process.pid}`);

type Found = {ready: boolean; path: string | null; version: string | null; source: string | null; busy: string | null};
type Stopped = {stopped: boolean; message: string};
type Left = {zip: boolean; part: boolean; partBytes: number; unpack: boolean};
type Held = {answer: boolean | null; ended: Stopped; refused: number; busy: string | null; left: Left; later: Stopped; laterLeft: Left; render: string};
type Stops = {
  unpackHeld: {failed: Held; stopped: Held};
  nothingToStop: boolean;
  inDownload: Stopped;
  downloadStopAnswer: boolean | null;
  downloadEvents: string[];
  downloadGotSignal: boolean;
  afterDownload: Left & {busy: string | null; stopAgain: boolean};
  resumedWith: Stopped;
  resumedAsked: {url: string; range?: string; signal: boolean}[];
  afterResume: Left;
  earlyStopAnswer: boolean;
  beforeAnswer: Stopped;
  beforeAnswerLeft: Left;
  beforeAnswerAsked: string[];
  checkStopAnswer: boolean;
  inCheck: Stopped;
  inCheckAsked: {url: string; signal: boolean}[];
  afterCheck: Left;
  ownSignal: Stopped;
  ownSignalLeft: Left;
  ownSignalBusy: string | null;
  abortedAlready: Stopped;
  abortedAlreadyAsked: string[];
  abortedAlreadyMade: boolean;
};
type Out = {
  stops: Stops;
  loaded: boolean;
  nothing: Found;
  installRefusedWith: string;
  installMadeNothing: boolean;
  installFetchedWith: string;
  installAsked: string[];
  installLeftNoDownload: boolean;
  named: Found;
  namedQuoted: Found;
  namedMissing: Found;
  namedOld: Found;
  namedNotBlender: Found;
  afterUnset: Found;
  chosenInGiven: Found;
  choiceInGiven: boolean;
  choiceInRoaming: boolean;
  otherFolderHasNoChoice: Found;
  choiceInRoamingNow: boolean;
  chosenFromRoaming: Found;
  chooseOldRefusedWith: string;
};

let out: Out;
const FAKE = path.join(ROOT, 'fake', 'blender.exe');

beforeAll(() => {
  fs.rmSync(ROOT, {recursive: true, force: true});
  fs.mkdirSync(ROOT, {recursive: true});
  const env: NodeJS.ProcessEnv = {...process.env, LOCALAPPDATA: path.join(ROOT, 'local'), APPDATA: path.join(ROOT, 'roaming'), ProgramFiles: path.join(ROOT, 'programs')};
  for (const name of Object.keys(env)) if (/^BLOKAI_|^BLENDER/i.test(name)) delete env[name];
  const parsed: unknown = JSON.parse(execFileSync(process.execPath, [FIXTURE, ROOT], {env, encoding: 'utf8', timeout: 60_000}).trim().split('\n').at(-1) ?? '{}');
  out = parsed as Out;
});

afterAll(() => {
  fs.rmSync(ROOT, {recursive: true, force: true});
});

describe('the Blender module without Electron', () => {
  it('loads where require("electron") throws, and says nothing is set up', () => {
    expect(out.loaded).toBe(true);
    expect(out.nothing).toEqual({ready: false, path: null, version: null, source: null, busy: null});
  });

  it('refuses the download with a plain message where Node has no fetch, before it makes or fetches anything', () => {
    expect(out.installRefusedWith).toMatch(/this program cannot fetch it/);
    expect(out.installRefusedWith).toContain('BLOKAI_BLENDER');
    expect(out.installMadeNothing).toBe(true);
  });

  it("downloads with Node's own fetch (AICP.CHROME.BLENDER: a local service sets Blender up), from download.blender.org", () => {
    expect(out.installAsked).toEqual([`https://download.blender.org/release/Blender4.5/blender-4.5.15-windows-x64.zip`]);
    expect(out.installFetchedWith).toBe('download.blender.org answered 503.');
    expect(out.installLeftNoDownload).toBe(true);
  });

  describe('Stop cuts the install short (BLOK.CORE.BLENDER-INSTALL-STOP)', () => {
    const ZIP_URL = 'https://download.blender.org/release/Blender4.5/blender-4.5.15-windows-x64.zip';
    const LIST_URL = 'https://download.blender.org/release/Blender4.5/blender-4.5.15.sha256';

    it('has nothing to stop when nothing runs', () => {
      expect(out.stops.nothingToStop).toBe(false);
    });

    it('stops the download under way: stop() is true, the install rejects as Stopped., the request got the signal, the .part is kept', () => {
      const {stops} = out;
      expect(stops.downloadStopAnswer).toBe(true);
      expect(stops.inDownload).toEqual({stopped: true, message: 'Stopped.'});
      expect(stops.downloadEvents).toEqual(['download 5000000']);
      expect(stops.downloadGotSignal).toBe(true);
      expect(stops.afterDownload).toEqual({zip: false, part: true, partBytes: 5_000_000, unpack: false, busy: null, stopAgain: false});
    });

    it('resumes the kept .part with the next install: the rest is asked for, the whole is checked against the list', () => {
      const {stops} = out;
      expect(stops.resumedAsked).toEqual([
        {url: ZIP_URL, range: 'bytes=5000000-', signal: true},
        {url: LIST_URL, signal: true},
      ]);
      // The checksum matched the 5 MB and the rest together (so it was resumed whole), and what is not a zip is not unpacked.
      expect(stops.resumedWith.stopped).toBe(false);
      expect(stops.resumedWith.message).toMatch(/^Blender could not be unpacked/);
      expect(stops.afterResume).toEqual({zip: true, part: false, partBytes: 0, unpack: false});
    });

    it('stops a download whose request has no answer yet, writing nothing', () => {
      const {stops} = out;
      expect(stops.earlyStopAnswer).toBe(true);
      expect(stops.beforeAnswer).toEqual({stopped: true, message: 'Stopped.'});
      expect(stops.beforeAnswerAsked).toEqual([ZIP_URL]);
      expect(stops.beforeAnswerLeft).toEqual({zip: false, part: false, partBytes: 0, unpack: false});
    });

    it('stops the check, in the checksum list and the read of the download, and keeps the download', () => {
      const {stops} = out;
      expect(stops.checkStopAnswer).toBe(true);
      expect(stops.inCheck).toEqual({stopped: true, message: 'Stopped.'});
      expect(stops.inCheckAsked).toEqual([{url: LIST_URL, signal: true}]);
      expect(stops.afterCheck).toEqual({zip: true, part: false, partBytes: 0, unpack: false});
    });

    it("stops with the caller's own signal as well, and an aborted one before anything is made or asked", () => {
      const {stops} = out;
      expect(stops.ownSignal).toEqual({stopped: true, message: 'Stopped.'});
      expect(stops.ownSignalLeft).toEqual({zip: false, part: true, partBytes: 5_000_000, unpack: false});
      expect(stops.ownSignalBusy).toBeNull();
      expect(stops.abortedAlready).toEqual({stopped: true, message: 'Stopped.'});
      expect(stops.abortedAlreadyAsked).toEqual([]);
      expect(stops.abortedAlreadyMade).toBe(false);
    });

    it("lets the lock go, and gives the install's own error, where the unpack folder cannot be removed (EBUSY): a later install and render are not refused as busy", () => {
      const {failed, stopped} = out.stops.unpackHeld;
      // Failed while unpacking: tar's own error is what the caller gets (not the EBUSY of the removal), the folder is left, the lock is not.
      expect(failed.ended.stopped).toBe(false);
      expect(failed.ended.message).toMatch(/^Blender could not be unpacked/);
      expect(failed.ended.message).not.toMatch(/EBUSY/);
      expect(failed.refused).toBe(1);
      expect(failed.busy).toBeNull();
      expect(failed.left).toEqual({zip: true, part: false, partBytes: 0, unpack: true});
      // Stopped as the unpacking starts: 'Stopped.' is what the caller gets, the folder is left, the lock is not.
      expect(stopped.answer).toBe(true);
      expect(stopped.ended).toEqual({stopped: true, message: 'Stopped.'});
      expect(stopped.refused).toBe(1);
      expect(stopped.busy).toBeNull();
      expect(stopped.left).toEqual({zip: true, part: false, partBytes: 0, unpack: true});
      // After each: the next install is not refused as busy (it makes its own folder afresh, and removes it), and nor is a render.
      for (const each of [failed, stopped]) {
        expect(each.later.stopped).toBe(false);
        expect(each.later.message).toMatch(/^Blender could not be unpacked/);
        expect(each.laterLeft).toEqual({zip: true, part: false, partBytes: 0, unpack: false});
        expect(each.render).not.toMatch(/busy/);
      }
    });
  });

  it('takes the blender.exe BLOKAI_BLENDER names, first among those found, quotes and all', () => {
    expect(out.named).toEqual({ready: true, path: FAKE, version: '4.5.15', source: 'found', busy: null});
    expect(out.namedQuoted).toEqual(out.named);
  });

  it('ignores a BLOKAI_BLENDER that is missing, is Blender 3, or is not Blender at all', () => {
    for (const each of [out.namedMissing, out.namedOld, out.namedNotBlender]) expect(each.ready).toBe(false);
    expect(out.afterUnset.ready).toBe(false);
  });

  it('keeps the chosen copy in BLOKAI_DATA_FOLDER when set, else in %APPDATA%\\blok-ai', () => {
    expect(out.chosenInGiven).toEqual({ready: true, path: FAKE, version: '4.5.15', source: 'chosen', busy: null});
    expect(out.choiceInGiven).toBe(true);
    expect(out.choiceInRoaming).toBe(false);
    expect(out.otherFolderHasNoChoice.ready).toBe(false);
    expect(out.choiceInRoamingNow).toBe(true);
    expect(out.chosenFromRoaming).toEqual({ready: true, path: FAKE, version: '4.5.15', source: 'chosen', busy: null});
  });

  it('still refuses a Blender older than 4.2 when one is chosen', () => {
    expect(out.chooseOldRefusedWith).toMatch(/Blender 3\.6\.0 is not one the app can render with/);
  });
});
