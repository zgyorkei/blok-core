/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// BLOK.WEB.COLLECT-LINK.CORE: the items bridge is the desktop app's `window.desktop.items` where the page runs in the
// desktop app, else the web bridge an app set (a collector service on this computer), which answers `collect` and
// `mediaUrl` only. The page is a browser here when `window` is stubbed without `desktop`.
import {afterEach, describe, expect, it, vi} from 'vitest';
import type {CollectedProduct} from '../types/items';
import {
  checkWebItemsBridge,
  itemsBridge,
  itemsBridgeVersion,
  MISSING_UNKNOWN,
  onItemsBridgeChange,
  setWebItemsBridge,
  usingWebItemsBridge,
  webItemsMissing,
  type ItemsBridge,
  type WebItemsBridge,
} from './itemsBridge';

const PRODUCT = {name: 'KALLAX'} as unknown as CollectedProduct;

/** A web bridge whose `missing` answers `answer`; it also carries the methods a web bridge must not pass on. */
const webBridge = (answer: () => Promise<string | null> = async () => null) => {
  const bridge = {
    collect: vi.fn(async () => PRODUCT),
    mediaUrl: vi.fn((file: string) => `http://127.0.0.1:47380/services/blok-collector/media/${file}`),
    missing: vi.fn(answer),
    saveMedia: vi.fn(async (file: string) => ({file})),
    otherSizes: vi.fn(async () => []),
    searchShop: vi.fn(async () => []),
    searchResults: vi.fn(async () => []),
  };
  return bridge;
};

const desktopItems = (): ItemsBridge => ({
  collect: vi.fn(async () => PRODUCT),
  mediaUrl: (file: string) => `blok-media://${file}`,
  saveMedia: async (file: string) => ({file}),
});

/** The page in a browser: a window without `desktop`. */
const inBrowser = () => vi.stubGlobal('window', {});
/** The page in the desktop app: a window whose `desktop` has `items` or not. */
const inDesktop = (items?: ItemsBridge) => vi.stubGlobal('window', {desktop: items ? {items} : {}});

afterEach(() => {
  setWebItemsBridge(null);
  vi.unstubAllGlobals();
});

describe('itemsBridge', () => {
  it('without a window, is undefined until a web bridge is set, and then the web one', () => {
    expect(typeof window).toBe('undefined');
    expect(itemsBridge()).toBeUndefined();
    expect(usingWebItemsBridge()).toBe(false);
    setWebItemsBridge(webBridge());
    expect(itemsBridge()).toBeDefined();
    expect(usingWebItemsBridge()).toBe(true);
  });

  it('is undefined in a browser with no web bridge set', () => {
    inBrowser();
    expect(itemsBridge()).toBeUndefined();
    expect(usingWebItemsBridge()).toBe(false);
  });

  it('in a browser, delegates collect and mediaUrl to the web bridge set', async () => {
    inBrowser();
    const web = webBridge();
    setWebItemsBridge(web);

    const bridge = itemsBridge();
    expect(bridge).toBeDefined();
    expect(usingWebItemsBridge()).toBe(true);
    await expect(bridge!.collect('https://www.ikea.com/hu/hu/p/x', {showBotCheck: true})).resolves.toBe(PRODUCT);
    expect(web.collect).toHaveBeenCalledWith('https://www.ikea.com/hu/hu/p/x', {showBotCheck: true});
    expect(bridge!.mediaUrl('a.jpg')).toBe('http://127.0.0.1:47380/services/blok-collector/media/a.jpg');
    expect(web.mediaUrl).toHaveBeenCalledWith('a.jpg');
  });

  it('passes on no saveMedia, otherSizes, searchShop or searchResults, even where the object set has them', () => {
    inBrowser();
    setWebItemsBridge(webBridge());
    const bridge = itemsBridge()!;
    expect(Object.keys(bridge).sort()).toEqual(['collect', 'mediaUrl']);
    expect(bridge.saveMedia).toBeUndefined();
    expect(bridge.otherSizes).toBeUndefined();
    expect(bridge.searchShop).toBeUndefined();
    expect(bridge.searchResults).toBeUndefined();
    expect('missing' in bridge).toBe(false);
  });

  it('gives the same object on each call while one bridge is set, and a new one when set again', () => {
    inBrowser();
    setWebItemsBridge(webBridge());
    const first = itemsBridge();
    expect(itemsBridge()).toBe(first);
    setWebItemsBridge(webBridge());
    expect(itemsBridge()).not.toBe(first);
  });

  it('in the desktop app, is window.desktop.items, and the web bridge is never used nor asked', async () => {
    const items = desktopItems();
    inDesktop(items);
    const web = webBridge(async () => 'The collector service is not running.');
    setWebItemsBridge(web);

    expect(itemsBridge()).toBe(items);
    expect(usingWebItemsBridge()).toBe(false);
    await expect(checkWebItemsBridge()).resolves.toBeNull();
    expect(webItemsMissing()).toBeNull();
    expect(web.missing).not.toHaveBeenCalled();
    await itemsBridge()!.collect('https://www.ikea.com/hu/hu/p/x');
    expect(web.collect).not.toHaveBeenCalled();
  });

  it('in a desktop app without items, is undefined: the web bridge does not stand in', () => {
    inDesktop();
    setWebItemsBridge(webBridge());
    expect(itemsBridge()).toBeUndefined();
    expect(usingWebItemsBridge()).toBe(false);
  });
});

describe('checkWebItemsBridge', () => {
  it('keeps the answer of missing() and tells those listening', async () => {
    inBrowser();
    setWebItemsBridge(webBridge(async () => 'The collector service is not running.'));
    expect(webItemsMissing()).toBeNull();

    const listener = vi.fn();
    const stop = onItemsBridgeChange(listener);
    const before = itemsBridgeVersion();
    await expect(checkWebItemsBridge()).resolves.toBe('The collector service is not running.');
    expect(webItemsMissing()).toBe('The collector service is not running.');
    expect(listener).toHaveBeenCalledTimes(1);
    expect(itemsBridgeVersion()).toBe(before + 1);

    // The same answer again is no change.
    await checkWebItemsBridge();
    expect(listener).toHaveBeenCalledTimes(1);

    stop();
    setWebItemsBridge(null);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('clears the answer when the bridge is set again or taken away', async () => {
    inBrowser();
    setWebItemsBridge(webBridge(async () => 'The collector service is not running.'));
    await checkWebItemsBridge();
    setWebItemsBridge(webBridge());
    expect(webItemsMissing()).toBeNull();
    setWebItemsBridge(null);
    expect(webItemsMissing()).toBeNull();
    await expect(checkWebItemsBridge()).resolves.toBeNull();
  });

  it('drops an answer that comes after the bridge was set again', async () => {
    inBrowser();
    let answer: (text: string | null) => void = () => undefined;
    setWebItemsBridge(webBridge(() => new Promise((resolve) => (answer = resolve))));
    const asked = checkWebItemsBridge();
    setWebItemsBridge(webBridge());
    answer('The collector service is not running.');
    await expect(asked).resolves.toBe('The collector service is not running.');
    expect(webItemsMissing()).toBeNull();
  });

  it('gives the message of a missing() that throws, or a plain sentence when it has none', async () => {
    inBrowser();
    setWebItemsBridge(webBridge(async () => {
      throw new Error('The service answered 500.');
    }));
    await expect(checkWebItemsBridge()).resolves.toBe('The service answered 500.');
    expect(webItemsMissing()).toBe('The service answered 500.');

    setWebItemsBridge(webBridge(async () => {
      throw 'no reason';
    }));
    await expect(checkWebItemsBridge()).resolves.toBe(MISSING_UNKNOWN);
    expect(webItemsMissing()).toBe(MISSING_UNKNOWN);
  });

  it('accepts an object with only collect, mediaUrl and missing', async () => {
    inBrowser();
    const bare: WebItemsBridge = {collect: async () => PRODUCT, mediaUrl: (file) => file, missing: async () => null};
    setWebItemsBridge(bare);
    await expect(checkWebItemsBridge()).resolves.toBeNull();
    expect(webItemsMissing()).toBeNull();
    expect(itemsBridge()!.mediaUrl('x.png')).toBe('x.png');
  });
});
