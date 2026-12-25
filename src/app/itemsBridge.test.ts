/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// BLOK.WEB.COLLECT-LINK.CORE: the items bridge is the desktop app's `window.desktop.items` where the page runs in the
// desktop app, else the web bridge an app set (a collector service on this computer), which answers `collect` and
// `mediaUrl`, and passes `saveMedia`, `otherSizes`, `searchShop` and `searchResults` on when it has them
// (BLOK.CORE.WEB-ITEMS-PASS). The page is a browser here when `window` is stubbed without `desktop`.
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

const LINKS = [{url: 'https://www.ikea.com/hu/hu/p/y', text: '120 x 40'}];

/** The call signature of one of the four optional calls of the items bridge, which a `vi.fn` mock takes so that `toHaveBeenCalledWith` stays typed. */
type OptionalCall<K extends 'saveMedia' | 'otherSizes' | 'searchShop' | 'searchResults'> = NonNullable<ItemsBridge[K]>;

/** A web bridge whose `missing` answers `answer`; it also carries the four optional calls a web bridge passes on. */
const webBridge = (answer: () => Promise<string | null> = async () => null) => {
  const bridge = {
    collect: vi.fn(async () => PRODUCT),
    mediaUrl: vi.fn((file: string) => `http://127.0.0.1:47380/services/blok-collector/media/${file}`),
    missing: vi.fn(answer),
    saveMedia: vi.fn<OptionalCall<'saveMedia'>>(async (file) => ({file})),
    otherSizes: vi.fn<OptionalCall<'otherSizes'>>(async () => LINKS),
    searchShop: vi.fn<OptionalCall<'searchShop'>>(async () => LINKS),
    searchResults: vi.fn<OptionalCall<'searchResults'>>(async () => LINKS),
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

  it('passes on saveMedia, otherSizes, searchShop and searchResults when the object set has them, and not missing', () => {
    inBrowser();
    setWebItemsBridge(webBridge());
    const bridge = itemsBridge()!;
    expect(Object.keys(bridge).sort()).toEqual(['collect', 'mediaUrl', 'otherSizes', 'saveMedia', 'searchResults', 'searchShop']);
    expect('missing' in bridge).toBe(false);
  });

  it('delegates each of the four optional calls to the web bridge set, with its arguments and its answer', async () => {
    inBrowser();
    const web = webBridge();
    setWebItemsBridge(web);
    const bridge = itemsBridge()!;

    const data = new Uint8Array([1, 2, 3]);
    await expect(bridge.saveMedia!('a-cutout.png', data)).resolves.toEqual({file: 'a-cutout.png'});
    expect(web.saveMedia).toHaveBeenCalledWith('a-cutout.png', data);
    await expect(bridge.otherSizes!('https://www.ikea.com/hu/hu/p/x')).resolves.toBe(LINKS);
    expect(web.otherSizes).toHaveBeenCalledWith('https://www.ikea.com/hu/hu/p/x');
    await expect(bridge.searchShop!('https://www.ikea.com/hu/hu/p/x', 'kallax')).resolves.toBe(LINKS);
    expect(web.searchShop).toHaveBeenCalledWith('https://www.ikea.com/hu/hu/p/x', 'kallax');
    await expect(bridge.searchResults!('https://www.ikea.com/hu/hu/search?q=kallax', '/p/')).resolves.toBe(LINKS);
    expect(web.searchResults).toHaveBeenCalledWith('https://www.ikea.com/hu/hu/search?q=kallax', '/p/');
  });

  it('passes on only the optional calls the object set has', () => {
    inBrowser();
    const {saveMedia, searchShop} = webBridge();
    setWebItemsBridge({collect: async () => PRODUCT, mediaUrl: (file) => file, missing: async () => null, saveMedia, searchShop});
    const bridge = itemsBridge()!;
    expect(Object.keys(bridge).sort()).toEqual(['collect', 'mediaUrl', 'saveMedia', 'searchShop']);
    expect(bridge.saveMedia).toBeDefined();
    expect(bridge.otherSizes).toBeUndefined();
    expect(bridge.searchResults).toBeUndefined();
  });

  it('calls an optional call as a method of the web bridge, so a bridge that keeps state in `this` works', async () => {
    inBrowser();
    const bridge = {
      root: 'http://127.0.0.1:47380',
      collect: async () => PRODUCT,
      mediaUrl(file: string) {
        return `${this.root}/media/${file}`;
      },
      missing: async () => null,
      async saveMedia(this: {root: string}, file: string) {
        return {file: `${this.root}/${file}`};
      },
    };
    setWebItemsBridge(bridge);
    await expect(itemsBridge()!.saveMedia!('a-cutout.png', new Uint8Array())).resolves.toEqual({file: 'http://127.0.0.1:47380/a-cutout.png'});
  });

  it('gives the same optional calls on each call while one bridge is set', () => {
    inBrowser();
    setWebItemsBridge(webBridge());
    expect(itemsBridge()!.saveMedia).toBe(itemsBridge()!.saveMedia);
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
    expect(Object.keys(itemsBridge()!).sort()).toEqual(['collect', 'mediaUrl']);
  });
});
