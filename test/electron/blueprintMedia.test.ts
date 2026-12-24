/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// A placed design's blueprints (BLOK.CORE.BLUEPRINTS-MEDIA): the item designer keeps a version's PDF of sheets and its
// CSV cut list in the media folder as design-<id>-v<n>-blueprint.pdf and design-<id>-v<n>-cutlist.csv, and a piece
// placed from it names only the design's id and version. referencedMedia names them by the designer's rule on both
// sides, the main process's (electron/projects.cjs) and the page's (src/projects/format.ts), the same list; an export
// carries one that is there and does not count one that is not as lost (they are made on request), and an import
// writes them. Electron is faked (fakeElectron.cjs), its data folder one of the spec's own; the pieces are made up.
import fs from 'node:fs';
import {createRequire} from 'node:module';
import os from 'node:os';
import path from 'node:path';
import {afterAll, beforeEach, describe, expect, it} from 'vitest';
import {designBlueprintFiles, designBlueprintMedia} from '../../src/data/designModel';
import {optionalMedia as pageOptional, referencedMedia as pageReferenced} from '../../src/projects/format';
import {ProjectDocument} from '../../src/types/project';
import {reviveItems} from '../../src/ui/hooks/useItems';

const require = createRequire(import.meta.url);
type Fake = Record<string, Record<string, unknown>>;
const {fakeElectron, standard} = require('./fakeElectron.cjs') as {fakeElectron: (fake?: Fake) => Fake; standard: () => Fake};

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'blok-core-blueprints-'));
const electron = standard();
electron.app.getPath = () => home;
fakeElectron(electron);

type Doc = Record<string, unknown> & {id: string; items: Record<string, unknown>[]};
type Exported = {
  canceled: boolean;
  mediaCount?: number;
  missingMedia?: string[];
};
type Imported = {canceled: false; document: Doc; mediaWritten: number; mediaReused: number; mediaRenamed: number; mediaSkipped: number};
const projects = require('../../electron/projects.cjs') as unknown as {
  create: (input: Record<string, unknown>) => Doc;
  read: (id: string) => Doc;
  exportProject: (win: null, id: string, options: {mediaDir: string}) => Promise<Exported>;
  importProject: (win: null, options: {mediaDir: string}) => Promise<Imported | {canceled: true}>;
  referencedMedia: (document: unknown) => string[];
  optionalMedia: (document: unknown) => Set<string>;
  designBlueprintNames: (design: unknown) => string[];
};

afterAll(() => {
  fakeElectron();
  fs.rmSync(home, {recursive: true, force: true});
});

const mediaDir = path.join(home, 'media');
const floorplan = {source: 'generated', id: 'test-plan', label: 'Test plan'};
const plan = {rooms: [{id: 'room-study', name: 'Study'}]};

const PDF = 'design-shelf-3fa9c1-v2-blueprint.pdf';
const CSV = 'design-shelf-3fa9c1-v2-cutlist.csv';

/** A piece as a project stores it, with what the page needs to revive it: its size and where it stands. */
const piece = (extra: Record<string, unknown> = {}) => ({
  id: `piece-${Math.random().toString(16).slice(2, 10)}`,
  name: 'Wall shelf',
  dimensions: {width: 0.8, depth: 0.3, height: 1.8},
  placement: {x: 1, y: 1, rotation: 0},
  ...extra,
});
const designed = (version = 2, id = 'shelf-3fa9c1', extra: Record<string, unknown> = {}) => piece({design: {id, version}, ...extra});

/** The next export or import dialog answers with this file. */
function pointDialogsAt(file: string) {
  electron.dialog.showSaveDialog = () => Promise.resolve({canceled: false, filePath: file});
  electron.dialog.showOpenDialog = () => Promise.resolve({canceled: false, filePaths: [file]});
}

beforeEach(() => {
  fs.rmSync(path.join(home, 'projects'), {recursive: true, force: true});
  fs.rmSync(mediaDir, {recursive: true, force: true});
  fs.mkdirSync(mediaDir, {recursive: true});
});

describe('the names of a design version\'s blueprints', () => {
  it('are the designer\'s two files for a placed design, on both sides', () => {
    expect(projects.designBlueprintNames({id: 'shelf-3fa9c1', version: 2})).toEqual([PDF, CSV]);
    expect(designBlueprintFiles({id: 'shelf-3fa9c1', version: 2})).toEqual({pdf: PDF, csv: CSV});
  });

  it('are none for a piece without a design', () => {
    for (const design of [undefined, null, {}, 'shelf-3fa9c1']) {
      expect(projects.designBlueprintNames(design)).toEqual([]);
      expect(designBlueprintFiles(design as never)).toBeNull();
    }
    expect(projects.referencedMedia({items: [piece()]})).toEqual([]);
    expect(designBlueprintMedia([{design: undefined}, {design: null}])).toEqual([]);
  });

  it('are none for an id or a version the designer never makes', () => {
    const oddIds = ['../x', 'Upper', '', 'a'.repeat(42), '-shelf', 'shelf/3fa9c1', 'shelf 3fa9c1', 7];
    const oddVersions = [0, -1, 1.5, '1', 2 ** 60, Number.NaN, Number.POSITIVE_INFINITY, null];
    for (const id of oddIds) {
      expect(projects.designBlueprintNames({id, version: 1})).toEqual([]);
      expect(designBlueprintFiles({id, version: 1})).toBeNull();
    }
    for (const version of oddVersions) {
      expect(projects.designBlueprintNames({id: 'shelf-3fa9c1', version})).toEqual([]);
      expect(designBlueprintFiles({id: 'shelf-3fa9c1', version})).toBeNull();
    }
    // The longest id the designer makes still names its files.
    expect(projects.designBlueprintNames({id: 'a'.repeat(41), version: 1})).toHaveLength(2);
  });

  it('come once for two pieces of one version, and once per version', () => {
    const items = [designed(2), designed(2), designed(3)];
    const expected = [PDF, CSV, 'design-shelf-3fa9c1-v3-blueprint.pdf', 'design-shelf-3fa9c1-v3-cutlist.csv'];
    expect(projects.referencedMedia({items})).toEqual(expected);
    expect([...projects.optionalMedia({items})]).toEqual(expected);
    expect(designBlueprintMedia(reviveItems(items))).toEqual(expected);
  });

  it('are the same list on the main side and the page side, in the same order', () => {
    const items = [
      piece({imageFile: 'photo-chair.jpg', appearance: {source: 'photo-chair.jpg', version: 1, kind: 'cutout', cutoutFile: 'cutout-chair.png'}}),
      designed(2, 'shelf-3fa9c1', {model: {file: 'design-shelf-3fa9c1-v2.glb', source: 'design'}}),
      designed(2),
      designed(1, 'desk-00aa11', {imageFile: 'design-desk-00aa11-v1.png'}),
      designed(1, '../escape'),
      piece({model: {file: 'model-lamp.glb', source: 'photo-lamp.jpg'}}),
    ];
    const flooring = {'room-study': {imageFile: 'floor-oak.jpg'}};
    const stages = [{imageFile: 'plan-stage-1.png'}];
    const raw = {items, flooring, plan: {source: {stages}}};
    const main = projects.referencedMedia(raw);
    const page = pageReferenced({items: reviveItems(items), flooring, plan: {source: {stages}}} as unknown as Pick<ProjectDocument, 'items' | 'flooring'>);

    expect(main).toEqual(page);
    expect(main).toEqual(expect.arrayContaining([PDF, CSV, 'design-desk-00aa11-v1-blueprint.pdf', 'design-desk-00aa11-v1-cutlist.csv']));
    expect(main.some((file) => file.includes('escape'))).toBe(false);
    expect([...projects.optionalMedia(raw)]).toEqual([...pageOptional({items: reviveItems(items)})]);
  });
});

describe('an export', () => {
  it('lists none of a placed design\'s blueprints as missing when they were never made', async () => {
    const original = projects.create({name: 'Study', floorplan, plan, items: [designed(2)]});
    const file = path.join(home, 'no-blueprints.json');
    pointDialogsAt(file);

    const result = await projects.exportProject(null, original.id, {mediaDir});
    expect(result.canceled).toBe(false);
    expect(result.missingMedia).toEqual([]);
    const exported = JSON.parse(fs.readFileSync(file, 'utf8')) as {media: Record<string, unknown>; missingMedia: string[]};
    expect(exported.missingMedia).toEqual([]);
    expect(Object.keys(exported.media)).toEqual([]);
  });

  it('still lists a lost photo as missing beside them', async () => {
    const original = projects.create({name: 'Study', floorplan, plan, items: [designed(2, 'shelf-3fa9c1', {imageFile: 'photo-gone.jpg'})]});
    pointDialogsAt(path.join(home, 'lost-photo.json'));
    expect((await projects.exportProject(null, original.id, {mediaDir})).missingMedia).toEqual(['photo-gone.jpg']);
  });

  it('carries them when they are there, as a PDF and a CSV', async () => {
    fs.writeFileSync(path.join(mediaDir, PDF), '%PDF-1.7 sheets');
    fs.writeFileSync(path.join(mediaDir, CSV), 'part,length\nside,1800\n');
    const original = projects.create({name: 'Study', floorplan, plan, items: [designed(2)]});
    const file = path.join(home, 'with-blueprints.json');
    pointDialogsAt(file);

    const result = await projects.exportProject(null, original.id, {mediaDir});
    expect(result.mediaCount).toBe(2);
    expect(result.missingMedia).toEqual([]);
    const exported = JSON.parse(fs.readFileSync(file, 'utf8')) as {media: Record<string, {mimeType: string; data: string}>};
    expect(exported.media[PDF].mimeType).toBe('application/pdf');
    expect(exported.media[CSV].mimeType).toBe('text/csv');
    expect(Buffer.from(exported.media[CSV].data, 'base64').toString('utf8')).toBe('part,length\nside,1800\n');
  });
});

describe('an import', () => {
  /**
   * An export of one placed design (made by exportProject, from a media folder still empty), its media then set to
   * these files: the file the import dialog answers with next.
   */
  async function exportFile(name: string, media: Record<string, string>) {
    const original = projects.create({name: 'Study', floorplan, plan, items: [designed(2)]});
    const file = path.join(home, name);
    pointDialogsAt(file);
    await projects.exportProject(null, original.id, {mediaDir});
    const exported = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
    exported.media = Object.fromEntries(
      Object.entries(media).map(([entry, text]) => [entry, {mimeType: 'application/octet-stream', data: Buffer.from(text).toString('base64')}]),
    );
    fs.writeFileSync(file, JSON.stringify(exported));
  }

  async function imported(): Promise<Imported> {
    const result = await projects.importProject(null, {mediaDir});
    if (result.canceled) throw new Error('The import was cancelled.');
    return result;
  }

  it('writes a placed design\'s blueprints into the media folder', async () => {
    await exportFile('import-blueprints.json', {[PDF]: '%PDF-1.7 sheets', [CSV]: 'part,length\n'});
    const result = await imported();
    expect(result.mediaWritten).toBe(2);
    expect(fs.readFileSync(path.join(mediaDir, PDF), 'utf8')).toBe('%PDF-1.7 sheets');
    expect(fs.readFileSync(path.join(mediaDir, CSV), 'utf8')).toBe('part,length\n');
    expect(result.document.items[0].design).toEqual({id: 'shelf-3fa9c1', version: 2});
  });

  it('keeps this computer\'s blueprint when the name is taken by other bytes, and makes no copy nothing names', async () => {
    await exportFile('import-taken.json', {[PDF]: '%PDF-1.7 made there', [CSV]: 'part,length\n'});
    fs.writeFileSync(path.join(mediaDir, PDF), '%PDF-1.7 made here');
    const result = await imported();
    expect(result.mediaReused).toBe(1);
    expect(result.mediaRenamed).toBe(0);
    expect(fs.readFileSync(path.join(mediaDir, PDF), 'utf8')).toBe('%PDF-1.7 made here');
    expect(fs.readdirSync(mediaDir).sort()).toEqual([CSV, PDF].sort());
  });

  it('takes no blueprint the imported pieces do not name', async () => {
    const other = 'design-other-123456-v1-blueprint.pdf';
    await exportFile('import-stray.json', {[other]: '%PDF-1.7 stray'});
    const result = await imported();
    expect(result.mediaSkipped).toBe(1);
    expect(fs.existsSync(path.join(mediaDir, other))).toBe(false);
  });
});
