/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Electron, faked for the specs: the library does not install it (an app
 * does), so `require('electron')` answers with a plain object instead. Loading
 * this file puts the fake in place for the whole process; `fakeElectron(fake)`
 * swaps in what a spec needs before it loads the module under test (a module
 * takes what it wants from Electron as it loads, so a spec loads it afresh).
 *
 * Also a preload for a plain Node process (node -r this-file), so a module can
 * be loaded from ESM there as an app's main process would.
 */

const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');

const noop = () => {};

/** What any module may take from Electron as it loads: nothing in it does any work. */
function standard() {
  const home = path.join(os.tmpdir(), `blok-core-fake-electron-${process.pid}`);
  return {
    app: {
      getPath: () => home,
      getAppPath: () => process.cwd(),
      getName: () => 'blok-core-test',
      getVersion: () => '0.0.0',
      isPackaged: false,
      on: noop,
      whenReady: () => Promise.resolve(),
      quit: noop,
    },
    BrowserWindow: Object.assign(function BrowserWindow() {}, {getAllWindows: () => [], fromWebContents: () => null}),
    clipboard: {write: async () => {}, writeText: async () => {}},
    ClipboardItem: class ClipboardItem {
      constructor(items) { this.types = Object.keys(items ?? {}); }
    },
    contextBridge: {exposeInMainWorld: noop},
    dialog: {showOpenDialog: async () => ({canceled: true, filePaths: []}), showSaveDialog: async () => ({canceled: true}), showMessageBox: async () => ({response: 0})},
    ipcMain: {handle: noop, on: noop, removeHandler: noop},
    // The preload asks for the bridge's tree as it loads: an empty one here.
    ipcRenderer: {invoke: async () => undefined, on: noop, removeListener: noop, send: noop, sendSync: () => ({bridge: {}})},
    Menu: {setApplicationMenu: noop, buildFromTemplate: () => ({})},
    nativeImage: {createFromPath: () => ({isEmpty: () => true}), createFromBuffer: () => ({isEmpty: () => true})},
    net: {fetch: async () => { throw new Error('No network in the specs.'); }},
    protocol: {registerSchemesAsPrivileged: noop, handle: noop},
    screen: {getPrimaryDisplay: () => ({workAreaSize: {width: 1600, height: 1000}})},
    session: {defaultSession: {}, fromPartition: () => ({})},
    shell: {openPath: async () => '', openExternal: async () => {}, showItemInFolder: noop},
  };
}

// Kept on Module, so a second copy of this file (a spec that clears the require cache) shares it.
if (!Module.__blokCoreFakeElectron) {
  const state = {fake: standard()};
  const load = Module._load;
  Module._load = function fakeElectronLoad(request, parent, isMain) {
    if (request === 'electron') return state.fake;
    return load.call(this, request, parent, isMain);
  };
  Module.__blokCoreFakeElectron = state;
}
const state = Module.__blokCoreFakeElectron;

/** Puts `fake` (or the standard fake) in Electron's place; returns it. */
function fakeElectron(fake) {
  state.fake = fake ?? standard();
  return state.fake;
}

module.exports = {fakeElectron, standard};
