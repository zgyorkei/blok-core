/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// AICP.CHROME.VIEWER: the viewer bridge is the desktop app's `window.desktop.viewer` where the page runs in the desktop
// app, else the web bridge an app set (a service on this computer). The page is a browser here when `window` is stubbed
// without `desktop`.
import {afterEach, describe, expect, it, vi} from 'vitest';
import type {ViewerPublishStatus} from '../types/items';
import {setWebViewerBridge, usingWebViewerBridge, viewerBridge, type ViewerBridge} from './viewerBridge';

const NOW: ViewerPublishStatus = {
  account: {client: true, clientProject: '123', signedIn: true, email: 'someone@example.com'},
  viewerUrl: 'https://example.com/viewer/',
  folderUrl: null,
  projects: [],
};

const bridge = (): ViewerBridge => ({
  status: vi.fn(() => Promise.resolve(NOW)),
  chooseClient: vi.fn(() => Promise.resolve(NOW)),
  signIn: vi.fn(() => Promise.resolve(NOW)),
  signOut: vi.fn(() => Promise.resolve(NOW)),
  publish: vi.fn(() => Promise.resolve(NOW)),
  publishNow: vi.fn(() => Promise.resolve(NOW)),
  unpublish: vi.fn(() => Promise.resolve(NOW)),
  openLink: vi.fn(() => Promise.resolve()),
});

/** The page in a browser: a window without `desktop`. */
const inBrowser = () => vi.stubGlobal('window', {});
/** The page in the desktop app: a window whose `desktop` has a viewer bridge or not. */
const inDesktop = (own?: ViewerBridge) => vi.stubGlobal('window', {desktop: own ? {viewer: own} : {}});

afterEach(() => {
  setWebViewerBridge(null);
  vi.unstubAllGlobals();
});

describe('viewerBridge', () => {
  it('is none in a browser with no web bridge set', () => {
    inBrowser();
    expect(viewerBridge()).toBeUndefined();
    expect(usingWebViewerBridge()).toBe(false);
  });

  it('is the web bridge in a browser, the same object while it is set', async () => {
    inBrowser();
    const web = bridge();
    setWebViewerBridge(web);

    expect(viewerBridge()).toBe(web);
    // The publish dialog's refresh depends on it: the same object each render, so its timer is not set again.
    expect(viewerBridge()).toBe(viewerBridge());
    expect(usingWebViewerBridge()).toBe(true);
    await expect(viewerBridge()?.publish('a-project', 'Flat 1')).resolves.toEqual(NOW);
    expect(web.publish).toHaveBeenCalledWith('a-project', 'Flat 1');
    await viewerBridge()?.openLink('folder');
    expect(web.openLink).toHaveBeenCalledWith('folder');
  });

  it("is the desktop app's own bridge in the desktop app, whatever web bridge is set", async () => {
    const own = bridge();
    inDesktop(own);
    const web = bridge();
    setWebViewerBridge(web);

    expect(viewerBridge()).toBe(own);
    expect(usingWebViewerBridge()).toBe(false);
    await viewerBridge()?.status();
    expect(own.status).toHaveBeenCalled();
    expect(web.status).not.toHaveBeenCalled();
  });

  it('is none in a desktop app that has no viewer bridge, even with a web bridge set', () => {
    inDesktop();
    setWebViewerBridge(bridge());

    expect(viewerBridge()).toBeUndefined();
    expect(usingWebViewerBridge()).toBe(false);
  });

  it('is none again once the web bridge is taken away', () => {
    inBrowser();
    setWebViewerBridge(bridge());
    setWebViewerBridge(null);

    expect(viewerBridge()).toBeUndefined();
    expect(usingWebViewerBridge()).toBe(false);
  });

  it('is the web bridge where there is no window at all (plain Node), as there is no desktop app either', () => {
    vi.stubGlobal('window', undefined);
    setWebViewerBridge(bridge());

    expect(viewerBridge()).toBeDefined();
    expect(usingWebViewerBridge()).toBe(true);
  });
});
