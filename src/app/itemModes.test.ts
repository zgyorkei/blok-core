/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// BLOKCORE.ITEMMODE-SWITCH: an app fixes the kind of project by `itemModes` in its identity, and the views leave
// out the Domestic or Industrial switch. Nothing set is what the library always did: both kinds, the switch shown.
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import type {AppIdentity} from './identity';
import type {ProjectSummary} from '../types/project';

// The first import of the views pulls in the whole UI tree, which is slow on a cold transform cache.
vi.setConfig({testTimeout: 60_000});

const SHED: AppIdentity = {
  name: 'SHED.IO',
  appId: 'io.shed.app',
  dataFolder: 'shed-io',
  icon: 'shed.svg',
  title: 'SHED.IO',
  mcpName: 'shed-io',
  port: 3100,
};

// Each spec imports the registries afresh, with nothing registered.
const fresh = async () => ({
  identity: await import('./identity'),
  modes: await import('./itemModes'),
  switchView: await import('../ui/projects/ItemModeSwitch'),
  card: await import('../ui/projects/ProjectCard'),
});

const SUMMARY = {
  id: 'p1',
  name: 'A unit',
  itemMode: 'industrial',
  planLabel: 'Unit 1',
  netArea: 120,
  pieceCount: 3,
  flooredRooms: 1,
  totals: [],
  unpricedCount: 0,
  updatedAt: '2026-12-01T10:00:00.000Z',
  // No plan to draw: the thumbnail shows "No preview", which is all these specs need of it.
  outline: null,
  footprints: [],
} as unknown as ProjectSummary;

const switchHtml = (views: Awaited<ReturnType<typeof fresh>>) =>
  renderToStaticMarkup(createElement(views.switchView.ItemModeSwitch, {value: 'domestic', onChange: () => {}, label: 'Type of the new project'}));

const cardHtml = (views: Awaited<ReturnType<typeof fresh>>) =>
  renderToStaticMarkup(
    createElement(views.card.ProjectCard, {
      summary: SUMMARY,
      busy: false,
      deleteGoesToTrash: false,
      onOpen: () => {},
      onRename: () => {},
      onItemMode: () => {},
      onDuplicate: () => {},
      onExport: () => {},
      onDelete: () => {},
    }),
  );

describe('which kinds of project an app offers (identity.itemModes)', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('offers both, with no choice made for the user, when no identity is registered', async () => {
    const {modes} = await fresh();
    expect(modes.allowedItemModes()).toEqual(['domestic', 'industrial']);
    expect(modes.fixedItemMode()).toBeNull();
    expect(modes.choosesItemMode()).toBe(true);
    expect(modes.startingItemMode()).toBe('domestic');
  });

  it('offers both when the identity names none, as before', async () => {
    const {identity, modes} = await fresh();
    identity.registerAppIdentity(SHED);
    expect(modes.allowedItemModes()).toEqual(['domestic', 'industrial']);
    expect(modes.choosesItemMode()).toBe(true);
    expect(modes.startingItemMode()).toBe('domestic');
  });

  it('offers both when the identity names both, in either order', async () => {
    const {identity, modes} = await fresh();
    identity.registerAppIdentity({...SHED, itemModes: ['industrial', 'domestic']});
    expect(modes.allowedItemModes()).toEqual(['domestic', 'industrial']);
    expect(modes.fixedItemMode()).toBeNull();
    expect(modes.choosesItemMode()).toBe(true);
  });

  it('fixes the kind when the identity names one: industrial', async () => {
    const {identity, modes} = await fresh();
    identity.registerAppIdentity({...SHED, itemModes: ['industrial']});
    expect(modes.allowedItemModes()).toEqual(['industrial']);
    expect(modes.fixedItemMode()).toBe('industrial');
    expect(modes.choosesItemMode()).toBe(false);
    expect(modes.startingItemMode()).toBe('industrial');
    expect(modes.offersItemMode('industrial')).toBe(true);
    expect(modes.offersItemMode('domestic')).toBe(false);
  });

  it('fixes the kind when the identity names one: domestic', async () => {
    const {identity, modes} = await fresh();
    identity.registerAppIdentity({...SHED, itemModes: ['domestic', 'domestic']});
    expect(modes.fixedItemMode()).toBe('domestic');
    expect(modes.startingItemMode()).toBe('domestic');
    expect(modes.offersItemMode('industrial')).toBe(false);
  });

  it('follows an identity registered again', async () => {
    const {identity, modes} = await fresh();
    identity.registerAppIdentity({...SHED, itemModes: ['industrial']});
    identity.registerAppIdentity(SHED);
    expect(modes.choosesItemMode()).toBe(true);
  });

  it.each([[[]], [['commercial']], [['industrial', 'office']], ['industrial'], [null]])('refuses itemModes %j', async (itemModes) => {
    const {identity} = await fresh();
    expect(() => identity.registerAppIdentity({...SHED, itemModes} as unknown as AppIdentity)).toThrow(/itemModes lists 'domestic', 'industrial' or both/);
  });

  it.each([[[1]], [['industrial', 1]], [[null]]])('turns away a non-string in itemModes %j with a TypeError', async (itemModes) => {
    const {identity} = await fresh();
    expect(() => identity.registerAppIdentity({...SHED, itemModes} as unknown as AppIdentity)).toThrow(TypeError);
  });

  it('is plain data: it survives JSON, as the shared identity file would carry it', async () => {
    const {identity, modes} = await fresh();
    identity.registerAppIdentity(JSON.parse(JSON.stringify({...SHED, itemModes: ['industrial']})));
    expect(modes.fixedItemMode()).toBe('industrial');
  });
});

describe('the Domestic or Industrial switch', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('is shown, labelled by its caller, when nothing is set', async () => {
    const views = await fresh();
    views.identity.registerAppIdentity(SHED);
    const html = switchHtml(views);
    expect(html).toContain('role="radiogroup"');
    expect(html).toContain('aria-label="Type of the new project"');
    expect(html).toContain('Domestic');
    expect(html).toContain('Industrial');
  });

  it("is shown on a project's card, in its own wrapper, when nothing is set", async () => {
    const views = await fresh();
    views.identity.registerAppIdentity(SHED);
    const html = cardHtml(views);
    expect(html).toContain('data-testid="project-item-mode"');
    expect(html).toContain('role="radiogroup"');
  });

  it('is shown when both kinds are named', async () => {
    const views = await fresh();
    views.identity.registerAppIdentity({...SHED, itemModes: ['domestic', 'industrial']});
    expect(switchHtml(views)).toContain('role="radiogroup"');
    expect(cardHtml(views)).toContain('data-testid="project-item-mode"');
  });

  it.each([['industrial' as const], ['domestic' as const]])('is left out, with the card\'s wrapper, when only %s is offered', async (kind) => {
    const views = await fresh();
    views.identity.registerAppIdentity({...SHED, itemModes: [kind]});
    expect(switchHtml(views)).toBe('');
    const html = cardHtml(views);
    expect(html).not.toContain('radiogroup');
    expect(html).not.toContain('project-item-mode');
    expect(html).not.toMatch(/Domestic|Industrial/);
    // The rest of the card is there.
    expect(html).toContain('A unit');
    expect(html).toContain('3 items');
  });
});
