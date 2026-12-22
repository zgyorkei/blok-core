/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// What Electron 45 asks of the library's main process, against the fake (fakeElectron.cjs): a render goes on the
// clipboard as a W3C-style item (writeImage is gone since Electron 44), and a page's console error comes as one
// details object, its level a word (since Electron 35).
import fs from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {afterAll, describe, expect, it} from 'vitest';

const require = createRequire(import.meta.url);
// Electron's fake is a plain object of plain objects: a spec swaps in what it needs, so it is typed loosely.
type Fake = Record<string, Record<string, unknown>>;
const {fakeElectron, standard} = require('./fakeElectron.cjs') as {fakeElectron: (fake?: Fake) => Fake; standard: () => Fake};

const scratch = path.resolve('.checks', 'electron45-spec');
fs.rmSync(scratch, {recursive: true, force: true});
fs.mkdirSync(scratch, {recursive: true});

const ai = require('../../electron/modules/ai.cjs') as {setup: (ctx: object) => void};
const diagnostics = require('../../electron/diagnostics.cjs') as typeof import('../../electron/diagnostics.cjs');

afterAll(() => {
  fakeElectron();
  fs.rmSync(scratch, {recursive: true, force: true});
});

// A one-pixel PNG.
const PIXEL = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

/** The ai module's handlers, by channel, as the shell would register them. */
function aiHandlers() {
  const handlers = new Map<string, (...args: unknown[]) => unknown>();
  ai.setup({
    appAi: () => ({}),
    assertTrusted: () => {},
    mediaDir: () => scratch,
    handle: (channel: string, handler: (...args: unknown[]) => unknown) => void handlers.set(channel, handler),
  });
  return handlers;
}

describe('a render copied to the clipboard', () => {
  /** The fake's clipboard, keeping what was written, and a picture that reads as one where `picture`. */
  function fakeClipboard(picture: boolean) {
    const written: unknown[][] = [];
    const fake = standard();
    fake.clipboard = {write: async (items: unknown[]) => void written.push(items)};
    fake.nativeImage = {createFromBuffer: () => ({isEmpty: () => !picture})};
    fakeElectron(fake);
    return written;
  }

  it('goes on as one PNG item', async () => {
    const written = fakeClipboard(true);
    const copy = aiHandlers().get('ai:copyImage');
    expect(await copy?.({}, `data:image/png;base64,${PIXEL}`)).toBe(true);
    expect(written).toHaveLength(1);
    const [items] = written as {types: string[]}[][];
    expect(items).toHaveLength(1);
    expect(items[0].types).toEqual(['image/png']);
  });

  it('is refused when it is not a PNG, or not a picture, and nothing is written', async () => {
    const written = fakeClipboard(true);
    const copy = aiHandlers().get('ai:copyImage');
    expect(await copy?.({}, 'data:image/jpeg;base64,AAAA')).toBe(false);
    expect(await copy?.({}, 42)).toBe(false);
    const broken = fakeClipboard(false);
    expect(await aiHandlers().get('ai:copyImage')?.({}, `data:image/png;base64,${PIXEL}`)).toBe(false);
    expect([...written, ...broken]).toEqual([]);
  });
});

describe('a page\'s console errors', () => {
  it('are logged from the details object, other levels not', () => {
    fakeElectron(standard());
    const logs = path.join(scratch, 'logs');
    diagnostics.useLogsDir(logs);
    try {
      const listeners = new Map<string, (...args: unknown[]) => void>();
      const on = (event: string, listener: (...args: unknown[]) => void) => void listeners.set(event, listener);
      diagnostics.watchWindow({on, webContents: {on}} as never);
      const heard = listeners.get('console-message');
      expect(heard).toBeTypeOf('function');
      heard?.({level: 'warning', message: 'only a warning', lineNumber: 3, sourceId: 'app://local/index.js'});
      heard?.({level: 'error', message: 'Boom', lineNumber: 12, sourceId: 'app://local/assets/main.js'});
      const logged = diagnostics.lines().filter((line: {kind?: string}) => line.kind === 'window');
      // Where the error came from is `source`; `at` stays the line's own time (it once held 'main.js:12' and the time was lost).
      expect(logged).toEqual([expect.objectContaining({kind: 'window', event: 'error', message: 'Boom', source: 'main.js:12'})]);
      const [line] = logged as {at: string}[];
      expect(line.at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      expect(Math.abs(Date.now() - Date.parse(line.at))).toBeLessThan(60_000);
    } finally {
      diagnostics.useLogsDir(null as never);
    }
  });
});

describe('a log line\'s own time and kind', () => {
  it('are not replaced by a field of the same name', () => {
    fakeElectron(standard());
    diagnostics.useLogsDir(path.join(scratch, 'logs-own'));
    try {
      diagnostics.log('probe', {at: 'main.js:12', kind: 'other', note: 'kept'});
      const [line] = diagnostics.lines().filter((entry: {kind?: string}) => entry.kind === 'probe') as {at: string; kind: string; note: string}[];
      expect(line).toBeDefined();
      expect(line.kind).toBe('probe');
      expect(line.at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      expect(line.note).toBe('kept');
    } finally {
      diagnostics.useLogsDir(null as never);
    }
  });
});
