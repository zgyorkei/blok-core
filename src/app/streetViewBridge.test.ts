/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// AICP.CHROME.STREET-VIEW: the Street View bridge is the desktop app's `window.desktop.streetView` where the page runs in
// the desktop app, else the web bridge an app set (a service on this computer). The page is a browser here when `window`
// is stubbed without `desktop`.
import {afterEach, describe, expect, it, vi} from 'vitest';
import {setWebStreetViewBridge, streetViewBridge, usingWebStreetViewBridge, type StreetViewBridge} from './streetViewBridge';

const bridge = (): StreetViewBridge => ({
  getConfig: vi.fn(() => Promise.resolve({hasKey: true, keyVariable: 'GOOGLE_MAPS_API_KEY', tileRequests: 0})),
  lookup: vi.fn(() => Promise.resolve({found: false as const, reason: 'No Street View there.'})),
  panorama: vi.fn(() =>
    Promise.resolve({
      panoId: 'pano-1',
      width: 512,
      height: 256,
      tileSize: 512,
      heading: 0,
      streetHeading: 90,
      date: '2025-09',
      copyright: '© Google',
      tiles: [],
    }),
  ),
});

/** The page in a browser: a window without `desktop`. */
const inBrowser = () => vi.stubGlobal('window', {});
/** The page in the desktop app: a window whose `desktop` has a Street View bridge or not. */
const inDesktop = (own?: StreetViewBridge) => vi.stubGlobal('window', {desktop: own ? {streetView: own} : {}});

afterEach(() => {
  setWebStreetViewBridge(null);
  vi.unstubAllGlobals();
});

describe('streetViewBridge', () => {
  it('is none in a browser with no web bridge set', () => {
    inBrowser();
    expect(streetViewBridge()).toBeUndefined();
    expect(usingWebStreetViewBridge()).toBe(false);
  });

  it("is the web bridge in a browser, the same object while it is set", async () => {
    inBrowser();
    const web = bridge();
    setWebStreetViewBridge(web);

    expect(streetViewBridge()).toBe(web);
    // The picker's and the settings' effects depend on it: the same object each render, so they do not run again.
    expect(streetViewBridge()).toBe(streetViewBridge());
    expect(usingWebStreetViewBridge()).toBe(true);
    await expect(streetViewBridge()?.getConfig()).resolves.toEqual({hasKey: true, keyVariable: 'GOOGLE_MAPS_API_KEY', tileRequests: 0});
    await expect(streetViewBridge()?.lookup('Fo utca 1')).resolves.toEqual({found: false, reason: 'No Street View there.'});
    expect(web.lookup).toHaveBeenCalledWith('Fo utca 1');
  });

  it("is the desktop app's own bridge in the desktop app, whatever web bridge is set", async () => {
    const own = bridge();
    inDesktop(own);
    const web = bridge();
    setWebStreetViewBridge(web);

    expect(streetViewBridge()).toBe(own);
    expect(usingWebStreetViewBridge()).toBe(false);
    await streetViewBridge()?.panorama('pano-1');
    expect(own.panorama).toHaveBeenCalledWith('pano-1');
    expect(web.panorama).not.toHaveBeenCalled();
  });

  it('is none in a desktop app that has no Street View bridge, even with a web bridge set', () => {
    inDesktop();
    setWebStreetViewBridge(bridge());

    expect(streetViewBridge()).toBeUndefined();
    expect(usingWebStreetViewBridge()).toBe(false);
  });

  it('is none again once the web bridge is taken away', () => {
    inBrowser();
    setWebStreetViewBridge(bridge());
    setWebStreetViewBridge(null);

    expect(streetViewBridge()).toBeUndefined();
    expect(usingWebStreetViewBridge()).toBe(false);
  });

  it('is the web bridge where there is no window at all (plain Node), as there is no desktop app either', () => {
    vi.stubGlobal('window', undefined);
    setWebStreetViewBridge(bridge());

    expect(streetViewBridge()).toBeDefined();
    expect(usingWebStreetViewBridge()).toBe(true);
  });
});
