/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The app's project store (projectStore.cjs): in the desktop app, over Electron, the projects in its userData folder;
 * in a process without Electron, the store its host gave first (provideProjectStore), so every file that reaches the
 * projects through this one (planDocuments.cjs, projectRenders.cjs, the MCP server, an app's own) gets that one store.
 *
 * Electron is read when this file loads and each of its parts when it is used, so a spec's stand-in for Electron, set
 * before the load and changed after it (a dialog's answer), is the one asked.
 */

'use strict';

const {createProjectStore, providedProjectStore} = require('./projectStore.cjs');

/** The parts of Electron the store needs, read as they are used. */
function electronHost(electron) {
  return {
    dataFolder: () => electron.app.getPath('userData'),
    documentsFolder: () => electron.app.getPath('documents'),
    showSaveDialog: (win, options) => electron.dialog.showSaveDialog(win, options),
    showOpenDialog: (win, options) => electron.dialog.showOpenDialog(win, options),
    trashItem: (dir) => electron.shell.trashItem(dir),
    openPath: (file) => electron.shell.openPath(file),
  };
}

function desktopStore() {
  let electron = null;
  try {
    electron = require('electron');
  } catch {
    /* no Electron here: said below */
  }
  // Outside Electron, require('electron') is the path of its executable (a string), or nothing at all.
  if (!electron || typeof electron !== 'object' || !electron.app || !electron.dialog || !electron.shell) {
    throw new Error('The projects code runs in the desktop app, or where its host gave a project store first (provideProjectStore in electron/projectStore.cjs).');
  }
  return createProjectStore(electronHost(electron));
}

module.exports = providedProjectStore() ?? desktopStore();
