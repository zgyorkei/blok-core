/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// AICP.CHROME.DIAGNOSTICS: the diagnostics bridge is the desktop app's `window.desktop.diagnostics` where the page runs in
// the desktop app, else the web bridge an app set (a service on this computer). The page is a browser here when `window` is
// stubbed without `desktop`.
import {afterEach, describe, expect, it, vi} from 'vitest';
import {diagnosticsBridge, setWebDiagnosticsBridge, usingWebDiagnosticsBridge, type DiagnosticsBridge} from './diagnosticsBridge';

const bridge = (): DiagnosticsBridge => ({
  report: vi.fn(() => Promise.resolve({name: 'Flat 1', text: '{}', prompt: 'Make it better'})),
  save: vi.fn(() => Promise.resolve({saved: true, name: 'report.json'})),
  showLogs: vi.fn(() => Promise.resolve('')),
});

/** The page in a browser: a window without `desktop`. */
const inBrowser = () => vi.stubGlobal('window', {});
/** The page in the desktop app: a window whose `desktop` has a diagnostics bridge or not. */
const inDesktop = (own?: DiagnosticsBridge) => vi.stubGlobal('window', {desktop: own ? {diagnostics: own} : {}});

afterEach(() => {
  setWebDiagnosticsBridge(null);
  vi.unstubAllGlobals();
});

describe('diagnosticsBridge', () => {
  it('is none in a browser with no web bridge set', () => {
    inBrowser();
    expect(diagnosticsBridge()).toBeUndefined();
    expect(usingWebDiagnosticsBridge()).toBe(false);
  });

  it('is the web bridge in a browser, the same object while it is set', async () => {
    inBrowser();
    const web = bridge();
    setWebDiagnosticsBridge(web);

    expect(diagnosticsBridge()).toBe(web);
    // The report dialog's effect depends on it: the same object each render, so the report is not made again.
    expect(diagnosticsBridge()).toBe(diagnosticsBridge());
    expect(usingWebDiagnosticsBridge()).toBe(true);
    await expect(diagnosticsBridge()?.report({kind: 'project', id: 'a-project'})).resolves.toEqual({name: 'Flat 1', text: '{}', prompt: 'Make it better'});
    expect(web.report).toHaveBeenCalledWith({kind: 'project', id: 'a-project'});
    await expect(diagnosticsBridge()?.save('{}', 'Flat 1')).resolves.toEqual({saved: true, name: 'report.json'});
    await expect(diagnosticsBridge()?.showLogs()).resolves.toBe('');
  });

  it("is the desktop app's own bridge in the desktop app, whatever web bridge is set", async () => {
    const own = bridge();
    inDesktop(own);
    const web = bridge();
    setWebDiagnosticsBridge(web);

    expect(diagnosticsBridge()).toBe(own);
    expect(usingWebDiagnosticsBridge()).toBe(false);
    await diagnosticsBridge()?.showLogs();
    expect(own.showLogs).toHaveBeenCalled();
    expect(web.showLogs).not.toHaveBeenCalled();
  });

  it('is none in a desktop app that has no diagnostics bridge, even with a web bridge set', () => {
    inDesktop();
    setWebDiagnosticsBridge(bridge());

    expect(diagnosticsBridge()).toBeUndefined();
    expect(usingWebDiagnosticsBridge()).toBe(false);
  });

  it('is none again once the web bridge is taken away', () => {
    inBrowser();
    setWebDiagnosticsBridge(bridge());
    setWebDiagnosticsBridge(null);

    expect(diagnosticsBridge()).toBeUndefined();
    expect(usingWebDiagnosticsBridge()).toBe(false);
  });

  it('is the web bridge where there is no window at all (plain Node), as there is no desktop app either', () => {
    vi.stubGlobal('window', undefined);
    setWebDiagnosticsBridge(bridge());

    expect(diagnosticsBridge()).toBeDefined();
    expect(usingWebDiagnosticsBridge()).toBe(true);
  });
});
