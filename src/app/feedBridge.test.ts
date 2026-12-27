/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// AICP.CHROME.FEED: the feed bridge is the desktop app's `window.desktop.feed` where the page runs in the desktop app, else the
// web bridge an app set (a service on this computer). The page is a browser here when `window` is stubbed without `desktop`.
import {afterEach, describe, expect, it, vi} from 'vitest';
import {feedBridge, setWebFeedBridge, usingWebFeedBridge, type FeedBridge} from './feedBridge';

const state = (shared: boolean) => ({
  shared,
  url: shared ? 'http://127.0.0.1:48155/api/wishlist-feed/0123456789abcdef0123456789abcdef' : null,
  running: true,
  error: null,
  feedId: 'blok-ai-a-project',
});

const bridge = (): FeedBridge => ({
  state: vi.fn(() => Promise.resolve(state(false))),
  share: vi.fn(() => Promise.resolve(state(true))),
  renew: vi.fn(() => Promise.resolve(state(true))),
  unshare: vi.fn(() => Promise.resolve(state(false))),
});

/** The page in a browser: a window without `desktop`. */
const inBrowser = () => vi.stubGlobal('window', {});
/** The page in the desktop app: a window whose `desktop` has a feed bridge or not. */
const inDesktop = (own?: FeedBridge) => vi.stubGlobal('window', {desktop: own ? {feed: own} : {}});

afterEach(() => {
  setWebFeedBridge(null);
  vi.unstubAllGlobals();
});

describe('feedBridge', () => {
  it('is none in a browser with no web bridge set', () => {
    inBrowser();
    expect(feedBridge()).toBeUndefined();
    expect(usingWebFeedBridge()).toBe(false);
  });

  it('is the web bridge in a browser, the same object while it is set', async () => {
    inBrowser();
    const web = bridge();
    setWebFeedBridge(web);

    expect(feedBridge()).toBe(web);
    // The card's effect depends on it: the same object each render, so the state is not asked again and again.
    expect(feedBridge()).toBe(feedBridge());
    expect(usingWebFeedBridge()).toBe(true);
    await expect(feedBridge()?.state('a-project')).resolves.toEqual(state(false));
    expect(web.state).toHaveBeenCalledWith('a-project');
    await expect(feedBridge()?.share('a-project')).resolves.toEqual(state(true));
    await expect(feedBridge()?.renew('a-project')).resolves.toEqual(state(true));
    await expect(feedBridge()?.unshare('a-project')).resolves.toEqual(state(false));
  });

  it("is the desktop app's own bridge in the desktop app, whatever web bridge is set", async () => {
    const own = bridge();
    inDesktop(own);
    const web = bridge();
    setWebFeedBridge(web);

    expect(feedBridge()).toBe(own);
    expect(usingWebFeedBridge()).toBe(false);
    await feedBridge()?.share('a-project');
    expect(own.share).toHaveBeenCalledWith('a-project');
    expect(web.share).not.toHaveBeenCalled();
  });

  it('is none in a desktop app that has no feed bridge, even with a web bridge set', () => {
    inDesktop();
    setWebFeedBridge(bridge());

    expect(feedBridge()).toBeUndefined();
    expect(usingWebFeedBridge()).toBe(false);
  });

  it('is none again once the web bridge is taken away', () => {
    inBrowser();
    setWebFeedBridge(bridge());
    setWebFeedBridge(null);

    expect(feedBridge()).toBeUndefined();
    expect(usingWebFeedBridge()).toBe(false);
  });

  it('is the web bridge where there is no window at all (plain Node), as there is no desktop app either', () => {
    vi.stubGlobal('window', undefined);
    setWebFeedBridge(bridge());

    expect(feedBridge()).toBeDefined();
    expect(usingWebFeedBridge()).toBe(true);
  });
});
