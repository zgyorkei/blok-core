/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Who the app is, to the desktop's main process: the same identity the page
 * registers through blok-core/app/identity (src/app/identity.ts), read from
 * one file the app keeps (its electron/identity.json), so the two never
 * disagree. The app registers it once, first thing in its main.cjs, before any
 * other blok-core/electron module is required; the data folder, the window,
 * the assistant's server, the logs and the texts people read all take their
 * names from it.
 *
 *   name        'BLOK.AI', as people read it
 *   appId       'com.blokai.app', the installer's and the desktop's
 *   dataFolder  'blok-ai', under %APPDATA% (the user's) and %LOCALAPPDATA% (the machine's)
 *   icon        'icon.svg', relative to the page
 *   title       the window's title
 *   mcpName     its name to an assistant
 *   port        the page's port while developed
 *   envPrefix   what its environment settings start with ('BLOKAI' reads BLOKAI_USER_DATA);
 *               by default the name in capitals, letters and digits only
 *   aiEnvPrefix what the own AI keys' variables start with ('AICP' reads AICP_ANTHROPIC_API_KEY;
 *               AICP.AI-KEYS, electron/ai/keys.cjs); by default its envPrefix
 *   legacy     {folders, envPrefixes}: the data folders and setting prefixes it had under
 *               earlier names, newest first, moved in from and still read
 *   itemModes   the kinds of project the app offers, ['industrial'], ['domestic'] or both: the page
 *               leaves out the Domestic or Industrial switch when only one is named (the main
 *               process does not read it, but fails here on a list the page would refuse)
 */

'use strict';

let identity = null;

const REQUIRED = ['name', 'appId', 'dataFolder', 'title', 'mcpName'];
const ITEM_MODES = ['domestic', 'industrial'];

/** Registers the app's identity; a second registration replaces the first. */
function registerAppIdentity(app) {
  if (!app || typeof app !== 'object') throw new TypeError('An app identity is an object.');
  for (const key of REQUIRED) {
    if (typeof app[key] !== 'string' || !app[key].trim()) throw new TypeError(`An app identity needs its ${key}.`);
  }
  if (/[\\/]/.test(app.dataFolder)) throw new TypeError('An app identity\'s dataFolder is a folder name, not a path.');
  if (app.itemModes !== undefined && (!Array.isArray(app.itemModes) || app.itemModes.length === 0 || app.itemModes.some((mode) => !ITEM_MODES.includes(mode)))) {
    throw new TypeError(`An app identity's itemModes lists 'domestic', 'industrial' or both, not ${JSON.stringify(app.itemModes)}.`);
  }
  if (app.aiEnvPrefix !== undefined && (typeof app.aiEnvPrefix !== 'string' || !/^[A-Z][A-Z0-9_]*$/.test(app.aiEnvPrefix.replace(/_+$/, '')))) {
    throw new TypeError(`An app identity's aiEnvPrefix is in capitals, letters, digits and underscores ('AICP'), not ${JSON.stringify(app.aiEnvPrefix)}.`);
  }
  identity = Object.freeze({...app, legacy: Object.freeze({folders: [], envPrefixes: [], ...(app.legacy ?? {})})});
  return identity;
}

/** Whether an identity is registered. */
function hasAppIdentity() {
  return identity !== null;
}

/** The app's identity; an app that registered none is told so. */
function appIdentity() {
  if (!identity) throw new Error('No app identity is registered (registerAppIdentity from blok-core/electron/identity.cjs, first thing in main.cjs).');
  return identity;
}

/** The prefixes its environment settings are read under, its own first. */
function envPrefixes() {
  const app = appIdentity();
  const own = app.envPrefix || app.name.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return [own, ...app.legacy.envPrefixes.filter((prefix) => prefix && prefix !== own)];
}

/**
 * An environment setting of the app's, `<prefix>_<name>` under its own prefix
 * or one it had before: env('USER_DATA') reads BLOKAI_USER_DATA, then
 * BLUEPRAINT_USER_DATA. Undefined when none is set to something.
 */
function env(name, environment = process.env) {
  for (const prefix of envPrefixes()) {
    const value = environment[`${prefix}_${name}`];
    if (typeof value === 'string' && value.trim()) return value;
  }
  return undefined;
}

/** The data folders it had under earlier names, newest first. */
function legacyFolders() {
  return [...appIdentity().legacy.folders];
}

module.exports = {registerAppIdentity, hasAppIdentity, appIdentity, envPrefixes, env, legacyFolders};
