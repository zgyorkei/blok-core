/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// AICP.CHROME.MCP: which bridge an assistant reaches the page through. In the desktop app it is `window.desktop.mcp` (none
// where the desktop has none); in a browser the web bridge an app set; nothing without either. The page is a browser here
// when `window` is stubbed without `desktop`.
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {mcpBridge, setWebMcpBridge, usingWebMcpBridge, type McpBridge} from './mcpBridge';

const bridge = (): McpBridge => ({
  setup: () => Promise.resolve({command: 'node', args: ['stdio.mjs'], env: {}, packaged: false, dataFolder: 'data'}),
  workspace: () => {},
  onChange: () => () => {},
  reply: () => {},
  onFlush: () => () => {},
  flushed: () => {},
});

afterEach(() => {
  setWebMcpBridge(null);
  vi.unstubAllGlobals();
});

describe('mcpBridge', () => {
  it('is none in a browser without a web bridge, and in plain Node', () => {
    expect(mcpBridge()).toBeUndefined();
    expect(usingWebMcpBridge()).toBe(false);
    vi.stubGlobal('window', {});
    expect(mcpBridge()).toBeUndefined();
    expect(usingWebMcpBridge()).toBe(false);
  });

  it('is the web bridge in a browser that set one, and none again once it is taken away', () => {
    vi.stubGlobal('window', {});
    const web = bridge();
    setWebMcpBridge(web);
    expect(mcpBridge()).toBe(web);
    expect(usingWebMcpBridge()).toBe(true);
    setWebMcpBridge(null);
    expect(mcpBridge()).toBeUndefined();
  });

  it("is the desktop app's own in the desktop app, never the web one", () => {
    const own = bridge();
    const web = bridge();
    setWebMcpBridge(web);
    vi.stubGlobal('window', {desktop: {mcp: own}});
    expect(mcpBridge()).toBe(own);
    expect(usingWebMcpBridge()).toBe(false);
  });

  it('is none in a desktop app without one, even with a web bridge set', () => {
    setWebMcpBridge(bridge());
    vi.stubGlobal('window', {desktop: {}});
    expect(mcpBridge()).toBeUndefined();
    expect(usingWebMcpBridge()).toBe(false);
  });

  it('is the one place the page reads the MCP bridge from', () => {
    const ui = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'ui');
    for (const file of ['Workspace.tsx', path.join('projects', 'AssistantSetup.tsx'), path.join('projects', 'ProjectList.tsx')]) {
      const text = readFileSync(path.join(ui, file), 'utf8');
      expect(text, file).not.toMatch(/desktop\?\.mcp|desktop\.mcp/);
      expect(text, file).toMatch(/mcpBridge\(\)/);
    }
  });
});
