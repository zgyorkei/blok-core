/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

'use strict';

// Street View. Like the image key, the Google key comes from the environment
// or the app's locked keys' file (settings.cjs, ai/keys.cjs: AICP.AI-KEYS) and
// stays here; the page only learns whether one is set.
// The tiles come back to the page in memory and are never written to disk,
// as Google's terms require.

const {invoke} = require('../bridgeSpec.cjs');

module.exports = {
  id: 'streetview',
  bridge: {
    streetView: {
      /** Whether a Google key is set (a variable, or the open keys' file), and the tiles requested this session: never the key. */
      getConfig: invoke('streetview:getConfig'),
      /** Finds the nearest outdoor panorama to an address. Free. */
      lookup: invoke('streetview:lookup'),
      /** Downloads a panorama's tiles, into memory only. 32 billable requests at the default zoom. */
      panorama: invoke('streetview:panorama'),
    },
  },
  setup(ctx) {
    const {assertTrusted} = ctx;
    const streetView = () => require('../streetview.cjs');
    // A key saved in the locked file while it is locked asks the window for the passphrase first.
    const streetViewKey = async () => {
      const settings = require('../settings.cjs');
      const key = await ctx.appAi().keys().secret('street-view', 'street-view');
      if (!key) throw new Error(`Save a Google Maps key for Street View in Settings (and unlock the keys), or set ${settings.STREET_VIEW_KEY_VARIABLE} and restart the app.`);
      return key;
    };
    ctx.handle('streetview:getConfig', (event) => {
      assertTrusted(event);
      return {...require('../settings.cjs').getStreetViewConfig(), ...streetView().usage()};
    });
    ctx.handle('streetview:lookup', async (event, address) => {
      assertTrusted(event);
      return streetView().lookup(await streetViewKey(), address);
    });
    ctx.handle('streetview:panorama', async (event, panoId, zoom) => {
      assertTrusted(event);
      return streetView().panorama(await streetViewKey(), panoId, zoom);
    });
  },
};
