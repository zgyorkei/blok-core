/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// What an app adds to the library's Electron side, and what the library refuses of it: a module's bridge merged
// into the page's (shell.cjs, bridgeSpec.cjs) and the preload that builds it, a tool set of its own on the MCP
// server (mcp/tools.cjs), a kind of Blender job (blender/jobs.cjs), a kind of report (diagnostics.cjs). Each
// registry takes a new name once and stops at a name given twice. Electron is faked (fakeElectron.cjs), its data
// folder one of the spec's own.
import fs from 'node:fs';
import {createRequire} from 'node:module';
import os from 'node:os';
import path from 'node:path';
import {afterAll, describe, expect, it} from 'vitest';

const require = createRequire(import.meta.url);
// Electron's fake is a plain object of plain objects: a spec swaps in what it needs, so it is typed loosely.
type Fake = Record<string, Record<string, unknown>>;
const {fakeElectron, standard} = require('./fakeElectron.cjs') as {fakeElectron: (fake?: Fake) => Fake; standard: () => Fake};

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'blok-core-contracts-'));
const electron = standard();
electron.app.getPath = () => home;
fakeElectron(electron);

const shell = require('../../electron/shell.cjs') as typeof import('../../electron/shell.cjs');
const {invoke, listen, send, sendSync, url, isLeaf} = require('../../electron/bridgeSpec.cjs') as typeof import('../../electron/bridgeSpec.cjs');
const {createTools, registerToolSet, toolSets} = require('../../electron/mcp/tools.cjs') as typeof import('../../electron/mcp/tools.cjs');
const jobs = require('../../electron/blender/jobs.cjs') as typeof import('../../electron/blender/jobs.cjs');
const blender = require('../../electron/blender/index.cjs') as typeof import('../../electron/blender/index.cjs');
const diagnostics = require('../../electron/diagnostics.cjs') as typeof import('../../electron/diagnostics.cjs');

afterAll(() => {
  fakeElectron();
  fs.rmSync(home, {recursive: true, force: true});
});

describe('the bridge', () => {
  // A bridge tree: branches of leaves, a leaf being {$: kind, channel}.
  type Tree = Record<string, Record<string, unknown>>;
  const libraryModules = () => shell.libraryModules() as object[];
  const library = () => shell.bridgeOf(libraryModules()) as Tree;

  it('merges every library module\'s bridge into one tree, each channel offered once', () => {
    const tree = library();
    expect(Object.keys(tree).length).toBeGreaterThan(3);
    const channels = shell.bridgeChannels(tree).map((entry: {channel: string}) => entry.channel);
    expect(channels.length).toBeGreaterThan(10);
    expect(new Set(channels).size).toBe(channels.length);
    expect(channels).not.toContain(shell.BRIDGE_CHANNEL);
  });

  it('adds an app module\'s branch, and a leaf of its own under a library branch', () => {
    const tree = library();
    const [branch] = Object.keys(tree).filter((key) => !isLeaf(tree[key]));
    const garden = {id: 'garden', bridge: {garden: {plant: invoke('garden:plant'), onGrown: listen('garden:grown')}, [branch]: {gardenNote: send('garden:note')}}};
    const merged = shell.bridgeOf([...libraryModules(), garden]) as Tree;
    expect(merged.garden).toEqual({plant: {$: 'invoke', channel: 'garden:plant'}, onGrown: {$: 'listen', channel: 'garden:grown'}});
    expect(merged[branch].gardenNote).toEqual({$: 'send', channel: 'garden:note'});
    // The library's own leaves under that branch are all still there.
    expect(Object.keys(merged[branch])).toEqual(expect.arrayContaining(Object.keys(tree[branch])));
  });

  it('refuses a leaf offered twice, saying where', () => {
    const tree = library();
    const [branch] = Object.keys(tree).filter((key) => !isLeaf(tree[key]) && Object.values(tree[key]).some(isLeaf));
    const [taken] = Object.keys(tree[branch]).filter((key) => isLeaf(tree[branch][key]));
    const clash = {id: 'clash', bridge: {[branch]: {[taken]: invoke('clash:it')}}};
    expect(() => shell.bridgeOf([...libraryModules(), clash])).toThrow(`desktop.${branch}.${taken} is offered twice.`);
    // A branch where the library has a leaf, or a leaf where it has a branch, is offered twice too.
    expect(() => {
      shell.mergeBridge({a: {b: invoke('x')}}, {a: invoke('y')});
    }).toThrow('desktop.a is offered twice.');
    expect(() => {
      shell.mergeBridge({a: invoke('x')}, {a: {b: invoke('y')}});
    }).toThrow('desktop.a is offered twice.');
  });

  it('registers an app module once, with its id, and lists it after the library\'s', () => {
    expect(() => {
      shell.registerModule({bridge: {}});
    }).toThrow('A module needs its id.');
    const garden = shell.registerModule({id: 'garden-spec', bridge: {gardenSpec: {ping: invoke('garden-spec:ping')}}}) as object;
    expect(() => {
      shell.registerModule({id: 'garden-spec'});
    }).toThrow('A module garden-spec is registered already.');
    const all = shell.allModules();
    expect(all.at(-1)).toBe(garden);
    expect(all.slice(0, -1).map((module: {id: string}) => module.id)).toEqual((libraryModules() as {id: string}[]).map((module) => module.id));
  });

  it('is built by the preload from the tree the main process sends, each leaf its kind of call', async () => {
    const calls: unknown[][] = [];
    const listeners = new Map<string, (...args: unknown[]) => void>();
    // What the preload hands the page: a call for each kind of leaf.
    type Desktop = {
      garden: {plant: (...args: unknown[]) => Promise<unknown>; note: (...args: unknown[]) => void; now: () => unknown; onGrown: (handler: (...args: unknown[]) => void) => () => void};
      media: (name: string) => string;
    };
    let exposed = {} as Desktop;
    const tree = {
      garden: {plant: invoke('garden:plant'), note: send('garden:note'), now: sendSync('garden:now'), onGrown: listen('garden:grown')},
      media: url('app://local/media/'),
      limits: {maxBeds: 4},
    };
    const fake = standard();
    fake.ipcRenderer = {
      invoke: (...args: unknown[]) => Promise.resolve((calls.push(['invoke', ...args]), 'planted')),
      send: (...args: unknown[]) => void calls.push(['send', ...args]),
      sendSync: (channel: string, ...args: unknown[]) => (channel === shell.BRIDGE_CHANNEL ? {bridge: tree} : (calls.push(['sendSync', channel, ...args]), 'noon')),
      on: (channel: string, handler: (...args: unknown[]) => void) => void listeners.set(channel, handler),
      removeListener: (channel: string, handler: (...args: unknown[]) => void) => void (listeners.get(channel) === handler && listeners.delete(channel)),
    };
    fake.contextBridge = {exposeInMainWorld: (name: string, api: Desktop) => void (name === 'desktop' && (exposed = api))};
    fakeElectron(fake);
    try {
      delete require.cache[require.resolve('../../electron/preload.cjs')];
      require('../../electron/preload.cjs');
    } finally {
      fakeElectron(electron);
    }
    expect(exposed).toMatchObject({isElectron: true, platform: process.platform, limits: {maxBeds: 4}});
    expect(await exposed.garden.plant('rose', 2)).toBe('planted');
    exposed.garden.note('watered');
    expect(exposed.garden.now()).toBe('noon');
    const heard: unknown[] = [];
    const stop = exposed.garden.onGrown((...args: unknown[]) => heard.push(args));
    listeners.get('garden:grown')?.({}, 'rose', 3);
    stop();
    expect(listeners.has('garden:grown')).toBe(false);
    expect(heard).toEqual([['rose', 3]]);
    expect(exposed.media('a b.png')).toBe('app://local/media/a%20b.png');
    expect(calls).toEqual([
      ['invoke', 'garden:plant', 'rose', 2],
      ['send', 'garden:note', 'watered'],
      ['sendSync', 'garden:now'],
    ]);
  });
});

describe('the MCP server\'s tool sets', () => {
  const tool = (name: string) => ({name, description: `${name}.`, inputSchema: {type: 'object'}, run: () => Promise.resolve({})});
  const names = (tools: {name: string}[]) => tools.map((entry) => entry.name);

  it('adds an app\'s tools after the library\'s', () => {
    const library = names(createTools({core: {}}, []));
    expect(library).toContain('list_projects');
    const garden = {id: 'garden', tools: () => [tool('plant_bed'), tool('water_bed')]};
    expect(names(createTools({core: {}}, [garden]))).toEqual([...library, 'plant_bed', 'water_bed']);
  });

  it('stops at a tool name offered twice, across sets or against the library', () => {
    const a = {id: 'a', tools: () => [tool('plant_bed')]};
    const b = {id: 'b', tools: () => [tool('plant_bed')]};
    expect(() => createTools({core: {}}, [a, b])).toThrow('The tool plant_bed (tool set b) is offered twice.');
    const shadow = {id: 'shadow', tools: () => [tool('list_projects')]};
    expect(() => createTools({core: {}}, [shadow])).toThrow('The tool list_projects (tool set shadow) is offered twice.');
  });

  it('registers a tool set once, by a well-formed id, with its tools', () => {
    const before = toolSets().length;
    registerToolSet({id: 'garden-spec', tools: () => [tool('garden_spec')], instructions: 'Gardens.'});
    expect(toolSets().map((set: {id: string}) => set.id).slice(before)).toEqual(['garden-spec']);
    expect(() => registerToolSet({id: 'garden-spec', tools: () => []})).toThrow('The tool set garden-spec is registered twice.');
    expect(() => registerToolSet({id: 'Garden', tools: () => []})).toThrow(/lower-case letters, digits and hyphens/);
    expect(() => registerToolSet({id: 'no-tools'})).toThrow('The tool set no-tools has no tools(ctx, kit).');
    expect(() => registerToolSet({id: 'bad-serve', tools: () => [], serve: 'yes'})).toThrow(/serve is a function/);
    // The registered set's tools are among the server's own now.
    expect(names(createTools({core: {}}))).toContain('garden_spec');
  });
});

describe('the Blender job kinds', () => {
  const script = path.join(home, 'garden.py');
  fs.writeFileSync(script, '# A made-up job script for the spec.\n');
  // The module's own options default to null, which reads as "nothing else", so say what they take.
  type Options = {keyed: object; files: Record<string, string>; samples?: number; meta?: object};
  const prepareJob = jobs.prepareJob as (kind: string, options: Options) => {key: string; dir: string; cached: boolean};

  it('starts with the render kind, and refuses a kind that is not well formed or is there already', () => {
    expect(() => jobs.registerJobKind({id: 'render', script: 'render.py', marker: 'other.json'})).toThrow('A job kind render is registered already.');
    expect(() => jobs.registerJobKind({id: 'Garden', script: 'garden.py', marker: 'garden.json'})).toThrow("Garden is not a job kind's id.");
    expect(() => jobs.registerJobKind({id: 'garden', script: 'garden.js', marker: 'garden.json'})).toThrow('The job kind garden needs its script.');
    expect(() => jobs.registerJobKind({id: 'garden', script: 'garden.py', marker: '../garden.json'})).toThrow('The job kind garden needs the file that marks its folder.');
    expect(() => jobs.registerJobKind({id: 'garden', script: 'garden.py', marker: 'scene.json'})).toThrow("Another job kind's folder is marked by scene.json.");
  });

  it('prepares an app\'s job in a folder its marker names, and keeps a finished one', () => {
    blender.registerScript('garden.py', {file: script});
    jobs.registerJobKind({id: 'garden', script: 'garden.py', marker: 'garden.json'});
    expect(() => jobs.registerJobKind({id: 'garden', script: 'garden.py', marker: 'beds.json'})).toThrow('A job kind garden is registered already.');
    expect(() => jobs.prepareJob('orchard', {keyed: {}, files: {'orchard.json': '{}'}})).toThrow('There is no job kind orchard.');
    expect(() => jobs.prepareJob('garden', {keyed: {}, files: {}})).toThrow('A garden job is marked by its garden.json.');

    const first = prepareJob('garden', {keyed: {beds: 2}, samples: 16, files: {'garden.json': '{"beds":2}'}, meta: {what: 'two beds'}});
    expect(first.cached).toBe(false);
    expect(first.dir).toBe(path.join(home, 'blender-jobs', first.key));
    expect(fs.readdirSync(first.dir).sort()).toEqual(['garden.json', 'meta.json']);
    expect(JSON.parse(fs.readFileSync(path.join(first.dir, 'meta.json'), 'utf8'))).toEqual({what: 'two beds', samples: 16});
    expect(jobs.kindIn(first.dir)).toMatchObject({id: 'garden', script: 'garden.py', marker: 'garden.json'});

    // Not rendered yet: prepared afresh, under the same key.
    expect(jobs.prepareJob('garden', {keyed: {beds: 2}, files: {'garden.json': '{}'}})).toMatchObject({key: first.key, cached: false});
    fs.writeFileSync(path.join(first.dir, 'full.png'), '');
    expect(jobs.prepareJob('garden', {keyed: {beds: 2}, files: {'garden.json': '{}'}})).toEqual({key: first.key, dir: first.dir, cached: true});
    // Something else keyed, or the script changed, is another job.
    expect(jobs.prepareJob('garden', {keyed: {beds: 3}, files: {'garden.json': '{}'}}).key).not.toBe(first.key);
    expect(jobs.scriptHash('garden.py')).toMatch(/^[0-9a-f]{40}$/);
    expect(() => {
      jobs.scriptHash('orchard.py');
    }).toThrow('There is no script orchard.py.');
  });
});

describe('the report kinds', () => {
  it('refuses a kind that is not well formed, is there already, or does not say what the drawing is', () => {
    expect(() => diagnostics.registerReportKind('flat', {drawing: 'flat', where: []})).toThrow('The report kind flat is registered twice.');
    expect(() => diagnostics.registerReportKind('Site Plan', {drawing: 'site plan', where: []})).toThrow(/lower-case letters, digits and hyphens/);
    expect(() => diagnostics.registerReportKind('site', {drawing: 'site plan'})).toThrow('The report kind site needs drawing and where.');
  });

  it('asks about an app\'s kind of drawing with what the app said of it, the flat\'s tests and its own', () => {
    diagnostics.registerReportKind('garden', {
      drawing: 'garden plan',
      where: ['- garden_read.py: the beds and paths read off the sheet.'],
      addCase: 'npm run regress -- add-garden <pdf> <case> "what it is"',
      tests: ['python -I garden_test.py'],
    });
    expect(() => diagnostics.registerReportKind('garden', {drawing: 'garden plan', where: []})).toThrow('The report kind garden is registered twice.');
    const prompt = diagnostics.promptFor({kind: 'Garden', name: 'Plot'}, {reading: {tool: 'test'}}, {kind: 'garden'});
    expect(prompt).toContain('read a garden plan with');
    expect(prompt).toContain('- garden_read.py: the beds and paths read off the sheet.');
    expect(prompt).toContain('npm run regress -- add-garden <pdf> <case> "what it is"');
    expect(prompt).toContain('python -I garden_test.py');
    expect(prompt).toContain('test_layers.py');
    // A report that names no kind, or one nobody registered, is about a flat's sheet.
    const flat = diagnostics.promptFor({kind: 'Flat', name: 'Plan'}, {reading: {tool: 'test'}}, {kind: 'orchard'});
    expect(flat).toContain("read a flat's plan sheet with");
    expect(flat).not.toContain('garden');
  });
});
