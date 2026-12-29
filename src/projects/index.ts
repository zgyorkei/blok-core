/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {DesktopBridge} from '../types/bridge';
import {browserStore} from './browserStore';
import {createDesktopStore} from './desktopStore';
import {ProjectStore} from './store';

/** The desktop app's calls for projects, as a bridge an app answers elsewhere gives them too. */
export type ProjectsBridge = NonNullable<DesktopBridge['projects']>;

/** The store an app gave (setProjectStore, setProjectsBridge), or null. */
let given: ProjectStore | null = null;
/** The desktop app's store, made once from its bridge. */
let desktop: {bridge: ProjectsBridge; store: ProjectStore} | null = null;

const desktopBridge = (): ProjectsBridge | undefined => (typeof window !== 'undefined' ? window.desktop?.projects : undefined);

/**
 * Gives the store the app's pages use where the page is not in the desktop app: an app's own (BLOK.AI's Chrome app keeps
 * the desktop app's files through a local service), or null to take it away. In the desktop app it is never used:
 * `window.desktop.projects` stays the store's bridge, as the plan documents bridge does (app/planDocumentsBridge.ts),
 * since apps read `!window.desktop` to know they are in a browser. An app sets it once at start, before the first render.
 */
export function setProjectStore(store: ProjectStore | null): void {
  given = store;
}

/**
 * Gives a bridge with the desktop app's calls for projects (`window.desktop.projects`), answered elsewhere: the store over
 * it is the desktop's (createDesktopStore), so the project list and the workspace act as they do on the desktop, and its
 * openDocument, where it has one, opens a plan document. Null takes it away. As setProjectStore.
 */
export function setProjectsBridge(bridge: ProjectsBridge | null): void {
  given = bridge ? createDesktopStore(bridge) : null;
}

/** The store the page uses now: the desktop app's own in the desktop app, else the one an app gave, else the browser's own storage. */
export function currentProjectStore(): ProjectStore {
  const bridge = desktopBridge();
  if (bridge) {
    if (desktop?.bridge !== bridge) desktop = {bridge, store: createDesktopStore(bridge)};
    return desktop.store;
  }
  return given ?? browserStore;
}

/**
 * Files in the app's data folder on the desktop; the store an app gave where it gave one; the browser's own storage
 * otherwise. Each call is the current store's (currentProjectStore), so a store given after this module loaded is the
 * one used.
 */
export const projectStore: ProjectStore = {
  get kind() {
    return currentProjectStore().kind;
  },
  list: () => currentProjectStore().list(),
  open: (id) => currentProjectStore().open(id),
  create: (input) => currentProjectStore().create(input),
  rename: (id, name) => currentProjectStore().rename(id, name),
  setItemMode: (id, mode) => currentProjectStore().setItemMode(id, mode),
  save: (id, content) => currentProjectStore().save(id, content),
  saveSync: (id, content) => currentProjectStore().saveSync(id, content),
  duplicate: (id) => currentProjectStore().duplicate(id),
  remove: (id) => currentProjectStore().remove(id),
  exportToFile: (id) => currentProjectStore().exportToFile(id),
  importFromFile: () => currentProjectStore().importFromFile(),
  get openDocument() {
    const store = currentProjectStore();
    return store.openDocument ? (id: string, file: string) => store.openDocument!(id, file) : undefined;
  },
};
