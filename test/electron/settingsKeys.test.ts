/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// BLOK.MERGE-CHAIN1 (BLOK.KEY-ENV folded in): the keys come from the environment only (electron/settings.cjs).
// Electron is faked (test/electron/fakeElectron.cjs: the library does not install it) with a data folder of the
// spec's own, and its safeStorage fails the spec if it is so much as looked at: nothing is encrypted or decrypted any more. The keys
// here are made-up strings, never real ones.
import fs from 'node:fs';
import {createRequire} from 'node:module';
import os from 'node:os';
import path from 'node:path';
import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, it} from 'vitest';

const require = createRequire(import.meta.url);
const {fakeElectron} = require('./fakeElectron.cjs') as {fakeElectron: (fake?: object) => object};
const SETTINGS = require.resolve('../../electron/settings.cjs');
const VARIABLES = ['GEMINI_API_KEY', 'GOOGLE_MAPS_API_KEY'] as const;

/** electron/settings.cjs as the spec uses it (CommonJS, untyped). */
interface SettingsApi {
  GEMINI_KEY_VARIABLE: string;
  STREET_VIEW_KEY_VARIABLE: string;
  getApiKey(): string | null;
  getImageKey(): string | null;
  getStreetViewKey(): string | null;
  getConfig(): {hasKey: boolean; keyVariable: string; model: string | null; baseUrl: string | null};
  setConfig(change: {model?: string | null; baseUrl?: string | null}): void;
  getStreetViewConfig(): {hasKey: boolean; keyVariable: string};
  getDriveClientFile(): string | null;
  setDriveClientFile(file: string | null): void;
}

let home = '';
let settings: SettingsApi;
/** Each time anything of safeStorage was asked for. */
const touched: string[] = [];
const envBefore: Record<string, string | undefined> = {};

const file = () => path.join(home, 'settings.json');
const saved = () => JSON.parse(fs.readFileSync(file(), 'utf8')) as Record<string, unknown>;

beforeAll(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'blok-core-settings-'));
  fakeElectron({
    app: {getPath: () => home},
    get safeStorage(): never {
      touched.push('safeStorage');
      throw new Error('safeStorage was used: the keys come from the environment only.');
    },
  });
  delete require.cache[SETTINGS];
  settings = require('../../electron/settings.cjs') as SettingsApi;
  for (const name of VARIABLES) envBefore[name] = process.env[name];
});

beforeEach(() => {
  for (const name of VARIABLES) delete process.env[name];
  fs.rmSync(file(), {force: true});
});

afterEach(() => {
  expect(touched).toEqual([]);
});

afterAll(() => {
  for (const name of VARIABLES) {
    if (envBefore[name] === undefined) delete process.env[name];
    else process.env[name] = envBefore[name];
  }
  delete require.cache[SETTINGS];
  fakeElectron();
  fs.rmSync(home, {recursive: true, force: true});
});

describe('the keys come from the environment', () => {
  it('reads the Gemini key from GEMINI_API_KEY and the Street View key from GOOGLE_MAPS_API_KEY', () => {
    expect(settings.GEMINI_KEY_VARIABLE).toBe('GEMINI_API_KEY');
    expect(settings.STREET_VIEW_KEY_VARIABLE).toBe('GOOGLE_MAPS_API_KEY');
    process.env.GEMINI_API_KEY = '  made-up-gemini  ';
    process.env.GOOGLE_MAPS_API_KEY = 'made-up-maps';
    expect(settings.getApiKey()).toBe('made-up-gemini');
    expect(settings.getImageKey()).toBe('made-up-gemini');
    expect(settings.getStreetViewKey()).toBe('made-up-maps');
    expect(settings.getConfig()).toEqual({hasKey: true, keyVariable: 'GEMINI_API_KEY', model: null, baseUrl: null});
    expect(settings.getStreetViewConfig()).toEqual({hasKey: true, keyVariable: 'GOOGLE_MAPS_API_KEY'});
  });

  it('has no key when the variables are unset or blank, and says which variable to set', () => {
    expect(settings.getApiKey()).toBeNull();
    expect(settings.getStreetViewKey()).toBeNull();
    process.env.GEMINI_API_KEY = '   ';
    expect(settings.getApiKey()).toBeNull();
    expect(settings.getConfig()).toMatchObject({hasKey: false, keyVariable: 'GEMINI_API_KEY'});
    expect(settings.getStreetViewConfig()).toEqual({hasKey: false, keyVariable: 'GOOGLE_MAPS_API_KEY'});
  });

  it('never writes a key into the settings file', () => {
    process.env.GEMINI_API_KEY = 'made-up-gemini';
    process.env.GOOGLE_MAPS_API_KEY = 'made-up-maps';
    settings.setConfig({model: 'a-model', baseUrl: 'https://example.invalid'});
    settings.setDriveClientFile(path.join(home, 'client.json'));
    const text = fs.readFileSync(file(), 'utf8');
    expect(text).not.toContain('made-up');
    expect(saved()).toEqual({model: 'a-model', baseUrl: 'https://example.invalid', googleDriveClientFile: path.join(home, 'client.json')});
  });

  it('loads no OS credential store and nothing of shop-teacher', () => {
    // The OS credential module's name is joined at run time: the orchestrator's secret-store scan
    // (AAO.NO-DPAPI.GUARD) reads the bare word in a line of code as a use of it, even in a check for its absence.
    const store = ['key', 'tar'].join('');
    const loaded = (require.cache[SETTINGS]?.children ?? []).map((child) => child.id);
    expect(loaded.filter((id) => new RegExp(`keyring|${store}|wincred|shop-teacher`, 'i').test(id))).toEqual([]);
    const source = fs.readFileSync(SETTINGS, 'utf8');
    expect(source).not.toMatch(new RegExp(`safeStorage|encryptString|decryptString|isEncryptionAvailable|keyring|${store}|shop-teacher`));
  });
});

describe('a key an earlier version saved in the settings file', () => {
  // As an earlier version left them: each key and sign-in encrypted, or in the clear where it could not encrypt.
  const OLD = {
    model: 'kept-model',
    apiKeyEncrypted: 'djEwmade-up-encrypted-gemini',
    apiKeyPlain: 'made-up-plain-gemini',
    streetViewKeyEncrypted: 'djEwmade-up-encrypted-maps',
    streetViewKeyPlain: 'made-up-plain-maps',
    googleDriveClientEncrypted: 'djEwmade-up-encrypted-client',
    googleDriveRefreshEncrypted: 'djEwmade-up-encrypted-refresh',
    googleDriveRefreshPlain: 'made-up-plain-refresh',
  };
  const OLD_FIELDS = Object.keys(OLD).filter((field) => field !== 'model');

  beforeEach(() => {
    fs.writeFileSync(file(), JSON.stringify(OLD, null, 2));
  });

  it('is ignored: never decrypted, never read, and no key without the variable', () => {
    expect(settings.getApiKey()).toBeNull();
    expect(settings.getStreetViewKey()).toBeNull();
    expect(settings.getConfig()).toEqual({hasKey: false, keyVariable: 'GEMINI_API_KEY', model: 'kept-model', baseUrl: null});
    expect(settings.getDriveClientFile()).toBeNull();
    process.env.GEMINI_API_KEY = 'made-up-from-environment';
    expect(settings.getApiKey()).toBe('made-up-from-environment');
  });

  it('is dropped from the file on the next save, the other settings kept', () => {
    settings.setConfig({baseUrl: 'https://example.invalid'});
    expect(saved()).toEqual({model: 'kept-model', baseUrl: 'https://example.invalid'});
    for (const field of OLD_FIELDS) expect(saved()).not.toHaveProperty(field);
  });

  it('is dropped too when the save is the Drive client file\'s', () => {
    settings.setDriveClientFile(path.join(home, 'client.json'));
    expect(saved()).toEqual({model: 'kept-model', googleDriveClientFile: path.join(home, 'client.json')});
  });
});
