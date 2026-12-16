/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

'use strict';

// Street View. Like the image key, the Google key comes from the environment
// (settings.cjs) and stays here; the page only learns whether one is set.
// The tiles come back to the page in memory and are never written to disk,
// as Google's terms require.

const {invoke} = require('../bridgeSpec.cjs');

module.exports = {
  id: 'streetview',
  bridge: {
    streetView: {
      /** Whether a Google key is set (it comes from the environment), and the tiles requested this session: never the key. */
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
    const streetViewKey = () => {
      const settings = require('../settings.cjs');
      const key = settings.getStreetViewKey();
      if (!key) throw new Error(`Set ${settings.STREET_VIEW_KEY_VARIABLE} to a Google Maps key for Street View, then restart the app.`);
      return key;
    };
    ctx.handle('streetview:getConfig', (event) => {
      assertTrusted(event);
      return {...require('../settings.cjs').getStreetViewConfig(), ...streetView().usage()};
    });
    ctx.handle('streetview:lookup', (event, address) => {
      assertTrusted(event);
      return streetView().lookup(streetViewKey(), address);
    });
    ctx.handle('streetview:panorama', (event, panoId, zoom) => {
      assertTrusted(event);
      return streetView().panorama(streetViewKey(), panoId, zoom);
    });
  },
};
