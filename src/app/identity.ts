/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Who the app is: its name, ids, folders and ports. The app registers it once
 * at start, before anything reads it; the shells, the project list and the
 * assistant setup read it instead of a name of their own. Plain data, without
 * React or the page, so the desktop's main process can read the same one.
 */
export interface AppIdentity {
  /** Its name as people read it ('BLOK.AI'); a name with a dot shows its last part accented in the list's header. */
  name: string;
  /** Its application id, reverse domain ('com.blokai.app'): the installer's and the desktop's. */
  appId: string;
  /** The folder its data is kept in, under the user's application data ('blok-ai'). */
  dataFolder: string;
  /** Its icon as the page loads it, relative to the page ('icon.svg'). */
  icon: string;
  /** The window's title while the project list shows. */
  title: string;
  /** Its name to an assistant, as its MCP server is added ('blok-ai'). */
  mcpName: string;
  /** The port its page is served on while developed (`vite --port`). */
  port: number;
  /** A line under its name in the list's header ('Building Planner'); none when absent. */
  tagline?: string;
  /** What an assistant is told the app is, by its MCP server (the desktop's); a sentence of the library's when absent. */
  about?: string;
  /** What its environment settings start with ('BLOKAI' reads BLOKAI_USER_DATA); the name in capitals when absent. */
  envPrefix?: string;
  /** The data folders and setting prefixes it had under earlier names, newest first: moved in from and still read. */
  legacy?: {folders?: string[]; envPrefixes?: string[]};
}

let identity: AppIdentity | null = null;

/** Registers the app's identity; a second registration replaces the first. */
export function registerAppIdentity(app: AppIdentity): void {
  identity = app;
}

/** Whether an identity is registered. */
export function hasAppIdentity(): boolean {
  return identity !== null;
}

/** The app's identity; an app that registered none is told so. */
export function appIdentity(): AppIdentity {
  if (!identity) throw new Error('No app identity is registered (registerAppIdentity from blok-core/app/identity).');
  return identity;
}
