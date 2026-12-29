/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// The projects code without Electron (BLOK.CORE.PROJECTS-NO-ELECTRON): a store made over a host's own ways (its data
// folder, its dialogs, its Recycle Bin, how it opens a document), as a service of an app's makes it; the guard on two
// writers, so one writer's save is not made over another's change; and electron/projects.cjs, the desktop app's store,
// which is the store a host gave where it gave one. The data folders are the spec's own; the rooms are made up.
import crypto from 'node:crypto';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import os from 'node:os';
import path from 'node:path';
import {afterAll, beforeEach, describe, expect, it} from 'vitest';

const require = createRequire(import.meta.url);
type Fake = Record<string, Record<string, unknown>>;
const {fakeElectron} = require('./fakeElectron.cjs') as {fakeElectron: (fake?: Fake | string) => Fake};

type Doc = Record<string, unknown> & {id: string; updatedAt: string; name: string};
type Saved = {updatedAt: string; behind?: boolean};
type Host = Record<string, unknown>;
type Store = {
  list: () => Array<{id: string; document?: Doc; error?: string}>;
  read: (id: string) => Doc;
  create: (input: Record<string, unknown>) => Doc;
  update: (id: string, patch: Record<string, unknown>, guard?: {expect?: string; writer?: string}) => Saved;
  replacePlan: (id: string, plan: unknown) => Saved;
  remove: (id: string) => Promise<void>;
  exportProject: (win: unknown, id: string, options: {mediaDir: string}) => Promise<{canceled: boolean; filePath?: string}>;
  importProject: (win: unknown, options: {mediaDir: string}) => Promise<{canceled: boolean; document?: Doc}>;
  createWithDocuments: (input: Record<string, unknown>, files: unknown[]) => Doc;
  openDocument: (id: string, file: string) => Promise<void>;
  onChange: (listener: (id: string) => void) => () => void;
  cleanPlan: (plan: unknown) => unknown;
};
const code = require('../../electron/projectStore.cjs') as {
  createProjectStore: (host: Host) => Store;
  provideProjectStore: (store: Store | null) => Store | null;
  providedProjectStore: () => Store | null;
  CHANGED_ELSEWHERE: string;
  isLightPatch: (patch: Record<string, unknown>) => boolean;
  writeAtomic: unknown;
  cleanPlan: unknown;
};

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'blok-core-project-store-'));
const data = path.join(root, 'data');
const mediaDir = path.join(data, 'media');
afterAll(() => {
  code.provideProjectStore(null);
  fakeElectron();
  fs.rmSync(root, {recursive: true, force: true});
});
beforeEach(() => {
  fs.rmSync(path.join(data, 'projects'), {recursive: true, force: true});
});

const trashed: string[] = [];
const base: Host = {
  dataFolder: () => data,
  trashItem: async (dir: string) => void trashed.push(dir),
};
const PLAN = {floorplan: {source: 'generated', id: 'test-plan', label: 'Test plan'}, plan: {rooms: [{id: 'room-study', name: 'Study'}]}};
const made = (store: Store, name = 'Test flat') => store.create({name, ...PLAN});
const fileOf = (id: string) => JSON.parse(fs.readFileSync(path.join(data, 'projects', id, 'project.json'), 'utf8')) as Doc;
/** A later updatedAt than the file's: two saves within one millisecond would have the same. */
const later = () => new Promise((resolve) => setTimeout(resolve, 3));

describe('a project store over its host, with no Electron', () => {
  it('keeps the projects in the host\'s data folder, in the format the desktop app keeps them', () => {
    const store = code.createProjectStore(base);
    const project = made(store);
    expect(fileOf(project.id)).toEqual(project);
    expect(project.format).toBe('blok-ai/project');
    expect(store.read(project.id).name).toBe('Test flat');
    expect(store.list().map((entry) => entry.id)).toEqual([project.id]);
  });

  it('needs a data folder and a Recycle Bin: a project is never deleted outright', () => {
    expect(() => code.createProjectStore({trashItem: base.trashItem})).toThrow(/data folder/);
    expect(() => code.createProjectStore({dataFolder: base.dataFolder})).toThrow(/Recycle Bin/);
  });

  it('moves a removed project\'s folder to the host\'s Recycle Bin', async () => {
    const store = code.createProjectStore(base);
    const project = made(store);
    trashed.length = 0;
    await store.remove(project.id);
    expect(trashed).toEqual([path.join(data, 'projects', project.id)]);
  });

  it('asks the host\'s dialogs, with the window it was given, for an export and an import', async () => {
    const asked: Array<{win: unknown; options: {defaultPath?: string; title?: string}}> = [];
    const exported = path.join(root, 'flat.json');
    const store = code.createProjectStore({
      ...base,
      documentsFolder: () => path.join(root, 'documents'),
      showSaveDialog: async (win: unknown, options: {defaultPath?: string}) => (asked.push({win, options}), {canceled: false, filePath: exported}),
      showOpenDialog: async (win: unknown, options: {title?: string}) => (asked.push({win, options}), {canceled: false, filePaths: [exported]}),
    });
    const project = made(store, 'Garden flat');
    const win = {request: 'its own'};
    expect((await store.exportProject(win, project.id, {mediaDir})).canceled).toBe(false);
    expect(asked[0].win).toBe(win);
    expect(asked[0].options.defaultPath).toBe(path.join(root, 'documents', 'Garden flat.project.json'));
    expect(fs.existsSync(exported)).toBe(true);

    const back = await store.importProject(win, {mediaDir});
    expect(asked[1].win).toBe(win);
    expect(asked[1].options.title).toBe('Import project');
    expect(back.document?.name).toBe('Garden flat');
    expect(back.document?.id).not.toBe(project.id);
  });

  it('answers an export and an import as canceled where the host has no dialogs', async () => {
    const store = code.createProjectStore(base);
    const project = made(store);
    expect(await store.exportProject(null, project.id, {mediaDir})).toEqual({canceled: true});
    expect(await store.importProject(null, {mediaDir})).toEqual({canceled: true});
  });

  it('opens a plan document through the host, and says why it did not where the host says', async () => {
    const opened: string[] = [];
    let failure = '';
    const store = code.createProjectStore({...base, openPath: async (file: string) => (opened.push(file), failure)});
    const bytes = Buffer.from('%PDF-1.4 made up');
    const meta = {file: 'Ground floor.pdf', bytes: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex'), pages: []};
    const project = store.createWithDocuments({name: 'With a plan', ...PLAN}, [{meta, bytes}]);
    await store.openDocument(project.id, 'Ground floor.pdf');
    expect(opened).toEqual([path.join(data, 'projects', project.id, 'documents', 'Ground floor.pdf')]);
    failure = 'No viewer for that file.';
    await expect(store.openDocument(project.id, 'Ground floor.pdf')).rejects.toThrow('No viewer for that file.');
    await expect(code.createProjectStore(base).openDocument(project.id, 'Ground floor.pdf')).rejects.toThrow(/opens no documents/);
  });

  it('tells each store\'s own listeners of its own writes', () => {
    const one = code.createProjectStore(base);
    const other = code.createProjectStore(base);
    const told: string[] = [];
    const stop = one.onChange((id) => told.push(id));
    const project = made(one);
    other.update(project.id, {name: 'Elsewhere'});
    one.update(project.id, {name: 'Here'});
    expect(told).toEqual([project.id]);
    stop();
  });

  it('gives the format\'s own rules with no store at all', () => {
    expect(typeof code.writeAtomic).toBe('function');
    expect(typeof code.cleanPlan).toBe('function');
  });
});

describe('the guard on two writers', () => {
  it('takes a save based on the file as it is, and one that names nothing, as before', async () => {
    const store = code.createProjectStore(base);
    const project = made(store);
    await later();
    const saved = store.update(project.id, {items: []}, {expect: project.updatedAt, writer: 'page-a'});
    expect(saved.behind).toBeUndefined();
    expect(fileOf(project.id).updatedAt).toBe(saved.updatedAt);
    await later();
    expect(store.update(project.id, {items: []}).behind).toBeUndefined();
  });

  it('refuses a save made over another\'s change, with a sentence to show, and writes nothing', async () => {
    const desktop = code.createProjectStore(base);
    // The other writer: another process (a service) with a store of its own over the same files.
    const service = code.createProjectStore(base);
    const project = made(desktop);
    await later();
    service.update(project.id, {name: 'Renamed in the browser', items: []});
    const before = fs.readFileSync(path.join(data, 'projects', project.id, 'project.json'), 'utf8');
    let error: (Error & {code?: string}) | undefined;
    try {
      desktop.update(project.id, {items: []}, {expect: project.updatedAt, writer: 'page-a'});
    } catch (caught) {
      error = caught as Error & {code?: string};
    }
    expect(error?.code).toBe('CHANGED_ELSEWHERE');
    expect(error?.message).toBe(code.CHANGED_ELSEWHERE);
    expect(error?.message).toMatch(/^This project was changed in another window or in the browser since it was opened here/);
    expect(fs.readFileSync(path.join(data, 'projects', project.id, 'project.json'), 'utf8')).toBe(before);
  });

  it('takes a rename or the item mode alone over it, answered behind, and still refuses the content after', async () => {
    const store = code.createProjectStore(base);
    const project = made(store);
    await later();
    store.update(project.id, {items: []});
    await later();
    const renamed = store.update(project.id, {name: 'New name'}, {expect: project.updatedAt, writer: 'page-a'});
    expect(renamed.behind).toBe(true);
    expect(fileOf(project.id).name).toBe('New name');
    await later();
    expect(store.update(project.id, {itemMode: 'industrial', items: undefined}, {expect: project.updatedAt, writer: 'page-a'}).behind).toBe(true);
    expect(() => store.update(project.id, {items: []}, {expect: project.updatedAt, writer: 'page-a'})).toThrow(code.CHANGED_ELSEWHERE);
    expect(code.isLightPatch({name: 'x'})).toBe(true);
    expect(code.isLightPatch({name: 'x', items: []})).toBe(false);
  });

  it('takes a save of the same page that finds the file as that page\'s last save left it (the save at close)', async () => {
    const store = code.createProjectStore(base);
    const project = made(store);
    await later();
    store.update(project.id, {items: []}, {expect: project.updatedAt, writer: 'page-a'});
    await later();
    // Sent before the page had the answer to the save before it: it still names the first updatedAt.
    expect(store.update(project.id, {items: []}, {expect: project.updatedAt, writer: 'page-a'}).behind).toBeUndefined();
    await later();
    expect(() => store.update(project.id, {items: []}, {expect: project.updatedAt, writer: 'page-b'})).toThrow(code.CHANGED_ELSEWHERE);
  });

  it('no longer takes that page\'s older copy once another has written', async () => {
    const store = code.createProjectStore(base);
    const project = made(store);
    await later();
    store.update(project.id, {items: []}, {expect: project.updatedAt, writer: 'page-a'});
    await later();
    store.replacePlan(project.id, PLAN.plan);
    expect(() => store.update(project.id, {items: []}, {expect: project.updatedAt, writer: 'page-a'})).toThrow(code.CHANGED_ELSEWHERE);
  });

  it('tells a refused save the host\'s own sentence where it has one', async () => {
    const own = 'Changed on the desktop: open it again.';
    const store = code.createProjectStore({...base, changedElsewhere: own});
    const project = made(store);
    await later();
    store.update(project.id, {items: []});
    expect(() => store.update(project.id, {items: []}, {expect: project.updatedAt})).toThrow(own);
  });
});

describe('electron/projects.cjs', () => {
  const STORE = require.resolve('../../electron/projects.cjs');
  const fresh = () => {
    delete require.cache[STORE];
    return require(STORE) as Store;
  };

  it('is the store a host gave, for every require of it', () => {
    const given = code.createProjectStore(base);
    code.provideProjectStore(given);
    try {
      expect(fresh()).toBe(given);
      expect(require(STORE)).toBe(given);
    } finally {
      code.provideProjectStore(null);
      delete require.cache[STORE];
    }
  });

  it('is a store over Electron otherwise, which asks Electron\'s parts as it uses them', () => {
    const home = path.join(root, 'electron-home');
    const electron = fakeElectron();
    (electron.app as {getPath: (name: string) => string}).getPath = () => home;
    const store = fresh();
    const project = made(store);
    expect(fs.existsSync(path.join(home, 'projects', project.id, 'project.json'))).toBe(true);
    delete require.cache[STORE];
  });

  it('says plainly what it needs where there is no Electron and no store was given', () => {
    // Outside Electron, require('electron') answers the path of its executable.
    fakeElectron('C:\\electron\\electron.exe');
    try {
      expect(() => fresh()).toThrow(/runs in the desktop app, or where its host gave a project store first/);
    } finally {
      fakeElectron();
      delete require.cache[STORE];
    }
  });

  it('refuses as a store what is not one', () => {
    expect(() => code.provideProjectStore({} as Store)).toThrow(TypeError);
    expect(code.providedProjectStore()).toBeNull();
  });
});
