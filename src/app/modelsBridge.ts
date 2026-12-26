/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Where 3D models of items are asked for: the model tool's status, the first fetch of its weights, a model made from a
 * product photo's cut-out, a Stop, and the model a product page publishes (AICP.CHROME.MODELS). In the desktop app it is
 * the app's own bridge, `window.desktop.models`, as before: nothing here changes it. In the browser-only build there is
 * no `window.desktop`, and an app may set a web bridge instead (`setWebModelsBridge`): a service on this computer that
 * answers the same calls and keeps the models in the same media folder (BLOK.AI's client of its models service,
 * src/models/webModelsBridge.ts). The page never gets a partial `window.desktop`, since apps read `!window.desktop` to
 * know they are in a browser.
 *
 * A call a web bridge has not stays absent (`fromProductPage` is optional, on the desktop's too), and the queue does
 * without it there, as in a desktop app that has none: every model is then made from its photo.
 */

import type {DesktopBridge} from '../types/bridge';

/** The desktop's calls for 3D models, as a web bridge answers them too. */
export type ModelsBridge = NonNullable<DesktopBridge['models']>;

let WEB: ModelsBridge | null = null;

/** The desktop app's models bridge, when the page runs in the desktop app (undefined where it has none); null in a browser or in Node. */
const desktop = (): {models: ModelsBridge | undefined} | null =>
  typeof window !== 'undefined' && window.desktop ? {models: window.desktop.models} : null;

/**
 * Sets the models bridge the browser build reaches, or takes it away with null. An app sets it once at start, before the
 * first render. In the desktop app it is never used: `window.desktop.models` stays the bridge.
 */
export function setWebModelsBridge(bridge: ModelsBridge | null): void {
  WEB = bridge;
}

/**
 * The models bridge: the desktop app's `window.desktop.models` where the page runs in the desktop app (where it has none,
 * none, as before); otherwise the web bridge an app set; undefined without either.
 */
export function modelsBridge(): ModelsBridge | undefined {
  const app = desktop();
  if (app) return app.models;
  return WEB ?? undefined;
}

/** Whether the models bridge is the web one: a browser, with a web bridge set. */
export function usingWebModelsBridge(): boolean {
  return !desktop() && WEB !== null;
}
