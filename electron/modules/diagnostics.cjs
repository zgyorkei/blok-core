/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

'use strict';

// Reports and the log, to find out why a drawing was read as it was. A report
// is made here, shown to the person, and saved only where they choose; nothing
// is sent. The reports are the modules' own (a module's reports, by kind).

const {invoke} = require('../bridgeSpec.cjs');

module.exports = {
  id: 'diagnostics',
  bridge: {
    /** Reports on a reading, a project or a site, made to be looked over and saved; and the app's log folder. */
    diagnostics: {
      /** {kind, id} or {kind, jobId}: a job's, or the last that failed without one. */
      report: invoke('diagnostics:report'),
      save: invoke('diagnostics:save'),
      showLogs: invoke('diagnostics:showLogs'),
    },
  },
  setup(ctx) {
    const {assertTrusted, windowOf, reports} = ctx;
    const diagnostics = () => require('../diagnostics.cjs');
    ctx.handle('diagnostics:report', (event, request) => {
      assertTrusted(event);
      const make = Object.hasOwn(reports, request?.kind) ? reports[request.kind] : null;
      if (!make) throw new Error('There is no such report.');
      const {subject, body, jobs, local} = make(request);
      const {report, prompt} = diagnostics().report(subject, body, jobs, local);
      return {name: subject.name ?? subject.kind, text: JSON.stringify(report, null, 1), prompt};
    });
    ctx.handle('diagnostics:save', (event, text, name) => {
      assertTrusted(event);
      return diagnostics().save(windowOf(event), text, name);
    });
    ctx.handle('diagnostics:showLogs', (event) => {
      assertTrusted(event);
      return diagnostics().showLogs();
    });
  },
};
