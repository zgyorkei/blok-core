/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

'use strict';

/**
 * What a module offers the page (shell.cjs, a module's bridge): each a spec the
 * generic preload (preload.cjs) turns into a function under window.desktop.
 *
 *   invoke(channel)   a method the page calls and awaits, answered by ctx.handle(channel)
 *   send(channel)     a message the page sends, taken by ctx.on(channel)
 *   sendSync(channel) a message the page sends and waits for, blocking: only for a save while the window closes
 *   listen(channel)   a listener the page adds to what is sent on the channel; it returns the way to stop listening
 *   url(prefix)       a file's URL: the prefix and the file's name, escaped
 *
 * Kept apart from shell.cjs, which needs Electron, so a module's file can be
 * loaded (and tested) without it.
 */

const invoke = (channel) => ({$: 'invoke', channel});
const send = (channel) => ({$: 'send', channel});
const sendSync = (channel) => ({$: 'sendSync', channel});
const listen = (channel) => ({$: 'listen', channel});
const url = (prefix) => ({$: 'url', prefix});

const isLeaf = (node) => node !== null && typeof node === 'object' && typeof node.$ === 'string';
const isBranch = (node) => node !== null && typeof node === 'object' && !Array.isArray(node) && !isLeaf(node);

/** Merges bridge trees: a branch takes both sides' keys; a leaf or value named twice is a mistake. */
function mergeBridge(into, from, where = 'desktop') {
  for (const [key, value] of Object.entries(from ?? {})) {
    const at = `${where}.${key}`;
    if (!(key in into)) into[key] = isBranch(value) ? mergeBridge({}, value, at) : value;
    else if (isBranch(into[key]) && isBranch(value)) mergeBridge(into[key], value, at);
    else throw new Error(`${at} is offered twice.`);
  }
  return into;
}

/** Every channel a bridge tree names, with its kind, to check each is answered. */
function bridgeChannels(tree, out = []) {
  for (const value of Object.values(tree ?? {})) {
    if (isLeaf(value)) {
      if (value.channel) out.push({kind: value.$, channel: value.channel});
    } else if (isBranch(value)) bridgeChannels(value, out);
  }
  return out;
}

module.exports = {invoke, send, sendSync, listen, url, isLeaf, mergeBridge, bridgeChannels};
