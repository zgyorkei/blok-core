/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// BLOK.CORE.RELAY-APPLY: the bridge's project.apply in the desktop app (electron/modules/mcp.cjs, electron/mcp/apply.cjs),
// asked over the assistants' pipe as a caller does (electron/mcp/bridge.cjs reach): the fields go to the window that has the
// project open and the answer waits for that window's; a project open in no window is refused with the code 'not-open';
// hello and project.flush answer as before. Electron is faked (fakeElectron.cjs), its windows too: each fake page answers
// as the workspace would, through the module's own channels.
import fs from 'node:fs';
import {createRequire} from 'node:module';
import os from 'node:os';
import path from 'node:path';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';

const require = createRequire(import.meta.url);
type Fake = Record<string, Record<string, unknown>>;
const {fakeElectron, standard} = require('./fakeElectron.cjs') as {fakeElectron: (fake?: Fake) => Fake; standard: () => Fake};
const {listen, send} = require('../../electron/bridgeSpec.cjs') as typeof import('../../electron/bridgeSpec.cjs');
const {reach} = require('../../electron/mcp/bridge.cjs') as typeof import('../../electron/mcp/bridge.cjs');
const apply = require('../../electron/mcp/apply.cjs') as typeof import('../../electron/mcp/apply.cjs');

type Handler = (event: unknown, ...args: unknown[]) => void;
type Answer = {ok: boolean; fields?: string[]; error?: string};
/** What a fake page is handed on a channel, and how it answers. */
type Page = {id: number; seen: Array<{channel: string; message: Record<string, unknown>}>; answer: (channel: string, message: Record<string, unknown>) => Answer | null};

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'blok-core-mcp-apply-'));
const handlers = new Map<string, Handler>();
const pages: Page[] = [];
const electron = standard();
electron.BrowserWindow = {
  getAllWindows: () =>
    pages.map((page) => ({
      isDestroyed: () => false,
      webContents: {
        id: page.id,
        // The page takes the request in its own turn and answers on the channel the workspace answers on.
        send: (channel: string, message: Record<string, unknown>) => {
          page.seen.push({channel, message});
          const answer = page.answer(channel, message);
          const reply = channel === 'mcp:apply' ? 'mcp:applied' : channel === 'mcp:flush' ? 'mcp:flushed' : 'mcp:changed';
          if (answer) setTimeout(() => handlers.get(reply)?.({}, message.requestId, answer), 5);
        },
      },
    })),
  fromWebContents: () => null,
};
fakeElectron(electron);

const mcp = require('../../electron/modules/mcp.cjs') as {
  bridge: {mcp: Record<string, unknown>};
  setup: (ctx: unknown) => void;
  ready: () => void;
  quit: () => void;
};

const app = {getPath: () => home, getVersion: () => '9.9.9', isPackaged: false};
const ctx = {
  app,
  distDir: path.join(home, 'dist'),
  assertTrusted: () => {},
  mcpLauncher: () => path.join(home, 'stdio.cjs'),
  on: (channel: string, fn: Handler) => handlers.set(channel, fn),
  handle: (channel: string, fn: Handler) => handlers.set(channel, fn),
};

/** A window that has `projectId` open, as its workspace tells the main process. */
function openWindow(id: number, projectId: string, answer: Page['answer']): Page {
  const page = {id, seen: [], answer};
  pages.push(page);
  handlers.get('mcp:workspace')?.({sender: {id}}, projectId);
  return page;
}

/** The app as a caller reaches it, once its pipe is up. */
async function theApp() {
  for (let tries = 0; tries < 100; tries += 1) {
    const found = reach(home);
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('The app never listened.');
}

/** A page that takes what it is asked as the workspace does: the fields it is handed, and a flush. */
const takesAll: Page['answer'] = (channel, message) =>
  channel === 'mcp:apply' ? {ok: true, fields: Object.keys(message.fields as object)} : channel === 'mcp:flush' ? {ok: true} : null;

beforeAll(() => {
  mcp.setup(ctx);
  mcp.ready();
});

afterAll(() => {
  mcp.quit();
  fakeElectron();
  fs.rmSync(home, {recursive: true, force: true});
});

describe('project.apply in the desktop app', () => {
  it("offers the page the apply's two channels beside the six it had", () => {
    expect(mcp.bridge.mcp.onApply).toEqual(listen('mcp:apply'));
    expect(mcp.bridge.mcp.applied).toEqual(send('mcp:applied'));
    expect(Object.keys(mcp.bridge.mcp)).toEqual(['setup', 'workspace', 'onChange', 'reply', 'onFlush', 'flushed', 'onApply', 'applied']);
  });

  it('hands the fields to the window that has the project open, and answers with what it took', async () => {
    const other = openWindow(1, 'cottage', takesAll);
    const flat = openWindow(2, 'flat', takesAll);
    const fields = {lamps: {all: true, on: {hall: true}, scenes: []}, kitchen: {chosen: 'oak'}};
    const answer = await (await theApp()).request('project.apply', {projectId: 'flat', fields});
    expect(answer).toEqual({via: 'window', fields: ['lamps', 'kitchen']});
    expect(flat.seen).toEqual([{channel: 'mcp:apply', message: {requestId: expect.any(String), projectId: 'flat', fields}}]);
    expect(other.seen).toEqual([]);
  });

  it("refuses a project open in no window with the code 'not-open', and changes nothing", async () => {
    const before = pages.flatMap((page) => page.seen).length;
    const asked = (await theApp()).request('project.apply', {projectId: 'barn', fields: {lamps: {all: false}}});
    await expect(asked).rejects.toThrow('The project barn is not open in a window: nothing was changed.');
    await expect(asked).rejects.toMatchObject({code: apply.NOT_OPEN});
    expect(apply.NOT_OPEN).toBe('not-open');
    expect(pages.flatMap((page) => page.seen).length).toBe(before);
  });

  it('refuses a request without a project or without fields, asking no window', async () => {
    const before = pages.flatMap((page) => page.seen).length;
    const bridge = await theApp();
    await expect(bridge.request('project.apply', {fields: {lamps: {}}})).rejects.toThrow('project.apply needs the projectId of a project open in a window.');
    for (const fields of [undefined, {}, ['lamps'], 'lamps']) {
      await expect(bridge.request('project.apply', {projectId: 'flat', fields})).rejects.toThrow(
        "project.apply needs fields: an object of one field or more, each by its name in the project's file.",
      );
    }
    expect(pages.flatMap((page) => page.seen).length).toBe(before);
  });

  it("answers the window's own refusal", async () => {
    openWindow(3, 'shed', (channel) => (channel === 'mcp:apply' ? {ok: false, error: 'This window keeps no field hedge.'} : null));
    await expect((await theApp()).request('project.apply', {projectId: 'shed', fields: {hedge: 'trimmed'}})).rejects.toThrow('This window keeps no field hedge.');
  });

  it('keeps hello and project.flush as they were, and still refuses a request it does not know', async () => {
    const bridge = await theApp();
    const hello = (await bridge.request('hello')) as {version: string; open: string[]};
    expect(hello).toEqual({version: '9.9.9', open: ['cottage', 'flat', 'shed']});
    // The shed's window answers no flush: the flush asks only the windows named.
    expect(await bridge.request('project.flush', {projectIds: ['flat', 'cottage']})).toEqual({flushed: 2});
    await expect(bridge.request('project.nope')).rejects.toThrow('The app does not do project.nope.');
    // An error without a code carries none.
    await expect(bridge.request('project.nope')).rejects.not.toHaveProperty('code');
  });
});

describe('applyInWindow (the shared rule)', () => {
  it("takes the window's names, or the fields' own where its answer names none", async () => {
    const window = {};
    const ask = async () => ({ok: true});
    expect(await apply.applyInWindow({projectId: ' flat ', fields: {doors: {}}}, (id: string) => (id === 'flat' ? window : undefined), ask)).toEqual({
      via: 'window',
      fields: ['doors'],
    });
    await expect(apply.applyInWindow({projectId: 'flat', fields: {doors: {}}}, () => window, async () => undefined)).rejects.toThrow('The window refused the fields.');
  });
});
