/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

'use strict';

// The renderer runs sandboxed with context isolation on, so this bridge is the
// only channel it has into the main process. It exposes named operations
// rather than a general IPC pipe, so the renderer cannot reach anything the
// main process did not deliberately offer: what it offers is the tree the
// shell's modules declared (shell.cjs, bridge), asked for once as the window
// loads. A sandboxed preload cannot require the library's other files, so this
// one stands alone.

const {contextBridge, ipcRenderer} = require('electron');

/** The channel the shell answers with the bridge on (shell.cjs BRIDGE_CHANNEL). */
const BRIDGE_CHANNEL = 'blok-core:bridge';

const isLeaf = (node) => node !== null && typeof node === 'object' && typeof node.$ === 'string';

/** One offered operation, from its spec. */
function leaf(spec) {
  switch (spec.$) {
    case 'invoke':
      return (...args) => ipcRenderer.invoke(spec.channel, ...args);
    case 'send':
      return (...args) => ipcRenderer.send(spec.channel, ...args);
    case 'sendSync':
      return (...args) => ipcRenderer.sendSync(spec.channel, ...args);
    case 'listen':
      // Returns the way to stop listening.
      return (listener) => {
        const handler = (_event, ...args) => listener(...args);
        ipcRenderer.on(spec.channel, handler);
        return () => ipcRenderer.removeListener(spec.channel, handler);
      };
    case 'url':
      return (file) => `${spec.prefix}${encodeURIComponent(file)}`;
    default:
      throw new Error(`The bridge offers something unknown: ${spec.$}`);
  }
}

/** The page's API, from the bridge's tree: branches stay objects, leaves become functions, values stay values. */
function build(tree) {
  const out = {};
  for (const [key, value] of Object.entries(tree ?? {})) {
    if (isLeaf(value)) out[key] = leaf(value);
    else if (value !== null && typeof value === 'object' && !Array.isArray(value)) out[key] = build(value);
    else out[key] = value;
  }
  return out;
}

const {bridge} = ipcRenderer.sendSync(BRIDGE_CHANNEL) ?? {bridge: {}};

contextBridge.exposeInMainWorld('desktop', {
  isElectron: true,
  platform: process.platform,
  versions: {
    chrome: process.versions.chrome,
    electron: process.versions.electron,
    node: process.versions.node,
  },
  ...build(bridge),
});
