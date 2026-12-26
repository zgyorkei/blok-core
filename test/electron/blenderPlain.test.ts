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
type Out = {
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
