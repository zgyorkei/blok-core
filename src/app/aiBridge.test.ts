/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// AICP.CHROME.AI: the AI bridge is the desktop app's `window.desktop.ai` where the page runs in the desktop app, else the
// web bridge an app set (a service on this computer). The page is a browser here when `window` is stubbed without `desktop`.
import {afterEach, describe, expect, it, vi} from 'vitest';
import {aiBridge, setWebAiBridge, usingWebAiBridge, type AiBridge} from './aiBridge';

/** What a web bridge answers: the settings calls and the room picture, as the desktop's bridge has them. */
const webBridge = (): AiBridge => ({
  getConfig: vi.fn(async () => ({hasKey: true, keyVariable: 'GEMINI_API_KEY', model: null, baseUrl: null})),
  setConfig: vi.fn(async () => ({hasKey: true, keyVariable: 'GEMINI_API_KEY', model: 'm', baseUrl: null})),
  generateRoomImage: vi.fn(async () => ({file: 'render-1.png', mimeType: 'image/png'})),
  getRoutes: vi.fn(async () => ({useClaudeCode: true, claudeCode: {program: false, signIn: false}, models: {}, log: 'logs\\ai.log'})),
});

const desktopAi = (): AiBridge => ({
  getConfig: vi.fn(async () => ({hasKey: false, keyVariable: 'GEMINI_API_KEY', model: null, baseUrl: null})),
  setConfig: vi.fn(async () => ({hasKey: false, keyVariable: 'GEMINI_API_KEY', model: null, baseUrl: null})),
  generateRoomImage: vi.fn(async () => ({file: 'render-2.png', mimeType: 'image/png'})),
});

/** The page in a browser: a window without `desktop`. */
const inBrowser = () => vi.stubGlobal('window', {});
/** The page in the desktop app: a window whose `desktop` has `ai` or not. */
const inDesktop = (ai?: AiBridge) => vi.stubGlobal('window', {desktop: ai ? {ai} : {}});

afterEach(() => {
  setWebAiBridge(null);
  vi.unstubAllGlobals();
});

describe('aiBridge', () => {
  it('is none in a browser with no web bridge set', () => {
    inBrowser();
    expect(aiBridge()).toBeUndefined();
    expect(usingWebAiBridge()).toBe(false);
  });

  it('is the web bridge in a browser, the same object while it is set', () => {
    inBrowser();
    const bridge = webBridge();
    setWebAiBridge(bridge);

    expect(aiBridge()).toBe(bridge);
    expect(aiBridge()).toBe(aiBridge());
    expect(usingWebAiBridge()).toBe(true);
  });

  it('answers each call of the web bridge, and leaves out one it has not', async () => {
    inBrowser();
    const bridge = webBridge();
    setWebAiBridge(bridge);

    await expect(aiBridge()?.getConfig()).resolves.toMatchObject({hasKey: true});
    await expect(aiBridge()?.generateRoomImage({prompt: 'a room', referencePng: null})).resolves.toMatchObject({file: 'render-1.png'});
    expect(bridge.generateRoomImage).toHaveBeenCalledWith({prompt: 'a room', referencePng: null});
    // The bridge has no copyImage nor onKeysWanted: a view finds them absent, as the desktop app's absent ones are.
    expect(aiBridge()?.copyImage).toBeUndefined();
    expect(aiBridge()?.onKeysWanted).toBeUndefined();
  });

  it("is the desktop app's own bridge in the desktop app, whatever web bridge is set", async () => {
    const own = desktopAi();
    inDesktop(own);
    setWebAiBridge(webBridge());

    expect(aiBridge()).toBe(own);
    expect(usingWebAiBridge()).toBe(false);
    await aiBridge()?.generateRoomImage({prompt: 'a room', referencePng: null});
    expect(own.generateRoomImage).toHaveBeenCalledTimes(1);
  });

  it('is none in a desktop app that has no ai bridge, even with a web bridge set', () => {
    inDesktop();
    setWebAiBridge(webBridge());

    expect(aiBridge()).toBeUndefined();
    expect(usingWebAiBridge()).toBe(false);
  });

  it('is none again once the web bridge is taken away', () => {
    inBrowser();
    setWebAiBridge(webBridge());
    setWebAiBridge(null);

    expect(aiBridge()).toBeUndefined();
  });

  it('is the web bridge where there is no window at all (plain Node), as there is no desktop app either', () => {
    vi.stubGlobal('window', undefined);
    setWebAiBridge(webBridge());

    expect(aiBridge()).toBeDefined();
    expect(usingWebAiBridge()).toBe(true);
  });
});
