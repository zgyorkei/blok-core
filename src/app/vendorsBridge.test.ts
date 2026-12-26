/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// AICP.CHROME.VENDORS: the vendors and product finder bridges are the desktop app's `window.desktop.vendors` and
// `window.desktop.products` where the page runs in the desktop app, else the web bridge's an app set (a service on this
// computer). The page is a browser here when `window` is stubbed without `desktop`.
import {afterEach, describe, expect, it, vi} from 'vitest';
import {productsBridge, setWebVendorsBridge, usingWebVendorsBridge, vendorsBridge, type ProductsBridge, type VendorsBridge} from './vendorsBridge';
import type {FindResult, Vendor} from '../types/vendors';

const VENDOR: Vendor = {
  id: 'v-1',
  name: 'Shop',
  kind: 'website',
  mode: 'domestic',
  url: 'https://shop.example',
  search: null,
  product: null,
  country: 'HU',
  currency: 'HUF',
  pricesIncludeVat: true,
  vatRate: 0.27,
  catalogue: null,
};
const FOUND: FindResult = {query: 'chair', basis: 'gross', searchedAt: '2026-12-26T12:00:00.000Z', vendors: [], products: []};

const vendorStore = (): VendorsBridge => ({
  list: vi.fn(() => Promise.resolve([VENDOR])),
  save: vi.fn(() => Promise.resolve(VENDOR)),
  remove: vi.fn(() => Promise.resolve()),
  importCatalogue: vi.fn(() => Promise.resolve(null)),
  catalogueSample: vi.fn(() => Promise.resolve([])),
});

const finder = (): ProductsBridge => ({
  find: vi.fn(() => Promise.resolve(FOUND)),
  stop: vi.fn(() => Promise.resolve()),
  onProgress: vi.fn(() => () => undefined),
});

/** The page in a browser: a window without `desktop`. */
const inBrowser = () => vi.stubGlobal('window', {});
/** The page in the desktop app: a window whose `desktop` has these bridges, or none of them. */
const inDesktop = (own: {vendors?: VendorsBridge; products?: ProductsBridge} = {}) => vi.stubGlobal('window', {desktop: own});

afterEach(() => {
  setWebVendorsBridge(null);
  vi.unstubAllGlobals();
});

describe('vendorsBridge and productsBridge', () => {
  it('are none in a browser with no web bridge set', () => {
    inBrowser();
    expect(vendorsBridge()).toBeUndefined();
    expect(productsBridge()).toBeUndefined();
    expect(usingWebVendorsBridge()).toBe(false);
  });

  it("are the web bridge's in a browser, the same objects while it is set", async () => {
    inBrowser();
    const vendors = vendorStore();
    const products = finder();
    setWebVendorsBridge({vendors, products});

    expect(vendorsBridge()).toBe(vendors);
    expect(productsBridge()).toBe(products);
    // The dialog's and the finder's effects depend on them: the same objects each render, so they do not run again.
    expect(vendorsBridge()).toBe(vendorsBridge());
    expect(productsBridge()).toBe(productsBridge());
    expect(usingWebVendorsBridge()).toBe(true);
    await expect(vendorsBridge()?.list('domestic')).resolves.toEqual([VENDOR]);
    await expect(productsBridge()?.find({query: 'chair', mode: 'domestic', vendorIds: null, basis: 'gross'})).resolves.toEqual(FOUND);
  });

  it('keep the one a web bridge has not absent: the finder is then not offered', () => {
    inBrowser();
    setWebVendorsBridge({vendors: vendorStore()});

    expect(vendorsBridge()).toBeDefined();
    expect(productsBridge()).toBeUndefined();
    expect(usingWebVendorsBridge()).toBe(true);
  });

  it("are the desktop app's own bridges in the desktop app, whatever web bridge is set", async () => {
    const own = {vendors: vendorStore(), products: finder()};
    inDesktop(own);
    setWebVendorsBridge({vendors: vendorStore(), products: finder()});

    expect(vendorsBridge()).toBe(own.vendors);
    expect(productsBridge()).toBe(own.products);
    expect(usingWebVendorsBridge()).toBe(false);
    await productsBridge()?.stop();
    expect(own.products.stop).toHaveBeenCalledTimes(1);
  });

  it('are none in a desktop app that has neither, even with a web bridge set', () => {
    inDesktop();
    setWebVendorsBridge({vendors: vendorStore(), products: finder()});

    expect(vendorsBridge()).toBeUndefined();
    expect(productsBridge()).toBeUndefined();
    expect(usingWebVendorsBridge()).toBe(false);
  });

  it('are none again once the web bridge is taken away', () => {
    inBrowser();
    setWebVendorsBridge({vendors: vendorStore(), products: finder()});
    setWebVendorsBridge(null);

    expect(vendorsBridge()).toBeUndefined();
    expect(productsBridge()).toBeUndefined();
    expect(usingWebVendorsBridge()).toBe(false);
  });

  it("are the web bridge's where there is no window at all (plain Node), as there is no desktop app either", () => {
    vi.stubGlobal('window', undefined);
    setWebVendorsBridge({vendors: vendorStore(), products: finder()});

    expect(vendorsBridge()).toBeDefined();
    expect(productsBridge()).toBeDefined();
    expect(usingWebVendorsBridge()).toBe(true);
  });
});
