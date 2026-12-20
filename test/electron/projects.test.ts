/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// An app's own parts of a project (registerProjectPart, src/projects/parts.ts) in the desktop store: the main
// process cannot see the registry, so a part it has no field of its own for (an app's list of wall switches, here
// one called `switches`) must come through every path that makes or moves a whole project: create, a save, a copy,
// an export and its import. Electron is faked (fakeElectron.cjs), its data folder one of the spec's own; the rooms
// are made up.
import fs from 'node:fs';
import {createRequire} from 'node:module';
import os from 'node:os';
import path from 'node:path';
import {afterAll, beforeEach, describe, expect, it} from 'vitest';

const require = createRequire(import.meta.url);
type Fake = Record<string, Record<string, unknown>>;
const {fakeElectron, standard} = require('./fakeElectron.cjs') as {fakeElectron: (fake?: Fake) => Fake; standard: () => Fake};

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'blok-core-projects-'));
const electron = standard();
electron.app.getPath = () => home;
fakeElectron(electron);

type Doc = Record<string, unknown> & {id: string};
type Imported = {canceled: false; document: Doc; partsSkipped?: number};
const projects = require('../../electron/projects.cjs') as unknown as {
  create: (input: Record<string, unknown>) => Doc;
  read: (id: string) => Doc;
  update: (id: string, patch: Record<string, unknown>) => unknown;
  duplicate: (id: string) => Doc;
  exportProject: (win: null, id: string, options: {mediaDir: string}) => Promise<{canceled: boolean; filePath?: string}>;
  importProject: (win: null, options: {mediaDir: string}) => Promise<Imported | {canceled: true}>;
  carriedParts: (source: unknown) => {parts: Record<string, unknown>; skipped: string[]};
};

afterAll(() => {
  fakeElectron();
  fs.rmSync(home, {recursive: true, force: true});
});

const mediaDir = path.join(home, 'media');
const floorplan = {source: 'generated', id: 'test-plan', label: 'Test plan'};
const plan = {rooms: [{id: 'room-pantry', name: 'Pantry'}, {id: 'room-nook', name: 'Reading nook'}]};
// What an app stores in a part is its own business: the specs only need it to be JSON with some shape to lose.
const switches = [
  {id: 'sw-1', room: 'room-pantry', x: 1.25, y: 0.5, height: 1.1, lamps: ['lamp-a', 'lamp-b']},
  {id: 'sw-2', room: 'room-nook', x: 3, y: 2.75, height: 1.2, lamps: []},
];

const made = (extra: Record<string, unknown> = {}) => projects.create({name: 'Test flat', floorplan, plan, ...extra});

/** The next export or import dialog answers with this file. */
function pointDialogsAt(file: string) {
  electron.dialog.showSaveDialog = () => Promise.resolve({canceled: false, filePath: file});
  electron.dialog.showOpenDialog = () => Promise.resolve({canceled: false, filePaths: [file]});
}

beforeEach(() => {
  fs.rmSync(path.join(home, 'projects'), {recursive: true, force: true});
});

describe('create', () => {
  it('writes the parts it is given to carry, as they are', () => {
    const created = made({carried: {switches}});
    expect(created.switches).toEqual(switches);
    expect(projects.read(created.id).switches).toEqual(switches);
  });

  it('writes none when it is given none', () => {
    expect('switches' in made()).toBe(false);
  });

  it('never lets a carried part take the place of one it writes itself', () => {
    const created = made({carried: {id: 'someone-else', name: 'Not this', version: 1, items: ['x'], lamps: {all: true}, switches}});
    expect(created.id).not.toBe('someone-else');
    expect(created.name).toBe('Test flat');
    expect(created.items).toEqual([]);
    // The lamps are the main process's own field, cleaned from the input's, not carried.
    expect('lamps' in created).toBe(false);
    expect(created.switches).toEqual(switches);
  });
});

describe('a save', () => {
  it('keeps the part when it is not told of it', () => {
    const created = made({carried: {switches}});
    projects.update(created.id, {name: 'Renamed', items: []});
    const saved = projects.read(created.id);
    expect(saved.name).toBe('Renamed');
    expect(saved.switches).toEqual(switches);
  });
});

describe('a copy', () => {
  it('has the parts of the project it was made from', () => {
    const copy = projects.duplicate(made({carried: {switches}}).id);
    expect(projects.read(copy.id).switches).toEqual(switches);
  });
});

describe('an export and its import', () => {
  it('carry the part through, and the imported project is a new one', async () => {
    const original = made({carried: {switches}});
    const file = path.join(home, 'round-trip.json');
    pointDialogsAt(file);

    expect((await projects.exportProject(null, original.id, {mediaDir})).canceled).toBe(false);
    const exported = JSON.parse(fs.readFileSync(file, 'utf8')) as {project: Doc};
    expect(exported.project.switches).toEqual(switches);

    const result = await projects.importProject(null, {mediaDir});
    if (result.canceled) throw new Error('The import was cancelled.');
    expect(result.document.id).not.toBe(original.id);
    expect(result.document.switches).toEqual(switches);
    expect(result.partsSkipped).toBe(0);
    expect(projects.read(result.document.id).switches).toEqual(switches);
  });

  it('carry a bare project.json\'s parts too, and leave out what is not a part', async () => {
    const file = path.join(home, 'bare.json');
    const stored = {...made({carried: {switches}}), id: 'ignored'};
    // A key that is no name in code, one that is too large, and a function-free value of each kind that is fine.
    const bare = {...stored, 'not a name': [1], huge: 'x'.repeat(3 * 1024 * 1024), note: 'plain', count: 0, flag: false, none: null};
    fs.writeFileSync(file, JSON.stringify(bare));
    pointDialogsAt(file);

    const result = await projects.importProject(null, {mediaDir});
    if (result.canceled) throw new Error('The import was cancelled.');
    expect(result.document.switches).toEqual(switches);
    expect(result.document).toMatchObject({note: 'plain', count: 0, flag: false, none: null});
    expect('not a name' in result.document).toBe(false);
    expect('huge' in result.document).toBe(false);
    expect(result.partsSkipped).toBe(2);
  });
});

describe('carriedParts', () => {
  it('takes the fields a project does not have an own writer for, as plain JSON', () => {
    const {parts, skipped} = projects.carriedParts({name: 'x', items: [], lamps: {}, switches, extra: {a: [1, 2]}, gone: undefined});
    expect(Object.keys(parts)).toEqual(['switches', 'extra']);
    expect(parts.switches).toEqual(switches);
    expect(parts.switches).not.toBe(switches);
    expect(skipped).toEqual([]);
  });

  it('refuses keys that mean something to an object, and stops at the total allowed', () => {
    const big = 'y'.repeat(1.5 * 1024 * 1024);
    const {parts, skipped} = projects.carriedParts({constructor: {a: 1}, __proto__x: 1, one: big, two: big, three: big, four: big, five: big, six: big});
    expect(skipped).toEqual(expect.arrayContaining(['constructor', '__proto__x']));
    expect(Object.keys(parts).length).toBe(5);
    expect(skipped.length).toBe(3);
  });

  it('takes nothing from what is not an object', () => {
    for (const source of [undefined, null, 'switches', 7, [switches]]) expect(projects.carriedParts(source)).toEqual({parts: {}, skipped: []});
  });
});
