/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

'use strict';

// A new project from plan documents: the architect's PDFs, read by the floor
// plan tool (planDocuments.cjs). The page only ever holds the ids this hands
// out, never a path. The pictures of a plan being derived, before it is a
// project's, are served on app://local/plan-jobs/<job>/<picture>.

const {invoke, listen} = require('../bridgeSpec.cjs');

const planDocuments = () => require('../planDocuments.cjs');

module.exports = {
  id: 'planDocuments',
  bridge: {
    planDocuments: {
      /** Plan documents the person picks; the page gets their ids. */
      pick: invoke('planDocuments:pick'),
      /** A page the tool cannot read as it is, prepared by a person. */
      prepare: invoke('planDocuments:prepare'),
      findWalls: invoke('planDocuments:findWalls'),
      /** Who can read a traced scan's text: this computer, or an AI vision model. */
      readers: invoke('planDocuments:readers'),
      read: invoke('planDocuments:read'),
      trial: invoke('planDocuments:trial'),
      dropPrepared: invoke('planDocuments:dropPrepared'),
      /** A plan derived from the documents; its progress on onProgress. */
      derive: invoke('planDocuments:derive'),
      cancel: invoke('planDocuments:cancel'),
      /** The derived plan, made a project. */
      commit: invoke('planDocuments:commit'),
      /** The derivation's progress. Returns the way to stop listening. */
      onProgress: listen('planDocuments:progress'),
    },
  },
  protocol: [
    {
      prefix: 'plan-jobs/',
      serve(rest) {
        const [jobId, file] = rest.split('/');
        return planDocuments().jobPicture(jobId, file);
      },
    },
  ],
  reports: {
    project: (request) => planDocuments().projectReport(String(request.id)),
    'plan-reading': (request) => planDocuments().readingReport(request.jobId ? String(request.jobId) : null),
  },
  setup(ctx) {
    const {assertTrusted, windowOf, mediaDir} = ctx;
    ctx.handle('planDocuments:pick', (event) => {
      assertTrusted(event);
      return planDocuments().pickDocuments(windowOf(event));
    });
    // A page the tool cannot read as it is, prepared by a person: a drawing in
    // other pens, its lines said what they are; or a scan, traced.
    ctx.handle('planDocuments:prepare', (event, documentId, page, kind) => {
      assertTrusted(event);
      return planDocuments().prepare(String(documentId), Number(page), String(kind));
    });
    ctx.handle('planDocuments:findWalls', (event, prepId, metresPerPixel) => {
      assertTrusted(event);
      return planDocuments().findWalls(String(prepId), metresPerPixel);
    });
    // A traced scan's text, read for its room labels and scale: on this
    // computer, or by an AI vision model, Claude through Claude Code's own
    // sign-in, where that is here and the setting allows it.
    ctx.handle('planDocuments:readers', (event) => {
      assertTrusted(event);
      return planDocuments().readers();
    });
    ctx.handle('planDocuments:read', (event, prepId, reader) => {
      assertTrusted(event);
      return planDocuments().read(String(prepId), String(reader));
    });
    ctx.handle('planDocuments:trial', (event, prepId, choices) => {
      assertTrusted(event);
      return planDocuments().trial(String(prepId), choices);
    });
    ctx.handle('planDocuments:dropPrepared', (event, prepId) => {
      assertTrusted(event);
      planDocuments().dropPrepared(String(prepId));
    });
    ctx.handle('planDocuments:derive', (event, request) => {
      assertTrusted(event);
      return planDocuments().derive(event.sender, request);
    });
    ctx.handle('planDocuments:cancel', (event, jobId) => {
      assertTrusted(event);
      planDocuments().cancel(String(jobId));
    });
    ctx.handle('planDocuments:commit', (event, jobId, input) => {
      assertTrusted(event);
      return planDocuments().commit(String(jobId), {name: input?.name, plan: input?.plan, ceilings: input?.ceilings, itemMode: input?.itemMode, mediaDir: mediaDir()});
    });
  },
  ready() {
    // What a closed session's derivations left behind.
    planDocuments().sweep();
  },
  quit() {
    // A derivation still running stops with the app.
    planDocuments().stopAll();
  },
};
