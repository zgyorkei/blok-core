/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Where publishing a project for viewing is asked for (AICP.CHROME.VIEWER): the Google Drive account (`status`,
 * `chooseClient`, `signIn`, `signOut`), a project put on the viewer, sent up again or taken off (`publish`, `publishNow`,
 * `unpublish`), and the viewer or the Drive folder opened (`openLink`). The project list's Publish button and the publish
 * dialog read it. In the desktop app it is the app's own bridge, `window.desktop.viewer`, as before: nothing here changes
 * it. In the browser-only build there is no `window.desktop`, and an app may set a web bridge instead
 * (`setWebViewerBridge`): a service on this computer that publishes with the same code, signed in to Google there (BLOK.AI's
 * client of its viewer service, src/viewer/webViewerBridge.ts). The page never gets a partial `window.desktop`, since apps
 * read `!window.desktop` to know they are in a browser.
 *
 * Publishing is on offer where this bridge is there: without one the Publish button is hidden, as before.
 */

import type {DesktopBridge} from '../types/bridge';

/** The desktop's calls for the viewer, as a web bridge answers them too. */
export type ViewerBridge = NonNullable<DesktopBridge['viewer']>;

let WEB: ViewerBridge | null = null;

/** The desktop app's viewer bridge, when the page runs in the desktop app (undefined where it has none); null in a browser or in Node. */
const desktop = (): {viewer: ViewerBridge | undefined} | null =>
  typeof window !== 'undefined' && window.desktop ? {viewer: window.desktop.viewer} : null;

/**
 * Sets the viewer bridge the browser build reaches, or takes it away with null. An app sets it once at start, before the
 * first render. In the desktop app it is never used: `window.desktop.viewer` stays the bridge.
 */
export function setWebViewerBridge(bridge: ViewerBridge | null): void {
  WEB = bridge;
}

/**
 * The viewer bridge: the desktop app's `window.desktop.viewer` where the page runs in the desktop app (where it has none,
 * none, as before); otherwise the web bridge an app set; undefined without either.
 */
export function viewerBridge(): ViewerBridge | undefined {
  const app = desktop();
  if (app) return app.viewer;
  return WEB ?? undefined;
}

/**
 * Whether the viewer bridge is the web one: a browser, with a web bridge set. The publish dialog says by it how long a
 * sign-in lasts: the desktop app's until the app is closed, a service's until it is signed out.
 */
export function usingWebViewerBridge(): boolean {
  return !desktop() && WEB !== null;
}
