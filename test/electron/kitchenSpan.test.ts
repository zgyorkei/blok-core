/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// A project's kitchen keeps how wide each unit is (BLOK.CORE.KITCHEN-SPAN): Kitchen.span says how many of the plan's tiles
// a wide unit stands over, by the id of its first tile, and none (null) says every unit is one tile wide. The main
// process's copy of the kitchen's rules (electron/projects.cjs: cleanKitchen, kitchenAfter) keeps it as it keeps the tiles'
// order: an object of tile id to a whole number above one, nothing else, null where none is left; a save from the page
// says the whole span; a save that does not say (an older page) leaves the stored widths. Electron is faked
// (fakeElectron.cjs), its data folder one of the spec's own.
import fs from 'node:fs';
import {createRequire} from 'node:module';
import os from 'node:os';
import path from 'node:path';
import {afterAll, beforeEach, describe, expect, it} from 'vitest';

const require = createRequire(import.meta.url);
type Fake = Record<string, Record<string, unknown>>;
const {fakeElectron, standard} = require('./fakeElectron.cjs') as {fakeElectron: (fake?: Fake) => Fake; standard: () => Fake};

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'blok-core-kitchen-span-'));
const electron = standard();
electron.app.getPath = () => home;
fakeElectron(electron);

type Kitchen = {
  designs: {id: string; name: string}[];
  chosen: string | null;
  marks: Record<string, string>;
  layout: Record<string, string> | null;
  order: Record<string, string[]> | null;
  span: Record<string, number> | null;
  topRow: boolean | null;
};
type Doc = Record<string, unknown> & {id: string; kitchen?: Kitchen};
const projects = require('../../electron/projects.cjs') as unknown as {
  create: (input: Record<string, unknown>) => Doc;
  read: (id: string) => Doc;
  update: (id: string, patch: Record<string, unknown>) => {updatedAt: string};
  duplicate: (id: string) => Doc;
  exportProject: (win: null, id: string, options: {mediaDir: string}) => Promise<{canceled: boolean}>;
  importProject: (win: null, options: {mediaDir: string}) => Promise<{canceled: false; document: Doc} | {canceled: true}>;
  cleanKitchen: (value: unknown) => Kitchen;
};

afterAll(() => {
  fakeElectron();
  fs.rmSync(home, {recursive: true, force: true});
});

const mediaDir = path.join(home, 'media');
const floorplan = {source: 'generated', id: 'test-plan', label: 'Test plan'};
const plan = {rooms: [{id: 'room-kitchen', name: 'Kitchen'}]};

const finish = (colour: string) => ({colour, roughness: 0.5, metallic: 0, texture: null, across: 1, up: 1});
const design = (id = 'sample', name = 'Sample') => ({
  id,
  name,
  finishes: {base: finish('#c8c8c8'), wall: finish('#d8d8d8'), tall: finish('#c8c8c8'), top: finish('#444444'), splash: finish('#eeeeee'), lining: finish('#bbbbbb')},
});
const kitchen = (over: Record<string, unknown> = {}) => ({designs: [design()], chosen: 'sample', marks: {}, layout: null, order: null, topRow: null, ...over});

beforeEach(() => {
  fs.rmSync(path.join(home, 'projects'), {recursive: true, force: true});
  fs.rmSync(mediaDir, {recursive: true, force: true});
  fs.mkdirSync(mediaDir, {recursive: true});
});

describe('the widths a kitchen keeps (cleanKitchen)', () => {
  it('are the units that stand over more than one tile, by the id of the tile each starts at', () => {
    expect(projects.cleanKitchen(kitchen({span: {'fx_01:0': 2, 'fx_02:3': 3}})).span).toEqual({'fx_01:0': 2, 'fx_02:3': 3});
  });

  it('are null for a kitchen that has none, or says none', () => {
    expect(projects.cleanKitchen(kitchen()).span).toBeNull();
    expect(projects.cleanKitchen(kitchen({span: null})).span).toBeNull();
    expect(projects.cleanKitchen(kitchen({span: {}})).span).toBeNull();
  });

  it('drop whatever is not a whole number of tiles over one, and a tile that has no name', () => {
    const odd = {
      'fx_01:0': 2,
      'fx_01:1': 1,
      'fx_01:2': 0,
      'fx_01:3': -2,
      'fx_01:4': 2.5,
      'fx_01:5': '2',
      'fx_01:6': null,
      'fx_01:7': true,
      'fx_01:8': [2],
      'fx_01:9': {tiles: 2},
      'fx_01:10': Number.POSITIVE_INFINITY,
      'fx_01:11': 501,
      '': 3,
      ['x'.repeat(121)]: 3,
    };
    expect(projects.cleanKitchen(kitchen({span: odd})).span).toEqual({'fx_01:0': 2});
  });

  it('are null when nothing that is left can be read', () => {
    for (const span of [{'fx_01:0': 1}, {'fx_01:0': 'wide'}, [2, 3], 'fx_01:0', 2, true]) {
      expect(projects.cleanKitchen(kitchen({span})).span).toBeNull();
    }
  });

  it('keep the longest tile id and the widest run the rest of the kitchen allows', () => {
    const id = 'x'.repeat(120);
    expect(projects.cleanKitchen(kitchen({span: {[id]: 500}})).span).toEqual({[id]: 500});
  });

  it('leave the other fields as they were', () => {
    const read = projects.cleanKitchen(kitchen({span: {'fx_01:0': 2}, layout: {'fx_01:0': 'sink'}, order: {fx_01: ['fx_01:0']}, topRow: true}));
    expect(read.designs.map((d) => d.id)).toEqual(['sample']);
    expect(read.chosen).toBe('sample');
    expect([read.layout, read.order, read.topRow]).toEqual([{'fx_01:0': 'sink'}, {fx_01: ['fx_01:0']}, true]);
  });
});

describe('a project\'s kitchen in the store', () => {
  it('keeps its widths when it is created, cleaned, and a copy keeps them too', () => {
    const made = projects.create({name: 'Flat', floorplan, plan, kitchen: kitchen({span: {'fx_01:0': 2, 'fx_01:1': 1, '': 4}})});
    expect(made.kitchen?.span).toEqual({'fx_01:0': 2});
    expect(projects.read(made.id).kitchen?.span).toEqual({'fx_01:0': 2});
    expect(projects.duplicate(made.id).kitchen?.span).toEqual({'fx_01:0': 2});
  });

  it('stores a null span for a kitchen made with none', () => {
    const made = projects.create({name: 'Flat', floorplan, plan, kitchen: kitchen()});
    expect(projects.read(made.id).kitchen?.span).toBeNull();
  });

  it('takes the page\'s widths in a save, as it takes the order, and keeps the designs as they were', () => {
    const made = projects.create({name: 'Flat', floorplan, plan, kitchen: kitchen({designs: [design(), design('other', 'White fronts')]})});
    projects.update(made.id, {kitchen: {chosen: 'sample', layout: null, order: {fx_01: ['fx_01:1', 'fx_01:0']}, span: {'fx_01:1': 2}, topRow: null}});
    const stored = projects.read(made.id).kitchen!;
    expect(stored.span).toEqual({'fx_01:1': 2});
    expect(stored.order).toEqual({fx_01: ['fx_01:1', 'fx_01:0']});
    expect(stored.designs.map((d) => d.id)).toEqual(['sample', 'other']);
    expect(stored.chosen).toBe('sample');
  });

  it('cleans the page\'s widths as it cleans a stored kitchen\'s', () => {
    const made = projects.create({name: 'Flat', floorplan, plan, kitchen: kitchen()});
    projects.update(made.id, {kitchen: {chosen: 'sample', layout: null, order: null, span: {'fx_01:0': 3, 'fx_01:1': 1, 'fx_01:2': 1.5, '': 2}, topRow: null}});
    expect(projects.read(made.id).kitchen?.span).toEqual({'fx_01:0': 3});
  });

  it('is told by a save that says null that every unit is one tile wide again', () => {
    const made = projects.create({name: 'Flat', floorplan, plan, kitchen: kitchen({span: {'fx_01:0': 2}})});
    projects.update(made.id, {kitchen: {chosen: 'sample', layout: null, order: null, span: null, topRow: null}});
    expect(projects.read(made.id).kitchen?.span).toBeNull();
  });

  it('keeps the stored widths for a save that does not say (an older page), and not for one that says none', () => {
    const made = projects.create({name: 'Flat', floorplan, plan, kitchen: kitchen({span: {'fx_01:0': 2}})});
    projects.update(made.id, {kitchen: {chosen: 'sample', layout: null, order: null, topRow: true}});
    const after = projects.read(made.id).kitchen!;
    expect(after.span).toEqual({'fx_01:0': 2});
    expect(after.topRow).toBe(true);
    projects.update(made.id, {kitchen: {chosen: 'sample', layout: null, order: null, span: {}, topRow: true}});
    expect(projects.read(made.id).kitchen?.span).toBeNull();
  });

  it('makes a kitchen of a save that has only widths, and none of a save that has nothing to keep', () => {
    const none = projects.create({name: 'Flat', floorplan, plan});
    projects.update(none.id, {kitchen: {chosen: null, layout: null, order: null, span: null, topRow: null}});
    expect(projects.read(none.id).kitchen).toBeUndefined();

    const wide = projects.create({name: 'Flat', floorplan, plan});
    projects.update(wide.id, {kitchen: {chosen: null, layout: null, order: null, span: {'fx_01:0': 2}, topRow: null}});
    expect(projects.read(wide.id).kitchen).toEqual({designs: [], chosen: null, marks: {}, layout: null, order: null, span: {'fx_01:0': 2}, topRow: null});
  });

  it('reads a kitchen stored before widths existed, and writes none in it until a save says so', () => {
    const made = projects.create({name: 'Flat', floorplan, plan, kitchen: kitchen()});
    const file = path.join(home, 'projects', made.id, 'project.json');
    const older = JSON.parse(fs.readFileSync(file, 'utf8')) as {kitchen: Record<string, unknown>};
    delete older.kitchen.span;
    fs.writeFileSync(file, JSON.stringify(older));

    projects.update(made.id, {kitchen: {chosen: 'sample', layout: null, order: null, topRow: false}});
    expect(projects.read(made.id).kitchen?.span).toBeNull();
    projects.update(made.id, {kitchen: {chosen: 'sample', layout: null, order: null, span: {'fx_02:0': 2}, topRow: false}});
    expect(projects.read(made.id).kitchen?.span).toEqual({'fx_02:0': 2});
  });
});

describe('a kitchen\'s widths in an export and an import', () => {
  it('travel with the project, cleaned again on the way in', async () => {
    const original = projects.create({name: 'Flat', floorplan, plan, kitchen: kitchen({span: {'fx_01:0': 2, 'fx_02:1': 3}})});
    const file = path.join(home, 'with-widths.json');
    electron.dialog.showSaveDialog = () => Promise.resolve({canceled: false, filePath: file});
    electron.dialog.showOpenDialog = () => Promise.resolve({canceled: false, filePaths: [file]});

    expect((await projects.exportProject(null, original.id, {mediaDir})).canceled).toBe(false);
    const exported = JSON.parse(fs.readFileSync(file, 'utf8')) as {project: {kitchen: Kitchen}};
    expect(exported.project.kitchen.span).toEqual({'fx_01:0': 2, 'fx_02:1': 3});

    // A hand-edited file does not get odd widths into the project.
    exported.project.kitchen.span = {'fx_01:0': 2, 'fx_02:1': 0.5, 'fx_02:2': '3'} as unknown as Record<string, number>;
    fs.writeFileSync(file, JSON.stringify(exported));
    const result = await projects.importProject(null, {mediaDir});
    if (result.canceled) throw new Error('The import was cancelled.');
    expect(result.document.kitchen?.span).toEqual({'fx_01:0': 2});
    expect(projects.read(result.document.id).kitchen?.span).toEqual({'fx_01:0': 2});
  });

  it('are null for an import that has none', async () => {
    const original = projects.create({name: 'Flat', floorplan, plan, kitchen: kitchen()});
    const file = path.join(home, 'without-widths.json');
    electron.dialog.showSaveDialog = () => Promise.resolve({canceled: false, filePath: file});
    electron.dialog.showOpenDialog = () => Promise.resolve({canceled: false, filePaths: [file]});
    await projects.exportProject(null, original.id, {mediaDir});
    const exported = JSON.parse(fs.readFileSync(file, 'utf8')) as {project: {kitchen: Record<string, unknown>}};
    delete exported.project.kitchen.span;
    fs.writeFileSync(file, JSON.stringify(exported));
    const result = await projects.importProject(null, {mediaDir});
    if (result.canceled) throw new Error('The import was cancelled.');
    expect(result.document.kitchen?.span).toBeNull();
  });
});
