/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

'use strict';

// Projects (projects.cjs). Every channel reads or writes files, so only the
// app's own page may use them, and the store is loaded on first use.
//
// Hooks it fires, for an app that keeps a project elsewhere too (a feed, a
// published copy):
//   'project:removing' (id), awaited before the project is removed
//   'project:removed' (id), once it is

const {invoke, sendSync} = require('../bridgeSpec.cjs');

module.exports = {
  id: 'projects',
  bridge: {
    projects: {
      list: invoke('projects:list'),
      read: invoke('projects:read'),
      create: invoke('projects:create'),
      update: invoke('projects:update'),
      /** The save made while the window closes: synchronous, as the page is gone before a reply could arrive. */
      updateSync: sendSync('projects:updateSync'),
      duplicate: invoke('projects:duplicate'),
      /** Removes a project, with what it keeps elsewhere. */
      remove: invoke('projects:remove'),
      /** A project as a file, saved where the person says. */
      export: invoke('projects:export'),
      /** A project from a file the person picks. */
      import: invoke('projects:import'),
      /** One of a project's documents, opened in its own app. */
      openDocument: invoke('projects:openDocument'),
    },
  },
  setup(ctx) {
    const {assertTrusted, windowOf, mediaDir, hooks} = ctx;
    const projects = () => require('../projects.cjs');

    ctx.handle('projects:list', (event) => {
      assertTrusted(event);
      return projects().list();
    });
    ctx.handle('projects:read', (event, id) => {
      assertTrusted(event);
      return projects().read(id);
    });
    ctx.handle('projects:create', (event, input) => {
      assertTrusted(event);
      return projects().create(input);
    });
    // A save names what its page last had (guard: expect, writer), so one made over a change of another's (the app in a
    // browser, another window) is refused rather than written over it (projectStore.cjs update). The writer is the
    // page's own id within its window.
    const guardOf = (event, guard) => ({
      expect: typeof guard?.expect === 'string' ? guard.expect : undefined,
      writer: typeof guard?.writer === 'string' && guard.writer ? `${event.sender.id}:${guard.writer}` : undefined,
    });
    ctx.handle('projects:update', (event, id, patch, guard) => {
      assertTrusted(event);
      return projects().update(id, patch, guardOf(event, guard));
    });
    // The save made while the window closes. It has to be synchronous: the page
    // is gone before an asynchronous reply could arrive. The reply is always
    // set, or the renderer would wait on it forever.
    ctx.on('projects:updateSync', (event, id, patch, guard) => {
      let reply = {ok: false, error: 'Not saved.'};
      try {
        assertTrusted(event);
        projects().update(id, patch, guardOf(event, guard));
        reply = {ok: true};
      } catch (error) {
        reply = {ok: false, error: error instanceof Error ? error.message : String(error)};
      } finally {
        event.returnValue = reply;
      }
    });
    ctx.handle('projects:duplicate', (event, id) => {
      assertTrusted(event);
      return projects().duplicate(id);
    });
    ctx.handle('projects:remove', async (event, id) => {
      assertTrusted(event);
      // What the app keeps of it elsewhere (a feed link, say) stops answering with it.
      await hooks.emit('project:removing', String(id));
      const removed = await projects().remove(id);
      // And what it published of it is taken down.
      hooks.fire('project:removed', String(id));
      return removed;
    });
    ctx.handle('projects:export', (event, id) => {
      assertTrusted(event);
      return projects().exportProject(windowOf(event), id, {mediaDir: mediaDir()});
    });
    ctx.handle('projects:import', (event) => {
      assertTrusted(event);
      return projects().importProject(windowOf(event), {mediaDir: mediaDir()});
    });
    ctx.handle('projects:openDocument', (event, id, file) => {
      assertTrusted(event);
      return projects().openDocument(id, String(file));
    });
  },
};
