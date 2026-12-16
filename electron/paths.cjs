/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Where the app is: its own folder (the one with its package.json, inside
 * app.asar once installed) and its built page (dist). The shell sets them as
 * it starts (shell.cjs start); a module that reads a file the app ships, such
 * as the built mcp-core.cjs or the samples, asks here instead of counting
 * folders up from its own place, which is inside node_modules/blok-core.
 */

'use strict';

const path = require('node:path');

let paths = null;

/** Sets the app's folder and its built page's; distDir defaults to <appDir>/dist. */
function setAppPaths({appDir, distDir}) {
  if (typeof appDir !== 'string' || !appDir) throw new TypeError('The app\'s folder is needed (appDir).');
  paths = {appDir: path.resolve(appDir), distDir: path.resolve(distDir || path.join(appDir, 'dist'))};
  return paths;
}

function known() {
  if (!paths) throw new Error('The app\'s folders are not set (start from blok-core/electron/shell.cjs, or setAppPaths).');
  return paths;
}

/** The app's own folder. */
const appDir = () => known().appDir;
/** The app's built page, dist. */
const distDir = () => known().distDir;
/** Whether they are set. */
const hasAppPaths = () => paths !== null;

module.exports = {setAppPaths, appDir, distDir, hasAppPaths};
