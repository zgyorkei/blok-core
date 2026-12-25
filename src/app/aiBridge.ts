/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Where the AI settings, the own keys and the room picture are asked, for every view that shows them (AICP.CHROME.AI). In
 * the desktop app it is the app's own bridge, `window.desktop.ai`, as before: nothing here changes it. In the
 * browser-only build there is no `window.desktop`, and an app may set a web bridge instead (`setWebAiBridge`): a service
 * on this computer that answers the same calls (BLOK.AI's client of its designer service, src/ai/webAiBridge.ts). The page
 * never gets a partial `window.desktop`, since apps read `!window.desktop` to know they are in a browser.
 *
 * A call the web bridge has not stays absent, and a view that needs it does without it there, as in a desktop app that has
 * none (`copyImage` in a browser is the page's own clipboard; `onKeysWanted` has no window to ask in).
 */

import type {DesktopBridge} from '../types/bridge';

/** The desktop app's AI bridge, `window.desktop.ai`; a web bridge answers the same calls, each optional one it has. */
export type AiBridge = NonNullable<DesktopBridge['ai']>;

let WEB: AiBridge | null = null;

/** The desktop app's bridge object, when the page runs in the desktop app; undefined in a browser or in Node. */
const desktop = (): DesktopBridge | undefined => (typeof window !== 'undefined' ? window.desktop : undefined);

/**
 * Sets the AI bridge the browser build reaches, or takes it away with null. An app sets it once at start, before the first
 * render. In the desktop app it is never used: `window.desktop.ai` stays the bridge.
 */
export function setWebAiBridge(bridge: AiBridge | null): void {
  WEB = bridge;
}

/**
 * The AI bridge: the desktop app's `window.desktop.ai` where the page runs in the desktop app (where it has none, none, as
 * before); otherwise the web bridge an app set; undefined without either.
 */
export function aiBridge(): AiBridge | undefined {
  const app = desktop();
  if (app) return app.ai;
  return WEB ?? undefined;
}

/** Whether the AI bridge is the web one: a browser, with a web bridge set. */
export function usingWebAiBridge(): boolean {
  return !desktop() && WEB !== null;
}
