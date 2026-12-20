/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/** Projects as files in the desktop app's data folder, through the preload bridge. */

import {DesktopBridge} from '../types/bridge';
import {carriedParts, sentParts} from './parts';
import {ProjectDocument} from '../types/project';
import {listEntryFor, parseProjectDocument} from './format';
import {ProjectStore, withPlan} from './store';

type Bridge = NonNullable<DesktopBridge['projects']>;

/** Electron wraps a rejected handler's message; keep only the part meant for people. */
function readable(error: unknown): Error {
  const message = error instanceof Error ? error.message : String(error);
  return new Error(message.replace(/^Error invoking remote method '[^']+': (?:\w*Error: )?/, ''));
}

async function call<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    throw readable(error);
  }
}

function checked(raw: unknown): ProjectDocument {
  const id = raw && typeof raw === 'object' ? (raw as {id?: unknown}).id : undefined;
  const parsed = parseProjectDocument(raw, typeof id === 'string' ? id : '');
  if (!parsed.ok) throw new Error(parsed.message);
  return parsed.document;
}

export function createDesktopStore(bridge: Bridge): ProjectStore {
  return {
    kind: 'desktop',

    async list() {
      const entries = await call(() => bridge.list());
      return entries.map((entry) => listEntryFor(entry.id, entry.document, entry.error));
    },

    async open(id) {
      const parsed = parseProjectDocument(await call(() => bridge.read(id)), id);
      if (!parsed.ok) throw new Error(parsed.message);
      return parsed.document;
    },

    async create(input) {
      const {name, content, migratedFrom} = input;
      const {floorplan, plan} = withPlan(input);
      return checked(
        await call(() =>
          bridge.create({
            name,
            items: content?.items,
            itemMode: content?.itemMode,
            flooring: content?.flooring,
            balustrade: content?.balustrade,
            surroundings: content?.surroundings,
            ceilings: content?.ceilings,
            guides: content?.guides,
            ...sentParts(content, 'create'),
            carried: carriedParts(content),
            migratedFrom,
            floorplan,
            plan,
          }),
        ),
      );
    },

    async rename(id, name) {
      await call(() => bridge.update(id, {name}));
    },

    async setItemMode(id, mode) {
      await call(() => bridge.update(id, {itemMode: mode}));
    },

    async save(id, content) {
      const {items, itemMode, flooring, balustrade, surroundings, ceilings, guides, editedWalls, vendorChoice} = content;
      await call(() => bridge.update(id, {items, itemMode, flooring, balustrade, surroundings, ceilings, guides, editedWalls, vendorChoice, ...sentParts(content, 'save')}));
    },

    saveSync(id, content) {
      const {items, itemMode, flooring, balustrade, surroundings, ceilings, guides, editedWalls, vendorChoice} = content;
      const result = bridge.updateSync(id, {items, itemMode, flooring, balustrade, surroundings, ceilings, guides, editedWalls, vendorChoice, ...sentParts(content, 'save')});
      if (!result.ok) throw new Error(result.error);
    },

    async duplicate(id) {
      await call(() => bridge.duplicate(id));
    },

    async remove(id) {
      await call(() => bridge.remove(id));
    },

    async exportToFile(id) {
      const result = await call(() => bridge.export(id));
      return result.canceled ? {saved: false, missingMedia: 0} : {saved: true, missingMedia: result.missingMedia.length};
    },

    async importFromFile() {
      const result = await call(() => bridge.import());
      return result.canceled ? null : checked(result.document);
    },
  };
}
