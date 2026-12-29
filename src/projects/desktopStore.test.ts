/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// The desktop store's part of the guard on two writers (BLOK.CORE.PROJECTS-NO-ELECTRON): each save names the updatedAt
// of the copy the page has and the page's own id; and the hook by which an app gives its own projects bridge or store
// (projects/index.ts), which the plan document's Open button reads too. The bridge is a spec's own; the names made up.
import {afterEach, describe, expect, it} from 'vitest';
import {planDocumentOpener, setWebPlanDocumentsBridge, type WebPlanDocumentsBridge} from '../app/planDocumentsBridge';
import {DesktopBridge, SaveGuard} from '../types/bridge';
import {createDesktopStore} from './desktopStore';
import {currentProjectStore, projectStore, setProjectStore, setProjectsBridge} from './index';

type Bridge = NonNullable<DesktopBridge['projects']>;
const ID = '0a1b2c3d-1111-4222-8333-444455556666';

function documentAt(updatedAt: string, name = 'Flat') {
  return {
    format: 'blok-ai/project',
    version: 8,
    id: ID,
    name,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt,
    floorplan: {source: 'generated', id: 'plan', label: 'Plan'},
    plan: {
      rooms: [{id: 'living', code: '01', polygon: [{x: 0, y: 0}, {x: 4, y: 0}, {x: 4, y: 3}], labelPosition: {x: 1, y: 1}}],
      boundingBox: {minX: 0, maxX: 4, minY: 0, maxY: 3},
    },
    items: [],
    itemMode: 'domestic',
    flooring: {},
  };
}

/** A bridge that keeps one project and answers each save with a later updatedAt; `behind` when told to. */
function fakeBridge() {
  const sent: Array<{patch: Record<string, unknown>; guard?: SaveGuard; sync?: boolean}> = [];
  let stamp = 1;
  const next = () => `2026-12-29T10:00:0${stamp++}.000Z`;
  const state = {behind: false, opened: [] as string[]};
  const bridge = {
    list: async () => [{id: ID, document: documentAt('2026-12-29T11:00:00.000Z')}],
    read: async () => documentAt('2026-12-29T10:00:00.000Z'),
    create: async () => documentAt('2026-12-29T09:00:00.000Z'),
    update: async (_id: string, patch: Record<string, unknown>, guard?: SaveGuard) => {
      sent.push({patch, guard});
      return state.behind ? {updatedAt: next(), behind: true} : {updatedAt: next()};
    },
    updateSync: (_id: string, patch: Record<string, unknown>, guard?: SaveGuard) => {
      sent.push({patch, guard, sync: true});
      return {ok: true as const};
    },
    duplicate: async () => documentAt('2026-12-29T12:00:00.000Z'),
    remove: async () => undefined,
    export: async () => ({canceled: true as const}),
    import: async () => ({canceled: true as const}),
    openDocument: async (id: string, file: string) => void state.opened.push(`${id}/${file}`),
  } as unknown as Bridge;
  return {bridge, sent, state};
}

const content = {items: [], itemMode: 'domestic', flooring: {}} as never;

describe('the desktop store\'s saves', () => {
  it('name the updatedAt of the copy the page opened, and move it on with each save of the page\'s', async () => {
    const {bridge, sent} = fakeBridge();
    const store = createDesktopStore(bridge);
    await store.open(ID);
    await store.save(ID, content);
    await store.save(ID, content);
    expect(sent[0].guard?.expect).toBe('2026-12-29T10:00:00.000Z');
    expect(sent[1].guard?.expect).toBe('2026-12-29T10:00:01.000Z');
    expect(sent[0].guard?.writer).toBeTruthy();
    expect(sent[1].guard?.writer).toBe(sent[0].guard?.writer);
  });

  it('keep the older copy\'s updatedAt after a rename taken behind another\'s change', async () => {
    const {bridge, sent, state} = fakeBridge();
    const store = createDesktopStore(bridge);
    await store.open(ID);
    state.behind = true;
    await store.rename(ID, 'New name');
    state.behind = false;
    await store.save(ID, content);
    expect(sent.map((s) => s.guard?.expect)).toEqual(['2026-12-29T10:00:00.000Z', '2026-12-29T10:00:00.000Z']);
  });

  it('never take the list\'s newer updatedAt for the open copy\'s', async () => {
    const {bridge, sent} = fakeBridge();
    const store = createDesktopStore(bridge);
    await store.open(ID);
    await store.list();
    store.saveSync(ID, content);
    expect(sent[0]).toMatchObject({sync: true, guard: {expect: '2026-12-29T10:00:00.000Z'}});
  });

  it('name nothing to expect for a project the page never had, so the save is taken as before', async () => {
    const {bridge, sent} = fakeBridge();
    await createDesktopStore(bridge).setItemMode(ID, 'industrial');
    expect(sent[0].guard?.expect).toBeUndefined();
  });

  it('are refused with the main process\'s sentence alone', async () => {
    const {bridge} = fakeBridge();
    const sentence = 'This project was changed in another window or in the browser since it was opened here.';
    (bridge as {update: unknown}).update = async () => {
      throw new Error(`Error invoking remote method 'projects:update': Error: ${sentence}`);
    };
    await expect(createDesktopStore(bridge).save(ID, content)).rejects.toThrow(new RegExp(`^${sentence}$`));
  });

  it('come with the bridge\'s openDocument where it has one, and none where it has none', async () => {
    const {bridge, state} = fakeBridge();
    await createDesktopStore(bridge).openDocument?.(ID, 'Plan.pdf');
    expect(state.opened).toEqual([`${ID}/Plan.pdf`]);
    const without = {...bridge, openDocument: undefined} as Bridge;
    expect(createDesktopStore(without).openDocument).toBeUndefined();
  });
});

describe('the store an app gives (projects/index)', () => {
  afterEach(() => {
    setProjectStore(null);
    setWebPlanDocumentsBridge(null);
    delete (globalThis as {window?: unknown}).window;
  });

  it('is the browser\'s own storage until an app gives one', () => {
    expect(currentProjectStore().kind).toBe('browser');
    expect(projectStore.kind).toBe('browser');
  });

  it('is the store over the bridge an app gave, through projectStore too, made after it loaded', async () => {
    const {bridge, sent} = fakeBridge();
    setProjectsBridge(bridge);
    expect(projectStore.kind).toBe('desktop');
    await projectStore.open(ID);
    await projectStore.save(ID, content);
    expect(sent[0].guard?.expect).toBe('2026-12-29T10:00:00.000Z');
    setProjectsBridge(null);
    expect(projectStore.kind).toBe('browser');
  });

  it('gives the plan document\'s Open button its bridge\'s openDocument, before the web bridge\'s', async () => {
    const opened: string[] = [];
    setWebPlanDocumentsBridge({openDocument: async (id: string, file: string) => void opened.push(`web ${id}/${file}`)} as unknown as WebPlanDocumentsBridge);
    await planDocumentOpener()?.(ID, 'Plan.pdf');
    const {bridge, state} = fakeBridge();
    setProjectsBridge(bridge);
    await planDocumentOpener()?.(ID, 'Plan.pdf');
    expect(opened).toEqual([`web ${ID}/Plan.pdf`]);
    expect(state.opened).toEqual([`${ID}/Plan.pdf`]);
  });

  it('is never used in the desktop app, whose own bridge stays the store\'s', async () => {
    const desktop = fakeBridge();
    const given = fakeBridge();
    (globalThis as {window?: unknown}).window = {desktop: {projects: desktop.bridge}};
    setProjectsBridge(given.bridge);
    await projectStore.open(ID);
    await projectStore.save(ID, content);
    expect(desktop.sent).toHaveLength(1);
    expect(given.sent).toHaveLength(0);
    expect(currentProjectStore()).toBe(currentProjectStore());
  });
});
