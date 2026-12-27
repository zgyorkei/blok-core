/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// AICP.CHROME.SHELL: the version and the page's downloads. In the desktop app the version is `window.desktop.appVersion` and a
// download is the plain anchor one (the shell asks where to save); in a browser an app's web shell answers the version and
// is asked where a file goes, and the plain download is the fallback. The page is a browser here when `window` is stubbed
// without `desktop`.
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {appVersion, downloadFile, setWebShell} from './shellBridge';

const blob = () => new Blob(['{}'], {type: 'application/json'});

/** The anchors the page made, with whether each was clicked. */
let anchors: Array<{href?: string; download?: string; clicks: number}>;
let revoked: string[];

beforeEach(() => {
  anchors = [];
  revoked = [];
  vi.stubGlobal('document', {
    createElement: (tag: string) => {
      expect(tag).toBe('a');
      const anchor = {
        clicks: 0,
        click() {
          anchor.clicks += 1;
        },
      } as {href?: string; download?: string; clicks: number; click(): void};
      anchors.push(anchor);
      return anchor;
    },
  });
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url) => void revoked.push(url));
});

afterEach(() => {
  setWebShell(null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** The page in a browser: a window without `desktop`. */
const inBrowser = () => vi.stubGlobal('window', {});
/** The page in the desktop app: a window whose `desktop` has a version or not. */
const inDesktop = (version?: () => Promise<string>) => vi.stubGlobal('window', {desktop: version ? {appVersion: version} : {}});

describe('appVersion', () => {
  it('is none in a browser with no web shell set', async () => {
    inBrowser();
    await expect(appVersion()).resolves.toBeNull();
  });

  it("is the web shell's in a browser", async () => {
    inBrowser();
    setWebShell({appVersion: () => Promise.resolve('2026.1227.1')});
    await expect(appVersion()).resolves.toBe('2026.1227.1');
  });

  it('is none in a browser whose web shell has no version', async () => {
    inBrowser();
    setWebShell({saveFile: () => Promise.resolve(true)});
    await expect(appVersion()).resolves.toBeNull();
  });

  it("is the desktop app's own in the desktop app, whatever web shell is set", async () => {
    inDesktop(() => Promise.resolve('1.2.3'));
    const web = vi.fn(() => Promise.resolve('9.9.9'));
    setWebShell({appVersion: web});
    await expect(appVersion()).resolves.toBe('1.2.3');
    expect(web).not.toHaveBeenCalled();
  });

  it('is none in a desktop app of a build that has no version, even with a web shell set', async () => {
    inDesktop();
    setWebShell({appVersion: () => Promise.resolve('9.9.9')});
    await expect(appVersion()).resolves.toBeNull();
  });

  it('rejects when the answer fails, for the caller to leave the version out', async () => {
    inBrowser();
    setWebShell({appVersion: () => Promise.reject(new Error('the service is off'))});
    await expect(appVersion()).rejects.toThrow('the service is off');
  });

  it('is none in plain Node, where there is no window', async () => {
    await expect(appVersion()).resolves.toBeNull();
  });
});

describe('downloadFile', () => {
  it('is a plain anchor download in a browser with no web shell, done before it returns', () => {
    inBrowser();
    const done = downloadFile(blob(), 'a.json');

    expect(anchors.map((a) => [a.href, a.download, a.clicks])).toEqual([['blob:test', 'a.json', 1]]);
    expect(done).toBeInstanceOf(Promise);
  });

  it('releases the blob a minute later, not at the click', async () => {
    vi.useFakeTimers();
    inBrowser();
    await downloadFile(blob(), 'a.json');

    expect(revoked).toEqual([]);
    vi.advanceTimersByTime(60_000);
    expect(revoked).toEqual(['blob:test']);
  });

  it('asks the web shell first in a browser, and downloads nothing plainly when it took the file', async () => {
    inBrowser();
    const file = blob();
    const saveFile = vi.fn(() => Promise.resolve(true));
    setWebShell({saveFile});

    await downloadFile(file, 'a.json');
    expect(saveFile).toHaveBeenCalledWith(file, 'a.json');
    expect(anchors).toEqual([]);
  });

  it('asks the web shell in the same turn as the click, before any await', () => {
    inBrowser();
    const saveFile = vi.fn(() => Promise.resolve(true));
    setWebShell({saveFile});

    void downloadFile(blob(), 'a.json');
    expect(saveFile).toHaveBeenCalledTimes(1);
  });

  it('downloads plainly when the web shell says it could not ask', async () => {
    inBrowser();
    setWebShell({saveFile: () => Promise.resolve(false)});

    await downloadFile(blob(), 'a.json');
    expect(anchors.map((a) => [a.download, a.clicks])).toEqual([['a.json', 1]]);
  });

  it('downloads plainly when the web shell fails, as with a picker whose click was gone', async () => {
    inBrowser();
    setWebShell({saveFile: () => Promise.reject(new Error('needs a click'))});

    await downloadFile(blob(), 'a.json');
    expect(anchors.map((a) => [a.download, a.clicks])).toEqual([['a.json', 1]]);
  });

  it('downloads plainly when the web shell throws before it answers', async () => {
    inBrowser();
    setWebShell({
      saveFile: () => {
        throw new Error('no picker');
      },
    });

    await downloadFile(blob(), 'a.json');
    expect(anchors.map((a) => [a.download, a.clicks])).toEqual([['a.json', 1]]);
  });

  it('downloads plainly in a browser whose web shell has no save', async () => {
    inBrowser();
    setWebShell({appVersion: () => Promise.resolve('1')});

    await downloadFile(blob(), 'a.json');
    expect(anchors.map((a) => [a.download, a.clicks])).toEqual([['a.json', 1]]);
  });

  it("is the plain download in the desktop app, whatever web shell is set: the shell's own dialog asks", async () => {
    inDesktop();
    const saveFile = vi.fn(() => Promise.resolve(true));
    setWebShell({saveFile});

    await downloadFile(blob(), 'a.json');
    expect(saveFile).not.toHaveBeenCalled();
    expect(anchors.map((a) => [a.download, a.clicks])).toEqual([['a.json', 1]]);
  });
});
