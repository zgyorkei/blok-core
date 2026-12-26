/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Where Blender's stills are asked for, for every view that renders one (AICP.CHROME.BLENDER). In the desktop app it is
 * the app's own bridge, `window.desktop.blender`, as before: nothing here changes it, and its pictures stay on
 * app://local/blender-jobs/<key>/<file>. In the browser-only build there is no `window.desktop`, and an app may set a web
 * bridge instead (`setWebBlenderBridge`): a service on this computer that answers the same calls and serves the pictures
 * at an address of its own (BLOK.AI's client of its render service, src/blender/webBlenderBridge.ts). The page never gets
 * a partial `window.desktop`, since apps read `!window.desktop` to know they are in a browser.
 *
 * A call the web bridge has not stays absent, and a view that needs it does without it there, as in a desktop app that
 * has none (`renderSite`, say). A picture's address keeps blender-jobs/<key>/<file> at its end, so a view finds the job's
 * key in it either way.
 */

import type {BlenderBridge} from '../types/items';

/** A web bridge: the desktop's calls, each optional one it has, and where it serves a job's picture. */
export type WebBlenderBridge = BlenderBridge & {
  /** A job's picture's address on the service, ending in blender-jobs/<key>/<file>. */
  picture: (key: string, file: string) => string;
};

let WEB: WebBlenderBridge | null = null;

/** The desktop app's Blender bridge, when the page runs in the desktop app (undefined where it has none); null in a browser or in Node. */
const desktop = (): {blender: BlenderBridge | undefined} | null =>
  typeof window !== 'undefined' && window.desktop ? {blender: window.desktop.blender} : null;

/**
 * Sets the Blender bridge the browser build reaches, or takes it away with null. An app sets it once at start, before the
 * first render. In the desktop app it is never used: `window.desktop.blender` stays the bridge.
 */
export function setWebBlenderBridge(bridge: WebBlenderBridge | null): void {
  WEB = bridge;
}

/**
 * The Blender bridge: the desktop app's `window.desktop.blender` where the page runs in the desktop app (where it has
 * none, none, as before); otherwise the web bridge an app set; undefined without either.
 */
export function blenderBridge(): BlenderBridge | undefined {
  const app = desktop();
  if (app) return app.blender;
  return WEB ?? undefined;
}

/** Whether the Blender bridge is the web one: a browser, with a web bridge set. */
export function usingWebBlenderBridge(): boolean {
  return !desktop() && WEB !== null;
}

/** A job's picture, as the page shows it: the desktop app's app://local address, or the web bridge's. */
export function blenderPictureUrl(key: string, file: string): string {
  if (usingWebBlenderBridge() && WEB) return WEB.picture(key, file);
  return `app://local/blender-jobs/${key}/${file}`;
}
