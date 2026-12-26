/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Where Google Street View is asked for, for the surroundings picker, the settings and every 3D view that shows a
 * panorama (AICP.CHROME.STREET-VIEW): whether a key is set and how many tiles were fetched (`getConfig`), the panorama
 * nearest an address (`lookup`) and a panorama's tiles (`panorama`). In the desktop app it is the app's own bridge,
 * `window.desktop.streetView`, as before: nothing here changes it. In the browser-only build there is no
 * `window.desktop`, and an app may set a web bridge instead (`setWebStreetViewBridge`): a service on this computer that
 * answers the same calls and keeps the Google key to itself (BLOK.AI's client of its Street View service,
 * src/streetView/webStreetViewBridge.ts). The page never gets a partial `window.desktop`, since apps read
 * `!window.desktop` to know they are in a browser.
 *
 * Street View is on offer where this bridge is there: without one the picker's Street View section is hidden and a view
 * asking for a panorama is refused, as before.
 */

import type {DesktopBridge} from '../types/bridge';

/** The desktop's calls for Street View, as a web bridge answers them too. */
export type StreetViewBridge = NonNullable<DesktopBridge['streetView']>;

let WEB: StreetViewBridge | null = null;

/** The desktop app's Street View bridge, when the page runs in the desktop app (undefined where it has none); null in a browser or in Node. */
const desktop = (): {streetView: StreetViewBridge | undefined} | null =>
  typeof window !== 'undefined' && window.desktop ? {streetView: window.desktop.streetView} : null;

/**
 * Sets the Street View bridge the browser build reaches, or takes it away with null. An app sets it once at start, before
 * the first render. In the desktop app it is never used: `window.desktop.streetView` stays the bridge.
 */
export function setWebStreetViewBridge(bridge: StreetViewBridge | null): void {
  WEB = bridge;
}

/**
 * The Street View bridge: the desktop app's `window.desktop.streetView` where the page runs in the desktop app (where it
 * has none, none, as before); otherwise the web bridge an app set; undefined without either.
 */
export function streetViewBridge(): StreetViewBridge | undefined {
  const app = desktop();
  if (app) return app.streetView;
  return WEB ?? undefined;
}

/** Whether the Street View bridge is the web one: a browser, with a web bridge set. */
export function usingWebStreetViewBridge(): boolean {
  return !desktop() && WEB !== null;
}
