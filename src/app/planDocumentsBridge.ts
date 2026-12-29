/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Where a new project from plan documents is made (AICP.CHROME.PLAN-DOCS): the documents picked, a page prepared or traced,
 * the derivation with its progress and its stop, and the project made of it. The project list, the dialog and the page being
 * prepared read it. In the desktop app it is the app's own bridge, `window.desktop.planDocuments`, as before: nothing here
 * changes it, and its pictures stay on app://local/plan-jobs/<id>/<file>. In the browser-only build there is no
 * `window.desktop`, and an app may set a web bridge instead (`setWebPlanDocumentsBridge`): a service on this computer that
 * runs the same floor plan tool and serves the pictures at an address of its own (BLOK.AI's client of its plans service,
 * src/planDocuments/webPlanDocumentsBridge.ts). The page never gets a partial `window.desktop`, since apps read
 * `!window.desktop` to know they are in a browser.
 *
 * A plan document kept with a project opens through the same place (`planDocumentOpener`): the desktop app's
 * `window.desktop.projects.openDocument` (the system's PDF viewer), or in a browser the project store's an app gave
 * (projects/index.ts), else the web bridge's (a browser tab).
 */

import {currentProjectStore} from '../projects/index';
import type {DesktopBridge} from '../types/bridge';

/** The desktop's calls for plan documents, as a web bridge answers them too. */
export type PlanDocumentsBridge = NonNullable<DesktopBridge['planDocuments']>;

/** Opens one of the plan documents a project was derived from. */
export type PlanDocumentOpener = NonNullable<NonNullable<DesktopBridge['projects']>['openDocument']>;

/** A web bridge: the desktop's calls, where it serves a picture of a page or a derivation, and how a kept document opens. */
export type WebPlanDocumentsBridge = PlanDocumentsBridge & {
  /** A picture's address on the service, ending in plan-jobs/<id>/<file> (the id a prepared page's or a derivation's). */
  picture: (id: string, file: string) => string;
  /** Opens a plan document kept with a project; without it the Open button is not offered. */
  openDocument?: PlanDocumentOpener;
};

let WEB: WebPlanDocumentsBridge | null = null;

/** The desktop app's bridges, when the page runs in the desktop app (each undefined where it has none); null in a browser or in Node. */
const desktop = (): {planDocuments: PlanDocumentsBridge | undefined; openDocument: PlanDocumentOpener | undefined} | null =>
  typeof window !== 'undefined' && window.desktop
    ? {planDocuments: window.desktop.planDocuments, openDocument: window.desktop.projects?.openDocument}
    : null;

/**
 * Sets the plan documents bridge the browser build reaches, or takes it away with null. An app sets it once at start, before
 * the first render. In the desktop app it is never used: `window.desktop.planDocuments` stays the bridge.
 */
export function setWebPlanDocumentsBridge(bridge: WebPlanDocumentsBridge | null): void {
  WEB = bridge;
}

/**
 * The plan documents bridge: the desktop app's `window.desktop.planDocuments` where the page runs in the desktop app (where it
 * has none, none, as before); otherwise the web bridge an app set; undefined without either.
 */
export function planDocumentsBridge(): PlanDocumentsBridge | undefined {
  const app = desktop();
  if (app) return app.planDocuments;
  return WEB ?? undefined;
}

/** Whether the plan documents bridge is the web one: a browser, with a web bridge set. */
export function usingWebPlanDocumentsBridge(): boolean {
  return !desktop() && WEB !== null;
}

/** A picture of a prepared page or a derivation, as the page shows it: the desktop app's app://local address, or the web bridge's. */
export function planPictureUrl(id: string, file: string): string {
  if (usingWebPlanDocumentsBridge() && WEB) return WEB.picture(id, file);
  return `app://local/plan-jobs/${id}/${file}`;
}

/**
 * How a plan document kept with a project opens: the desktop app's `window.desktop.projects.openDocument` in the desktop app
 * (none where it has none); in a browser, the project store's an app gave (setProjectsBridge, setProjectStore in
 * projects/index.ts: its bridge's openDocument), else the web bridge's; undefined without any. The store's is called on the
 * store, as `projectStore.openDocument` does (projects/index.ts): a store whose openDocument is a method that reads `this`
 * still finds its own, though the page calls the result bare.
 */
export function planDocumentOpener(): PlanDocumentOpener | undefined {
  const app = desktop();
  if (app) return app.openDocument;
  const store = currentProjectStore();
  if (store.openDocument) return (id, file) => store.openDocument!(id, file);
  return WEB?.openDocument;
}
