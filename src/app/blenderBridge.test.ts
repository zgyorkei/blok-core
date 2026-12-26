/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// AICP.CHROME.BLENDER: the Blender bridge is the desktop app's `window.desktop.blender` where the page runs in the desktop
// app, else the web bridge an app set (a service on this computer), whose pictures are at its own address. The page is a
// browser here when `window` is stubbed without `desktop`.
import {afterEach, describe, expect, it, vi} from 'vitest';
import {blenderBridge, blenderPictureUrl, setWebBlenderBridge, usingWebBlenderBridge, type WebBlenderBridge} from './blenderBridge';
import {blenderPicture} from '../ui/blender/useBlender';
import type {BlenderBridge} from '../types/items';

const STATUS = {ready: true, path: null, version: '4.5.15', source: 'found' as const, fetches: '4.5.15', download: 1, busy: null};
const KEY = 'a'.repeat(40);

/** What a web bridge answers: the desktop's calls but renderSite, and its pictures under the service. */
const webBridge = (): WebBlenderBridge => ({
  status: vi.fn(() => Promise.resolve(STATUS)),
  install: vi.fn(() => Promise.resolve(STATUS)),
  choose: vi.fn(() => Promise.resolve(STATUS)),
  render: vi.fn(() => Promise.resolve({key: KEY, cached: false, files: ['full.png']})),
  kept: vi.fn(() => Promise.resolve({key: null, files: ['full.png'], near: []})),
  seen: vi.fn(() => Promise.resolve()),
  saveBlend: vi.fn(() => Promise.resolve({saved: true, bytes: 10})),
  stop: vi.fn(() => Promise.resolve(true)),
  onEvent: vi.fn(() => () => undefined),
  picture: (key, file) => `/services/blok-render/blender-jobs/${key}/${file}`,
});

const desktopBlender = (): BlenderBridge => ({
  status: vi.fn(() => Promise.resolve(STATUS)),
  install: vi.fn(() => Promise.resolve(STATUS)),
  choose: vi.fn(() => Promise.resolve(STATUS)),
  render: vi.fn(() => Promise.resolve({key: KEY, cached: true, files: ['full.png']})),
  stop: vi.fn(() => Promise.resolve(false)),
  onEvent: vi.fn(() => () => undefined),
});

/** The page in a browser: a window without `desktop`. */
const inBrowser = () => vi.stubGlobal('window', {});
/** The page in the desktop app: a window whose `desktop` has `blender` or not. */
const inDesktop = (blender?: BlenderBridge) => vi.stubGlobal('window', {desktop: blender ? {blender} : {}});

afterEach(() => {
  setWebBlenderBridge(null);
  vi.unstubAllGlobals();
});

describe('blenderBridge', () => {
  it('is none in a browser with no web bridge set, and its pictures are the desktop app\'s addresses', () => {
    inBrowser();
    expect(blenderBridge()).toBeUndefined();
    expect(usingWebBlenderBridge()).toBe(false);
    expect(blenderPictureUrl(KEY, 'full.png')).toBe(`app://local/blender-jobs/${KEY}/full.png`);
  });

  it('is the web bridge in a browser, the same object while it is set, with its pictures at the service', async () => {
    inBrowser();
    const bridge = webBridge();
    setWebBlenderBridge(bridge);

    expect(blenderBridge()).toBe(bridge);
    expect(blenderBridge()).toBe(blenderBridge());
    expect(usingWebBlenderBridge()).toBe(true);
    await expect(blenderBridge()?.status()).resolves.toEqual(STATUS);
    // The view's own helper gives the same address; a key is still found in it by blender-jobs/<key>/.
    expect(blenderPicture(KEY, 'index.png')).toBe(`/services/blok-render/blender-jobs/${KEY}/index.png`);
    expect(/blender-jobs\/([0-9a-f]{40})\//.exec(blenderPicture(KEY, 'full.png'))?.[1]).toBe(KEY);
    // The web bridge has no renderSite: a view finds it absent, as in a desktop app that has none.
    expect(blenderBridge()?.renderSite).toBeUndefined();
  });

  it("is the desktop app's own bridge in the desktop app, whatever web bridge is set, with app://local pictures", async () => {
    const own = desktopBlender();
    inDesktop(own);
    setWebBlenderBridge(webBridge());

    expect(blenderBridge()).toBe(own);
    expect(usingWebBlenderBridge()).toBe(false);
    expect(blenderPicture(KEY, 'full.png')).toBe(`app://local/blender-jobs/${KEY}/full.png`);
    await blenderBridge()?.stop();
    expect(own.stop).toHaveBeenCalledTimes(1);
  });

  it('is none in a desktop app that has no blender bridge, even with a web bridge set', () => {
    inDesktop();
    setWebBlenderBridge(webBridge());

    expect(blenderBridge()).toBeUndefined();
    expect(usingWebBlenderBridge()).toBe(false);
  });

  it('is none again once the web bridge is taken away', () => {
    inBrowser();
    setWebBlenderBridge(webBridge());
    setWebBlenderBridge(null);

    expect(blenderBridge()).toBeUndefined();
    expect(blenderPictureUrl(KEY, 'full.png')).toBe(`app://local/blender-jobs/${KEY}/full.png`);
  });

  it('is the web bridge where there is no window at all (plain Node), as there is no desktop app either', () => {
    vi.stubGlobal('window', undefined);
    setWebBlenderBridge(webBridge());

    expect(blenderBridge()).toBeDefined();
    expect(usingWebBlenderBridge()).toBe(true);
  });
});
