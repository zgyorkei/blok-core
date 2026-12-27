/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Where an assistant reaches the page (AICP.CHROME.MCP): how an assistant starts the app's MCP server (`setup`, shown by
 * Connect an assistant), which project the window has open (`workspace`), an assistant's change to it (`onChange`, answered
 * with `reply`) and the ask to save it before a tool reads its file (`onFlush`, answered with `flushed`). The workspace and
 * the project list read it. In the desktop app it is the app's own bridge, `window.desktop.mcp`, as before: nothing here
 * changes it. In the browser-only build there is no `window.desktop`, and an app may set a web bridge instead
 * (`setWebMcpBridge`): a service on this computer that runs the same MCP server and hands its changes to the page (BLOK.AI's
 * client of its MCP service, src/mcp/webMcpBridge.ts). The page never gets a partial `window.desktop`, since apps read
 * `!window.desktop` to know they are in a browser.
 *
 * Connect an assistant is on offer where this bridge is there: without one it is hidden, as before.
 */

import type {DesktopBridge} from '../types/bridge';

/** The desktop's calls for an assistant, as a web bridge answers them too. */
export type McpBridge = NonNullable<DesktopBridge['mcp']>;

/** How an assistant starts the server: the command, its arguments and environment, whether it is installed, the data folder. */
export type McpSetup = Awaited<ReturnType<McpBridge['setup']>>;

let WEB: McpBridge | null = null;

/** The desktop app's MCP bridge, when the page runs in the desktop app (undefined where it has none); null in a browser or in Node. */
const desktop = (): {mcp: McpBridge | undefined} | null =>
  typeof window !== 'undefined' && window.desktop ? {mcp: window.desktop.mcp} : null;

/**
 * Sets the MCP bridge the browser build reaches, or takes it away with null. An app sets it once at start, before the first
 * render. In the desktop app it is never used: `window.desktop.mcp` stays the bridge.
 */
export function setWebMcpBridge(bridge: McpBridge | null): void {
  WEB = bridge;
}

/**
 * The MCP bridge: the desktop app's `window.desktop.mcp` where the page runs in the desktop app (where it has none, none, as
 * before); otherwise the web bridge an app set; undefined without either.
 */
export function mcpBridge(): McpBridge | undefined {
  const app = desktop();
  if (app) return app.mcp;
  return WEB ?? undefined;
}

/** Whether the MCP bridge is the web one: a browser, with a web bridge set. */
export function usingWebMcpBridge(): boolean {
  return !desktop() && WEB !== null;
}
