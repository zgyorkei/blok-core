/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

'use strict';

// The app's own version, as the installer and Windows' list of apps show it.

const {invoke} = require('../bridgeSpec.cjs');

module.exports = {
  id: 'app',
  bridge: {
    /** This build's version, as the installer and Windows' list of apps show it. */
    appVersion: invoke('app:version'),
  },
  setup(ctx) {
    ctx.handle('app:version', () => ctx.app.getVersion());
  },
};
