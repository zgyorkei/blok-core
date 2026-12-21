/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Where a product page is read and its pictures are served from, for every view that adds an item from a link or
 * shows a collected picture (BLOK.WEB.COLLECT-LINK.CORE). In the desktop app it is the app's own bridge,
 * `window.desktop.items`, as before: nothing here changes it. In the browser-only build there is no `window.desktop`,
 * and an app may set a web bridge instead (`setWebItemsBridge`): a collector service on this computer that answers
 * `collect` and `mediaUrl` (BLOK.AI's collector client, src/items/collectorService.ts). The page never gets a partial
 * `window.desktop`, since apps read `!window.desktop` to know they are in a browser.
 *
 * The web bridge answers `collect` and `mediaUrl` only: `saveMedia`, `otherSizes`, `searchShop` and `searchResults`
 * stay absent in a browser, whatever the object set has, so a view that needs one does without it there.
 */

import type {DesktopBridge} from '../types/bridge';

/** The desktop app's items bridge, `window.desktop.items`; a web bridge answers its `collect` and `mediaUrl`. */
export type ItemsBridge = NonNullable<DesktopBridge['items']>;

/** A collector the browser build reaches instead of the desktop app: a service on this computer, say. */
export interface WebItemsBridge {
  collect: ItemsBridge['collect'];
  mediaUrl: ItemsBridge['mediaUrl'];
  /** What keeps the page from the collector, as a plain sentence to show; null when it is there and running. */
  missing: () => Promise<string | null>;
}

interface WebState {
  given: WebItemsBridge;
  /** What the views get: `collect` and `mediaUrl` only, the same object while this bridge is set. */
  items: ItemsBridge;
}

let WEB: WebState | null = null;
/** The set bridge's last answer to `missing`; null before it was asked. */
let MISSING: string | null = null;
/** Counts each change, for a view to re-render on (`useItemsBridge`). */
let VERSION = 0;
const LISTENERS = new Set<() => void>();

const changed = () => {
  VERSION += 1;
  for (const listener of [...LISTENERS]) listener();
};

/** The desktop app's bridge object, when the page runs in the desktop app; undefined in a browser or in Node. */
const desktop = (): DesktopBridge | undefined => (typeof window !== 'undefined' ? window.desktop : undefined);

/**
 * Sets the collector the browser build reaches, or takes it away with null. An app sets it once at start, before the
 * first render. In the desktop app it is never used: `window.desktop.items` stays the bridge.
 */
export function setWebItemsBridge(bridge: WebItemsBridge | null): void {
  WEB = bridge
    ? {
        given: bridge,
        items: {
          collect: (url, options) => bridge.collect(url, options),
          mediaUrl: (file) => bridge.mediaUrl(file),
        },
      }
    : null;
  MISSING = null;
  changed();
}

/** The web bridge the views use: none in the desktop app, whose own bridge stays theirs, nor when none is set. */
const activeWeb = (): WebState | null => (desktop() ? null : WEB);

/**
 * The items bridge: the desktop app's `window.desktop.items` where the page runs in the desktop app (where it has
 * none, none, as before); otherwise the web bridge an app set; undefined without either.
 */
export function itemsBridge(): ItemsBridge | undefined {
  const app = desktop();
  if (app) return app.items;
  return WEB?.items;
}

/** Whether the items bridge is the web one: a browser, with a web bridge set. */
export function usingWebItemsBridge(): boolean {
  return activeWeb() !== null;
}

/** What the web bridge last said keeps the page from its collector; null when it is there, not asked yet, or not in use. */
export function webItemsMissing(): string | null {
  return activeWeb() ? MISSING : null;
}

/** Said when the web bridge could not even say what is missing. */
export const MISSING_UNKNOWN = 'The page could not ask the collector whether it is there; try again.';

/**
 * Asks the web bridge again what keeps the page from its collector, keeps the answer for `webItemsMissing` and tells
 * those listening. Null without a web bridge in use: the desktop app's bridge is not asked.
 */
export async function checkWebItemsBridge(): Promise<string | null> {
  const web = activeWeb();
  if (!web) return null;
  let answer: string | null;
  try {
    answer = await web.given.missing();
  } catch (error) {
    answer = error instanceof Error && error.message ? error.message : MISSING_UNKNOWN;
  }
  // A bridge set again meanwhile keeps its own answer.
  if (WEB === web && MISSING !== answer) {
    MISSING = answer;
    changed();
  }
  return answer;
}

/** Tells `listener` of each change: a bridge set or taken away, an answer of `missing`. Returns the way to stop. */
export function onItemsBridgeChange(listener: () => void): () => void {
  LISTENERS.add(listener);
  return () => {
    LISTENERS.delete(listener);
  };
}

/** A number that changes with each change, for `useSyncExternalStore`. */
export function itemsBridgeVersion(): number {
  return VERSION;
}
