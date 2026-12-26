/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Where the preferred vendors and the product finder are asked for (AICP.CHROME.VENDORS): the vendors kept for every
 * project of a kind (list, save, remove, a catalogue's import and its sample) and one model looked for at the vendors a
 * project ticks (find, Stop and its progress). In the desktop app it is the app's own bridges, `window.desktop.vendors`
 * and `window.desktop.products`, as before: nothing here changes them. In the browser-only build there is no
 * `window.desktop`, and an app may set a web bridge instead (`setWebVendorsBridge`): a service on this computer that
 * answers the same calls and keeps the vendors in the same data folder (BLOK.AI's client of its vendors service,
 * src/vendors/webVendorsBridge.ts). The page never gets a partial `window.desktop`, since apps read `!window.desktop` to
 * know they are in a browser.
 *
 * The two go together, as the finder searches the vendors the dialog keeps; a web bridge may still give one without the
 * other, and the one it has not stays absent (the finder is then not offered, and the dialog says where vendors are kept).
 */

import type {ProductsBridge, VendorsBridge} from '../types/vendors';

export type {ProductsBridge, VendorsBridge};

/** The web bridges an app sets: the vendors, the product finder, or both. */
export interface WebVendorsBridge {
  vendors?: VendorsBridge;
  products?: ProductsBridge;
}

let WEB: WebVendorsBridge | null = null;

/** The desktop app's bridges, when the page runs in the desktop app (each undefined where it has none); null in a browser or in Node. */
const desktop = (): WebVendorsBridge | null =>
  typeof window !== 'undefined' && window.desktop ? {vendors: window.desktop.vendors, products: window.desktop.products} : null;

/**
 * Sets the vendors and product finder bridges the browser build reaches, or takes them away with null. An app sets it
 * once at start, before the first render. In the desktop app it is never used: `window.desktop.vendors` and
 * `window.desktop.products` stay the bridges.
 */
export function setWebVendorsBridge(bridge: WebVendorsBridge | null): void {
  WEB = bridge;
}

/**
 * The vendors bridge: the desktop app's `window.desktop.vendors` where the page runs in the desktop app (where it has
 * none, none, as before); otherwise the web bridge's an app set; undefined without either.
 */
export function vendorsBridge(): VendorsBridge | undefined {
  const app = desktop();
  if (app) return app.vendors;
  return WEB?.vendors;
}

/**
 * The product finder's bridge: the desktop app's `window.desktop.products` where the page runs in the desktop app (where
 * it has none, none, as before); otherwise the web bridge's an app set; undefined without either.
 */
export function productsBridge(): ProductsBridge | undefined {
  const app = desktop();
  if (app) return app.products;
  return WEB?.products;
}

/** Whether the vendors and the product finder are the web bridge's: a browser, with a web bridge set. */
export function usingWebVendorsBridge(): boolean {
  return !desktop() && WEB !== null;
}
