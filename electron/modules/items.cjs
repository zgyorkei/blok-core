/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

'use strict';

// Item collection: a product page read in a real browser (scraper/), the
// shop's other sizes and search, and a photo's cut-out kept in the media folder.

const path = require('node:path');
const {invoke, url} = require('../bridgeSpec.cjs');

module.exports = {
  id: 'items',
  bridge: {
    items: {
      /**
       * Reads a product page in a real browser and returns what it found.
       * Rejects with a readable message if no browser is available or the page
       * could not be loaded.
       */
      collect: invoke('items:collect'),
      /** Resolves a cached image filename to a URL the renderer can display. */
      mediaUrl: url('app://local/media/'),
      /** Keeps a product photo's cut-out (a PNG made in the page) beside it in the media folder. */
      saveMedia: invoke('items:saveMedia'),
      /** The other sizes a product page links to. */
      otherSizes: invoke('items:otherSizes'),
      /** What the shop's own search finds for a product. */
      searchShop: invoke('items:searchShop'),
      /** A search results page's products. */
      searchResults: invoke('items:searchResults'),
    },
  },
  setup(ctx) {
    const {mediaDir, scraperProfileDir, sizeTeachingKey, appAi, assertTrusted} = ctx;

    // Item collection. Loaded lazily so a missing playwright-core surfaces
    // as an error in the panel rather than preventing the app from starting.
    ctx.handle('items:collect', async (_event, address, options) => {
      const {fetchItem} = require('../scraper/index.cjs');
      const refresh = options?.skipImage === true;
      return fetchItem(String(address), {
        userDataDir: scraperProfileDir(),
        mediaDir: mediaDir(),
        headless: options?.headless === true,
        skipImage: refresh,
        // A link the user just pasted: a bot check he can pass himself (the XXXLutz group's) is put on screen for him.
        showBotCheck: options?.showBotCheck === true && !refresh,
        // A product added, not a price refreshed: a size its page's data lacks is read with the shop's
        // learnt recipe, learnt now where the shop has none: asked of Claude through Claude Code's own
        // sign-in first, then of the own keys' routes in the order Settings lists them (AICP.AI-KEYS).
        sizes: refresh
          ? null
          : {file: path.join(ctx.userData(), 'shop-recipes', 'measure.json'), apiKey: sizeTeachingKey(), claude: appAi().claude(), keyRoutes: appAi().keyRoutes, aiLog: appAi().log},
      });
    });

    // Other products of the same shop, for a bigger pot (src/data/potFinder.ts):
    // the sizes a product page links to, and what the shop's own search finds.
    // Lists only; each is then read with items:collect.
    ctx.handle('items:otherSizes', async (_event, address) => {
      const {otherSizes} = require('../scraper/related.cjs');
      return otherSizes(String(address), {userDataDir: scraperProfileDir()});
    });
    ctx.handle('items:searchShop', async (_event, address, query) => {
      const {searchShop} = require('../scraper/related.cjs');
      return searchShop(String(address), String(query ?? ''), {userDataDir: scraperProfileDir()});
    });
    ctx.handle('items:searchResults', async (_event, resultsUrl, product) => {
      const {searchResults} = require('../scraper/related.cjs');
      return searchResults(String(resultsUrl), String(product ?? ''), {userDataDir: scraperProfileDir()});
    });

    // A product photo's cut-out, made in the page from the photo, kept beside it
    // in the media folder. Only that kind of file, and only a PNG.
    ctx.handle('items:saveMedia', async (event, file, data) => {
      assertTrusted(event);
      const name = String(file ?? '');
      if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,100}-cutout\.png$/.test(name)) throw new Error('That is not a name for a cut-out.');
      const bytes = Buffer.from(data instanceof Uint8Array ? data : []);
      if (bytes.length === 0 || bytes.length > 10 * 1024 * 1024) throw new Error('That picture is empty or too large.');
      if (!bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
        throw new Error('That picture is not a PNG.');
      }
      const {mkdir, writeFile} = require('node:fs/promises');
      await mkdir(mediaDir(), {recursive: true});
      await writeFile(path.join(mediaDir(), name), bytes);
      return {file: name};
    });
  },
  quit() {
    // The item collector's browser, if one was opened.
    require('../scraper/index.cjs').close();
  },
};
