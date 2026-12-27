/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// An app's own part of a project that a desktop save does not send (registerProjectPart with a toSave that gives
// undefined and sentOnCreate false, as a list of wall switches is registered) in the web build's store: it is
// made with a project, kept by a save that does not hold it, written by one that does, and carried through a copy,
// an export and its import. The browser's storage and file picker are stood in for; the rooms are the library's
// sample plan.
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {browserStore} from './browserStore';
import {setWebShell} from '../app/shellBridge';
import {registerProjectPart} from './parts';
import {ProjectContent} from '../types/project';

registerProjectPart<unknown[]>({
  key: 'switches',
  revive: (raw) => (Array.isArray(raw) ? (raw as unknown[]) : []),
  empty: () => [],
  toSave: () => undefined,
  sentOnCreate: false,
});

const switches = [
  {id: 'sw-1', room: 'room-pantry', x: 1.25, y: 0.5, height: 1.1, lamps: ['lamp-a', 'lamp-b']},
  {id: 'sw-2', room: 'room-nook', x: 3, y: 2.75, height: 1.2, lamps: []},
];

let stored: Map<string, string>;
let downloaded: Blob | undefined;
let pickedText: string | null;

beforeEach(() => {
  stored = new Map();
  downloaded = undefined;
  pickedText = null;
  vi.stubGlobal('window', {
    localStorage: {
      get length() {
        return stored.size;
      },
      key: (index: number) => [...stored.keys()][index] ?? null,
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => void stored.set(key, value),
      removeItem: (key: string) => void stored.delete(key),
    },
  });
  vi.stubGlobal('document', {
    createElement: (tag: string) => {
      if (tag === 'a') return {click: () => {}};
      const handlers: Record<string, () => void> = {};
      const input = {
        files: undefined as unknown,
        addEventListener: (type: string, listener: () => void) => void (handlers[type] = listener),
        // The person picks the file as the dialog opens.
        click: () => {
          input.files = pickedText === null ? [] : [{text: () => Promise.resolve(pickedText)}];
          handlers.change?.();
        },
      };
      return input;
    },
  });
  vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
    downloaded = blob as Blob;
    return 'blob:test';
  });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
});

afterEach(() => {
  setWebShell(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** The project as the page gets it back, and as it is stored. */
async function opened(id: string) {
  const document = await browserStore.open(id);
  const raw = JSON.parse(stored.get(`blok-ai:project:${id}`) ?? 'null') as Record<string, unknown>;
  return {document: document as unknown as Record<string, unknown>, raw};
}

const withSwitches = (): Partial<ProjectContent> => ({switches}) as unknown as Partial<ProjectContent>;

describe('the web store', () => {
  it('makes a project with the part it is given', async () => {
    const created = await browserStore.create({name: 'Test flat', content: withSwitches()});
    const {document, raw} = await opened(created.id);
    expect(raw.switches).toEqual(switches);
    expect(document.switches).toEqual(switches);
  });

  it('keeps the part through a save that does not hold it', async () => {
    const created = await browserStore.create({name: 'Test flat', content: withSwitches()});
    const content = await browserStore.open(created.id);
    // The page's content without the part, and with it left undefined as a desktop save leaves it.
    const without = Object.fromEntries(Object.entries(content).filter(([key]) => key !== 'switches'));
    await browserStore.save(created.id, without as unknown as ProjectContent);
    expect((await opened(created.id)).raw.switches).toEqual(switches);

    await browserStore.save(created.id, {...without, switches: undefined} as unknown as ProjectContent);
    expect((await opened(created.id)).raw.switches).toEqual(switches);
  });

  it('writes the part when the page holds a changed one', async () => {
    const created = await browserStore.create({name: 'Test flat'});
    expect((await opened(created.id)).raw.switches).toEqual([]);

    const content = await browserStore.open(created.id);
    await browserStore.save(created.id, {...content, switches} as unknown as ProjectContent);
    expect((await opened(created.id)).raw.switches).toEqual(switches);
    expect((await opened(created.id)).document.switches).toEqual(switches);
  });

  it('carries the part into a copy', async () => {
    const created = await browserStore.create({name: 'Test flat', content: withSwitches()});
    await browserStore.duplicate(created.id);
    const copies = [...stored.entries()].filter(([key]) => key !== `blok-ai:project:${created.id}`);
    expect(copies).toHaveLength(1);
    expect((JSON.parse(copies[0][1]) as Record<string, unknown>).switches).toEqual(switches);
  });

  it('carries the part through an export and its import', async () => {
    const created = await browserStore.create({name: 'Test flat', content: withSwitches()});
    await browserStore.exportToFile(created.id);
    const exported = JSON.parse((await downloaded?.text()) ?? 'null') as {project: Record<string, unknown>};
    expect(exported.project.switches).toEqual(switches);

    pickedText = JSON.stringify(exported);
    const imported = await browserStore.importFromFile();
    if (!imported) throw new Error('Nothing was imported.');
    expect(imported.id).not.toBe(created.id);
    const {document, raw} = await opened(imported.id);
    expect(raw.switches).toEqual(switches);
    expect(document.switches).toEqual(switches);
  });

  it('lists a photo as missing from an export, and not a placed design\'s blueprints, which are made on request', async () => {
    // A piece placed from a design (BLOK.CORE.BLUEPRINTS-MEDIA): its version's PDF and cut list are named by the
    // design's id and version, and a browser has neither, as it has no photo.
    const shelf = {
      id: 'piece-shelf',
      name: 'Wall shelf',
      dimensions: {width: 0.8, depth: 0.3, height: 1.8},
      placement: {x: 1, y: 1, rotation: 0},
      imageFile: 'photo-shelf.jpg',
      design: {id: 'shelf-3fa9c1', version: 2},
    };
    const created = await browserStore.create({name: 'Test flat', content: {items: [shelf]} as unknown as Partial<ProjectContent>});
    const result = await browserStore.exportToFile(created.id);
    const exported = JSON.parse((await downloaded?.text()) ?? 'null') as {project: {items: {design?: unknown}[]}; missingMedia: string[]};
    expect(exported.project.items[0].design).toEqual({id: 'shelf-3fa9c1', version: 2});
    expect(exported.missingMedia).toEqual(['photo-shelf.jpg']);
    expect(result).toEqual({saved: true, missingMedia: 1});
  });

  it('asks the web shell where an export goes, and downloads nothing plainly when it took the file (AICP.CHROME.SHELL)', async () => {
    const saved: Array<{name: string; text: string}> = [];
    setWebShell({
      saveFile: async (blob, name) => {
        saved.push({name, text: await blob.text()});
        return true;
      },
    });
    const created = await browserStore.create({name: 'Test flat', content: withSwitches()});
    await browserStore.exportToFile(created.id);

    expect(saved.map((file) => file.name)).toEqual(['Test flat.blokai.json']);
    expect((JSON.parse(saved[0].text) as {project: Record<string, unknown>}).project.switches).toEqual(switches);
    expect(downloaded).toBeUndefined();
  });
});
