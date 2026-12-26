/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// AICP.CHROME.MODELS: the models bridge is the desktop app's `window.desktop.models` where the page runs in the desktop
// app, else the web bridge an app set (a service on this computer). The page is a browser here when `window` is stubbed
// without `desktop`.
import {afterEach, describe, expect, it, vi} from 'vitest';
import {modelsBridge, setWebModelsBridge, usingWebModelsBridge, type ModelsBridge} from './modelsBridge';

const STATUS = {tool: true, weights: true, download: 1_680_000_000, busy: null};
const MADE = {file: 'chair-model-abc.glb', style: 'outline' as const, confident: true, version: 3};

/** What a web bridge may answer: the desktop's calls, here without the optional fromProductPage. */
const webBridge = (): ModelsBridge => ({
  status: vi.fn(() => Promise.resolve(STATUS)),
  fetch: vi.fn(() => Promise.resolve({weights: true})),
  make: vi.fn(() => Promise.resolve(MADE)),
  cancel: vi.fn(() => Promise.resolve()),
  onProgress: vi.fn(() => () => undefined),
});

const desktopModels = (): ModelsBridge => ({
  ...webBridge(),
  fromProductPage: vi.fn(() => Promise.resolve({found: false as const})),
});

/** The page in a browser: a window without `desktop`. */
const inBrowser = () => vi.stubGlobal('window', {});
/** The page in the desktop app: a window whose `desktop` has `models` or not. */
const inDesktop = (models?: ModelsBridge) => vi.stubGlobal('window', {desktop: models ? {models} : {}});

afterEach(() => {
  setWebModelsBridge(null);
  vi.unstubAllGlobals();
});

describe('modelsBridge', () => {
  it('is none in a browser with no web bridge set', () => {
    inBrowser();
    expect(modelsBridge()).toBeUndefined();
    expect(usingWebModelsBridge()).toBe(false);
  });

  it('is the web bridge in a browser, the same object while it is set', async () => {
    inBrowser();
    const bridge = webBridge();
    setWebModelsBridge(bridge);

    expect(modelsBridge()).toBe(bridge);
    // The queue's effects depend on it: the same object each render, so they do not run again.
    expect(modelsBridge()).toBe(modelsBridge());
    expect(usingWebModelsBridge()).toBe(true);
    await expect(modelsBridge()?.status()).resolves.toEqual(STATUS);
    await expect(modelsBridge()?.make({cutout: 'chair-cutout.png', width: 0.5, depth: 0.5})).resolves.toEqual(MADE);
    // A call the web bridge has not stays absent: the queue makes every model from its photo there.
    expect(modelsBridge()?.fromProductPage).toBeUndefined();
  });

  it("is the desktop app's own bridge in the desktop app, whatever web bridge is set", async () => {
    const own = desktopModels();
    inDesktop(own);
    setWebModelsBridge(webBridge());

    expect(modelsBridge()).toBe(own);
    expect(usingWebModelsBridge()).toBe(false);
    await modelsBridge()?.cancel();
    expect(own.cancel).toHaveBeenCalledTimes(1);
  });

  it('is none in a desktop app that has no models bridge, even with a web bridge set', () => {
    inDesktop();
    setWebModelsBridge(webBridge());

    expect(modelsBridge()).toBeUndefined();
    expect(usingWebModelsBridge()).toBe(false);
  });

  it('is none again once the web bridge is taken away', () => {
    inBrowser();
    setWebModelsBridge(webBridge());
    setWebModelsBridge(null);

    expect(modelsBridge()).toBeUndefined();
    expect(usingWebModelsBridge()).toBe(false);
  });

  it('is the web bridge where there is no window at all (plain Node), as there is no desktop app either', () => {
    vi.stubGlobal('window', undefined);
    setWebModelsBridge(webBridge());

    expect(modelsBridge()).toBeDefined();
    expect(usingWebModelsBridge()).toBe(true);
  });
});
