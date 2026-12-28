/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

'use strict';

// An assistant's changes to a project, from the MCP server (mcp/), through
// the window that has it open, so it is shown and saved there; else to the
// project's file. Each window says which project it has open. The project
// rules come from the app's built dist/mcp-core.cjs (blok-core/mcp, bundled).
// Another program's fields of an open project that an app's part keeps (the
// relay's lamps, doors and kitchen choice) go to that window too, through
// project.apply (mcp/apply.cjs); a project open in no window is refused.

const path = require('node:path');
const {invoke, send, listen} = require('../bridgeSpec.cjs');
const {applyInWindow} = require('../mcp/apply.cjs');

let assistantBridge = null;
/** Starts the assistant bridge, once the module is set up. */
let startAssistantBridge = null;

module.exports = {
  id: 'mcp',
  bridge: {
    mcp: {
      /** How an assistant starts this copy of the app as its MCP server. */
      setup: invoke('mcp:setup'),
      /** Which project this window has open (or none). */
      workspace: send('mcp:workspace'),
      /** An assistant's change to the open project, for the window to take. Returns the way to stop listening. */
      onChange: listen('mcp:change'),
      /** The window's answer to a change. */
      reply: send('mcp:changed'),
      /** Asked to save the open project now, before an assistant reads it. Returns the way to stop listening. */
      onFlush: listen('mcp:flush'),
      /** The window's answer to a flush. */
      flushed: send('mcp:flushed'),
      /** Another program's fields of the open project (project.apply), for its parts to take and the window to save. Returns the way to stop listening. */
      onApply: listen('mcp:apply'),
      /** The window's answer to an apply, once saved. */
      applied: send('mcp:applied'),
    },
  },
  setup(ctx) {
    const {app, assertTrusted} = ctx;
    const {BrowserWindow} = require('electron');
    const projects = () => require('../projects.cjs');
    const openProjects = new Map();
    const mcpReplies = new Map();

    ctx.on('mcp:workspace', (event, projectId) => {
      try {
        assertTrusted(event);
      } catch {
        return;
      }
      if (typeof projectId === 'string' && projectId) openProjects.set(event.sender.id, projectId);
      else openProjects.delete(event.sender.id);
    });
    ctx.on('mcp:changed', (_event, requestId, answer) => {
      mcpReplies.get(requestId)?.(answer);
    });
    ctx.on('mcp:flushed', (_event, requestId, answer) => {
      mcpReplies.get(requestId)?.(answer);
    });
    ctx.on('mcp:applied', (_event, requestId, answer) => {
      mcpReplies.get(requestId)?.(answer);
    });
    const mcpCore = () => require(path.join(ctx.distDir, 'mcp-core.cjs'));
    /** Sends a window a request over `channel` and waits for its answer (sent back as `mcp:changed` or `mcp:flushed`). */
    const askWindow = (window, channel, message, timeoutMessage) =>
      new Promise((resolve, reject) => {
        const requestId = require('node:crypto').randomUUID();
        const timer = setTimeout(() => {
          mcpReplies.delete(requestId);
          reject(new Error(timeoutMessage));
        }, 15000);
        mcpReplies.set(requestId, (reply) => {
          clearTimeout(timer);
          mcpReplies.delete(requestId);
          resolve(reply);
        });
        window.webContents.send(channel, {requestId, ...message});
      });
    // The window saves its project once its user has been still for a while, not at each change, so the file can be
    // some seconds behind what the window shows. Before an assistant's tool reads a file, the windows that have
    // those projects open (all the open ones when none is named) write them: each answers when it has.
    const flushForAssistant = async ({projectIds}) => {
      const wanted = Array.isArray(projectIds) ? new Set(projectIds.map(String)) : null;
      const windows = BrowserWindow.getAllWindows().filter(
        (win) => !win.isDestroyed() && openProjects.has(win.webContents.id) && (!wanted || wanted.has(openProjects.get(win.webContents.id))),
      );
      const answers = await Promise.all(
        windows.map((window) => askWindow(window, 'mcp:flush', {projectId: openProjects.get(window.webContents.id)}, 'The window did not save the project in time.')),
      );
      const failed = answers.find((answer) => !answer?.ok);
      if (failed) throw new Error(failed.error ?? 'The window could not save the project.');
      return {flushed: windows.length};
    };
    const changeFromAssistant = async ({projectId, change}) => {
      const id = String(projectId ?? '');
      const core = mcpCore();
      const window = BrowserWindow.getAllWindows().find((win) => !win.isDestroyed() && openProjects.get(win.webContents.id) === id);
      if (window) {
        const answer = await askWindow(window, 'mcp:change', {projectId: id, change}, 'The window did not take the change in time.');
        if (!answer?.ok) throw new Error(answer?.error ?? 'The window refused the change.');
        // Told of as the file will have it, once the window saves it (when its user has been still for a while, or the
        // project is read through a tool, which has the window save it first). This only checks the file still reads.
        core.openProject(projects().read(id), id);
        return {item: answer.item ? core.itemView(answer.item) : null, via: 'window'};
      }
      const document = core.openProject(projects().read(id), id);
      const {items, item} = core.applyItemChange(document.items, change);
      projects().update(id, {items});
      return {item: item ? core.itemView(item) : null, via: 'file'};
    };
    // Another program's fields of a project open in a window (the relay's lamps, doors and kitchen choice): that window
    // takes them and saves them before it answers. A project open in none is an error (code 'not-open'): nothing here
    // writes its file, the caller does (mcp/apply.cjs).
    const applyFromProgram = (request) =>
      applyInWindow(
        request,
        (id) => BrowserWindow.getAllWindows().find((win) => !win.isDestroyed() && openProjects.get(win.webContents.id) === id),
        (window, message) => askWindow(window, 'mcp:apply', message, 'The window did not take the fields in time.'),
      );
    // How an assistant starts this copy of the app as its MCP server: its own executable, run as Node on the launcher.
    ctx.handle('mcp:setup', (event) => {
      assertTrusted(event);
      return {command: process.execPath, args: [ctx.mcpLauncher()], env: {ELECTRON_RUN_AS_NODE: '1'}, packaged: app.isPackaged, dataFolder: app.getPath('userData')};
    });

    // Where an assistant's MCP server reaches the app while it is open.
    startAssistantBridge = () => {
      assistantBridge = require('../mcp/bridge.cjs').listen(
        app.getPath('userData'),
        (op, request) => {
          if (op === 'hello') return {version: app.getVersion(), open: [...new Set(openProjects.values())]};
          if (op === 'project.change') return changeFromAssistant(request);
          if (op === 'project.flush') return flushForAssistant(request);
          if (op === 'project.apply') return applyFromProgram(request);
          throw new Error(`The app does not do ${op}.`);
        },
        (line) => console.log(line),
      );
    };
  },
  ready() {
    startAssistantBridge?.();
  },
  quit() {
    assistantBridge?.close();
    assistantBridge = null;
  },
};
