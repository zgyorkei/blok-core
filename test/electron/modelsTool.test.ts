/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// AICP.CHROME.MODELS: where electron/models.cjs finds the model tool in a program run from the app's sources (a dev
// build, or a local service that loads it with a stand-in for Electron, as BLOK.AI's for its Chrome app does). A dev
// environment wins, then a tool of the app's own build, then the tool the installed app has unpacked on this machine.
// Electron is faked (fakeElectron.cjs) and %LOCALAPPDATA% is a folder of the spec's own; nothing is run.
import fs from 'node:fs';
import {createRequire} from 'node:module';
import os from 'node:os';
import path from 'node:path';
import {afterAll, afterEach, beforeEach, describe, expect, it} from 'vitest';

const require = createRequire(import.meta.url);
type Fake = Record<string, Record<string, unknown>>;
const {fakeElectron, standard} = require('./fakeElectron.cjs') as {fakeElectron: (fake?: Fake) => Fake; standard: () => Fake};

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'blok-core-models-'));
const electron = standard();
electron.app.getPath = () => path.join(home, 'user-data');
fakeElectron(electron);

const identity = require('../../electron/identity.cjs') as {registerAppIdentity: (o: Record<string, unknown>) => void};
const paths = require('../../electron/paths.cjs') as {setAppPaths: (o: {appDir: string}) => unknown};
const models = require('../../electron/models.cjs') as {status: () => {tool: boolean; weights: boolean; busy: string | null}; unpackedTool: () => string | null};

const EXE = process.platform === 'win32' ? 'model-tools.exe' : 'model-tools';
const local = path.join(home, 'local');
const appDir = path.join(home, 'app');
/** Where the installed app keeps its unpacked tools here (the identity's data folder under %LOCALAPPDATA%). */
let toolsBase = '';
const saved = {LOCALAPPDATA: process.env.LOCALAPPDATA, MODEL_TOOLS: process.env.BLOKSPEC_MODEL_TOOLS};

const touch = (file: string, at?: number) => {
  fs.mkdirSync(path.dirname(file), {recursive: true});
  fs.writeFileSync(file, '');
  if (at) fs.utimesSync(file, at / 1000, at / 1000);
};

beforeEach(() => {
  identity.registerAppIdentity({name: 'BLOKSPEC', appId: 'com.blokspec.test', dataFolder: 'blokspec', title: 'BLOKSPEC', mcpName: 'blokspec', envPrefix: 'BLOKSPEC'});
  process.env.LOCALAPPDATA = local;
  delete process.env.BLOKSPEC_MODEL_TOOLS;
  fs.rmSync(local, {recursive: true, force: true});
  fs.rmSync(appDir, {recursive: true, force: true});
  paths.setAppPaths({appDir});
  toolsBase = path.join(local, 'blokspec', 'model-tools');
});

afterEach(() => {
  process.env.LOCALAPPDATA = saved.LOCALAPPDATA;
  if (saved.MODEL_TOOLS === undefined) delete process.env.BLOKSPEC_MODEL_TOOLS;
  else process.env.BLOKSPEC_MODEL_TOOLS = saved.MODEL_TOOLS;
});

afterAll(() => {
  fakeElectron();
  fs.rmSync(home, {recursive: true, force: true});
});

describe('the model tool of a program run from the sources', () => {
  it('is none where there is no dev environment, no build and nothing the installed app unpacked', () => {
    expect(models.status().tool).toBe(false);
  });

  it("is the installed app's unpacked tool where there is neither a dev environment nor a build", () => {
    touch(path.join(toolsBase, '242aceb8371aa620', 'model-tools', EXE));
    expect(models.status().tool).toBe(true);
  });

  it('is the newest of those the installed app unpacked', () => {
    const older = path.join(toolsBase, 'aaaaaaaaaaaaaaaa', 'model-tools', EXE);
    const newer = path.join(toolsBase, 'bbbbbbbbbbbbbbbb', 'model-tools', EXE);
    touch(newer, Date.now());
    touch(older, Date.now() - 60_000);
    expect(models.unpackedTool()).toBe(newer);
  });

  it('is not a folder still being unpacked', () => {
    touch(path.join(toolsBase, '242aceb8371aa620.part-1234', 'model-tools', EXE));
    expect(models.status().tool).toBe(false);
  });

  it("is the app's own build first, when there is one", () => {
    touch(path.join(appDir, 'build', 'model-tools', 'model-tools', EXE));
    expect(models.status().tool).toBe(true);
  });

  it('is what the app\'s variable names, whatever else is here', () => {
    touch(path.join(toolsBase, '242aceb8371aa620', 'model-tools', EXE));
    process.env.BLOKSPEC_MODEL_TOOLS = path.join(home, 'nowhere', EXE);
    expect(models.status().tool).toBe(false);
  });
});
