/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/** Projects as files in the desktop app's data folder, through the preload bridge. */

import {DesktopBridge, SaveGuard} from '../types/bridge';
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

/** This page's own id, for the guard on two writers: a random one per store (one per page load). */
function newWriter(): string {
  const uuid = globalThis.crypto?.randomUUID?.();
  return uuid ?? `w-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/**
 * The desktop's projects through a bridge (the desktop app's own, or one an app answers elsewhere).
 *
 * The guard on two writers (BLOK.CORE.PROJECTS-NO-ELECTRON): each save names the updatedAt of the copy this page has
 * (the one it opened or made, moved on by its own saves) and the page's own id, so the main process refuses one made
 * over a change of another's (the app in a browser, another window) rather than writing over it. The list gives names
 * only: it is also read while a project is open, and its newer updatedAt would let the open copy's next save write
 * over the change that made it. A bridge that guards by itself may leave the guard unread.
 */
export function createDesktopStore(bridge: Bridge): ProjectStore {
  const writer = newWriter();
  /** The updatedAt of the copy of each project this page has. */
  const known = new Map<string, string>();
  const remember = (document: ProjectDocument) => {
    if (typeof document.updatedAt === 'string' && document.updatedAt) known.set(document.id, document.updatedAt);
  };
  const guard = (id: string): SaveGuard => ({expect: known.get(id), writer});
  const update = async (id: string, patch: Parameters<Bridge['update']>[1]) => {
    const made = await call(() => bridge.update(id, patch, guard(id)));
    // behind: a rename taken over a change made elsewhere; the copy the page has is still the older one.
    if (!made?.behind && typeof made?.updatedAt === 'string') known.set(id, made.updatedAt);
  };

  return {
    kind: 'desktop',

    async list() {
      const entries = await call(() => bridge.list());
      return entries.map((entry) => listEntryFor(entry.id, entry.document, entry.error));
    },

    async open(id) {
      const parsed = parseProjectDocument(await call(() => bridge.read(id)), id);
      if (!parsed.ok) throw new Error(parsed.message);
      remember(parsed.document);
      return parsed.document;
    },

    async create(input) {
      const {name, content, migratedFrom} = input;
      const {floorplan, plan} = withPlan(input);
      return made(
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
      await update(id, {name});
    },

    async setItemMode(id, mode) {
      await update(id, {itemMode: mode});
    },

    async save(id, content) {
      const {items, itemMode, flooring, balustrade, surroundings, ceilings, guides, editedWalls, vendorChoice} = content;
      await update(id, {items, itemMode, flooring, balustrade, surroundings, ceilings, guides, editedWalls, vendorChoice, ...sentParts(content, 'save')});
    },

    saveSync(id, content) {
      const {items, itemMode, flooring, balustrade, surroundings, ceilings, guides, editedWalls, vendorChoice} = content;
      // The window is closing, so no updatedAt is kept from it: the main process knows it wrote it for this page.
      const result = bridge.updateSync(id, {items, itemMode, flooring, balustrade, surroundings, ceilings, guides, editedWalls, vendorChoice, ...sentParts(content, 'save')}, guard(id));
      if (!result.ok) throw new Error(result.error);
    },

    async duplicate(id) {
      await call(() => bridge.duplicate(id));
    },

    async remove(id) {
      await call(() => bridge.remove(id));
      known.delete(id);
    },

    async exportToFile(id) {
      const result = await call(() => bridge.export(id));
      return result.canceled ? {saved: false, missingMedia: 0} : {saved: true, missingMedia: result.missingMedia.length};
    },

    async importFromFile() {
      const result = await call(() => bridge.import());
      return result.canceled ? null : made(result.document);
    },

    ...(bridge.openDocument ? {openDocument: (id: string, file: string) => call(() => bridge.openDocument!(id, file))} : {}),
  };

  /** A project this page made (created or imported): checked, and its updatedAt kept as the copy it has. */
  function made(raw: unknown): ProjectDocument {
    const document = checked(raw);
    remember(document);
    return document;
  }
}
