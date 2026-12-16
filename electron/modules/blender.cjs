/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

'use strict';

// Blender, for the still pictures (blender/index.cjs): whether there is one,
// one chosen, fetched once, and a view rendered in it, its progress sent as
// it goes. A picture already rendered for the same scene comes straight back.
// Its pictures are served on app://local/blender-jobs/<key>/<picture>.
//
// Hooks it fires: 'project:renderKept' (projectId), when a still is newly kept
// with a project, for an app that publishes the project to go up again.

const path = require('node:path');
const {invoke, listen} = require('../bridgeSpec.cjs');

/** What a render is asked for, the same for the render and for looking up one already made. */
const blenderRequest = (request) => ({
  ...request,
  passes: Array.isArray(request?.passes) && request.passes.length ? request.passes : ['full'],
  samples: Math.max(8, Math.min(512, Number(request?.samples) || 96)),
});

module.exports = {
  id: 'blender',
  blenderRequest,
  bridge: {
    blender: {
      /** Whether there is a Blender to use, and which. */
      status: invoke('blender:status'),
      /** Fetches Blender into the app's own folder, once. */
      install: invoke('blender:install'),
      /** A Blender the person already has, picked. */
      choose: invoke('blender:choose'),
      /** A view rendered (or the one rendered already), its passes as pictures. */
      render: invoke('blender:render'),
      /** The same view's still if it was rendered already ({key}), else the same flat's from other places ({near}); nothing is rendered. */
      kept: invoke('blender:kept'),
      /** A kept still taken for a view near it: kept among the newest. */
      seen: invoke('blender:seen'),
      /** Stops the download or the picture under way. */
      stop: invoke('blender:stop'),
      /** A still's scene as a .blend, saved where the person says: made by Blender from its job the first time. */
      saveBlend: invoke('blender:saveBlend'),
      /** What Blender is doing, as it does it. Returns the way to stop listening. */
      onEvent: listen('blender:event'),
    },
  },
  protocol: [
    {
      prefix: 'blender-jobs/',
      serve(rest) {
        const [key, file] = rest.split('/');
        return require('../blender/jobs.cjs').picture(key, file);
      },
    },
  ],
  setup(ctx) {
    const {app, assertTrusted, windowOf, mediaDir, hooks, identity} = ctx;

    // A still kept with its project; one newly kept is told to whoever keeps the project elsewhere too.
    const keepRender = (project, key) => {
      if (require('../projectRenders.cjs').keep(project, key)) hooks.fire('project:renderKept', String(project));
    };

    ctx.handle('blender:status', () => require('../blender/index.cjs').status());
    ctx.handle('blender:install', (event) =>
      require('../blender/index.cjs').install((progress) => event.sender.send('blender:event', {kind: 'install', ...progress})),
    );
    ctx.handle('blender:choose', async (event) => {
      const {dialog} = require('electron');
      const picked = await dialog.showOpenDialog(windowOf(event), {
        title: 'Choose Blender',
        properties: ['openFile'],
        filters: process.platform === 'win32' ? [{name: 'Blender', extensions: ['exe']}] : [],
      });
      if (picked.canceled || !picked.filePaths[0]) return require('../blender/index.cjs').status();
      return require('../blender/index.cjs').choose(picked.filePaths[0]);
    });
    // A view's own still if it is kept, else the stills of the same flat from other places, for the page to take one near enough.
    ctx.handle('blender:kept', (_event, request) => {
      const asked = blenderRequest(request);
      const files = asked.passes.map((pass) => `${pass}.png`);
      const found = require('../blender/jobs.cjs').kept(asked);
      // Shown for the open project: kept with it, if it is not yet.
      if (found.key) keepRender(request?.project, found.key);
      return {key: found.key, files, near: found.near.map((job) => ({...job, files}))};
    });
    ctx.handle('blender:seen', (_event, key, project) => {
      require('../blender/jobs.cjs').seen(key);
      keepRender(project, key);
    });
    ctx.handle('blender:render', async (event, request) => {
      const blender = require('../blender/index.cjs');
      const {prepare} = require('../blender/jobs.cjs');
      const {passes, samples} = blenderRequest(request);
      const job = prepare({...request, passes, samples}, {mediaDir: mediaDir(), distDir: ctx.distDir});
      if (!job.cached) {
        await blender.render(job.dir, {samples, passes, kind: request?.kind || 'render'}, (progress) =>
          event.sender.send('blender:event', {kind: 'render', key: job.key, ...progress}),
        );
      }
      // Kept with the project it was rendered for, as well as among the newest renders.
      keepRender(request?.project, job.key);
      return {key: job.key, cached: job.cached, files: passes.map((pass) => `${pass}.png`)};
    });
    ctx.handle('blender:stop', () => require('../blender/index.cjs').stop());
    // A still's scene as a .blend, to open in Blender: made from the job the first time it is asked for, then saved where
    // the person says.
    ctx.handle('blender:saveBlend', async (event, key, name) => {
      assertTrusted(event);
      const {dialog} = require('electron');
      const fs = require('node:fs');
      const found = require('../blender/jobs.cjs').blendOf(String(key));
      if (!found) throw new Error('That picture is no longer kept: render it again to save its scene.');
      if (!found.blend) {
        await require('../blender/index.cjs').render(found.dir, {samples: found.samples ?? 96, passes: ['blend'], kind: 'blend', script: found.script}, (progress) =>
          event.sender.send('blender:event', {kind: 'blend', key, ...progress}),
        );
      }
      const blend = path.join(found.dir, 'scene.blend');
      if (!fs.existsSync(blend)) throw new Error('Blender made no .blend of it.');
      const fallback = `${identity.name} scene`;
      // The control characters are the point: a file name may not hold them.
      // eslint-disable-next-line no-control-regex
      const stem = String(name ?? fallback).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim().slice(0, 120) || fallback;
      const chosen = await dialog.showSaveDialog(windowOf(event), {
        title: 'Save the scene for Blender',
        defaultPath: path.join(app.getPath('documents'), `${stem}.blend`),
        filters: [{name: 'Blender scene', extensions: ['blend']}],
      });
      if (chosen.canceled || !chosen.filePath) return {saved: false};
      fs.copyFileSync(blend, chosen.filePath);
      return {saved: true, bytes: fs.statSync(chosen.filePath).size};
    });
  },
};
