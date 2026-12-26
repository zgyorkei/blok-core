/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Where a project's item list is shared as a wishlist feed for BrickBudget (AICP.CHROME.FEED): whether it is shared and at
 * which link (`state`), sharing it (`share`), a new link (`renew`) and stopping (`unshare`). The item list card of the items
 * panel reads it. In the desktop app it is the app's own bridge, `window.desktop.feed`, as before: nothing here changes it.
 * In the browser-only build there is no `window.desktop`, and an app may set a web bridge instead (`setWebFeedBridge`): a
 * service on this computer that keeps the same links and serves the same feeds (BLOK.AI's client of its feed service,
 * src/feed/webFeedBridge.ts). The page never gets a partial `window.desktop`, since apps read `!window.desktop` to know they
 * are in a browser.
 *
 * Sharing is on offer where this bridge is there: without one the card offers the spreadsheet export only, as before.
 */

import type {DesktopBridge} from '../types/bridge';

/** The desktop's calls for a project's feed, as a web bridge answers them too. */
export type FeedBridge = NonNullable<DesktopBridge['feed']>;

let WEB: FeedBridge | null = null;

/** The desktop app's feed bridge, when the page runs in the desktop app (undefined where it has none); null in a browser or in Node. */
const desktop = (): {feed: FeedBridge | undefined} | null =>
  typeof window !== 'undefined' && window.desktop ? {feed: window.desktop.feed} : null;

/**
 * Sets the feed bridge the browser build reaches, or takes it away with null. An app sets it once at start, before the first
 * render. In the desktop app it is never used: `window.desktop.feed` stays the bridge.
 */
export function setWebFeedBridge(bridge: FeedBridge | null): void {
  WEB = bridge;
}

/**
 * The feed bridge: the desktop app's `window.desktop.feed` where the page runs in the desktop app (where it has none, none, as
 * before); otherwise the web bridge an app set; undefined without either.
 */
export function feedBridge(): FeedBridge | undefined {
  const app = desktop();
  if (app) return app.feed;
  return WEB ?? undefined;
}

/** Whether the feed bridge is the web one: a browser, with a web bridge set. */
export function usingWebFeedBridge(): boolean {
  return !desktop() && WEB !== null;
}
