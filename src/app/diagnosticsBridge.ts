/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Where a problem report and the app's log are asked for (AICP.CHROME.DIAGNOSTICS): the report on a reading or a project
 * (`report`), saving it where the person chooses (`save`), and the app's log folder (`showLogs`). The report dialog, the
 * project list's "Show the logs" and the plan-documents dialog's report button read it. In the desktop app it is the app's own
 * bridge, `window.desktop.diagnostics`, as before: nothing here changes it. In the browser-only build there is no
 * `window.desktop`, and an app may set a web bridge instead (`setWebDiagnosticsBridge`): a service on this computer that makes
 * the same reports from the same files and opens the log folder (BLOK.AI's client of its diagnostics service,
 * src/diagnostics/webDiagnosticsBridge.ts). The page never gets a partial `window.desktop`, since apps read `!window.desktop`
 * to know they are in a browser.
 *
 * Reporting is on offer where this bridge is there: without one the report buttons and "Show the logs" are hidden, as before.
 */

import type {DesktopBridge} from '../types/bridge';

/** The desktop's calls for reports and the log, as a web bridge answers them too. */
export type DiagnosticsBridge = NonNullable<DesktopBridge['diagnostics']>;

let WEB: DiagnosticsBridge | null = null;

/** The desktop app's diagnostics bridge, when the page runs in the desktop app (undefined where it has none); null in a browser or in Node. */
const desktop = (): {diagnostics: DiagnosticsBridge | undefined} | null =>
  typeof window !== 'undefined' && window.desktop ? {diagnostics: window.desktop.diagnostics} : null;

/**
 * Sets the diagnostics bridge the browser build reaches, or takes it away with null. An app sets it once at start, before the
 * first render. In the desktop app it is never used: `window.desktop.diagnostics` stays the bridge.
 */
export function setWebDiagnosticsBridge(bridge: DiagnosticsBridge | null): void {
  WEB = bridge;
}

/**
 * The diagnostics bridge: the desktop app's `window.desktop.diagnostics` where the page runs in the desktop app (where it has
 * none, none, as before); otherwise the web bridge an app set; undefined without either.
 */
export function diagnosticsBridge(): DiagnosticsBridge | undefined {
  const app = desktop();
  if (app) return app.diagnostics;
  return WEB ?? undefined;
}

/** Whether the diagnostics bridge is the web one: a browser, with a web bridge set. */
export function usingWebDiagnosticsBridge(): boolean {
  return !desktop() && WEB !== null;
}
