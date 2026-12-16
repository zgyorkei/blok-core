/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

'use strict';

// Preferred vendors, app-wide, and one model looked for at them
// (electron/vendors/): websites searched through the collector's browser,
// catalogues imported once and searched here. Progress goes back to the page
// that asked; one search at a time.

const path = require('node:path');
const {invoke, listen} = require('../bridgeSpec.cjs');

module.exports = {
  id: 'vendors',
  bridge: {
    vendors: {
      /** The vendors kept, for a mode ('domestic' or 'industrial') or all. */
      list: invoke('vendors:list'),
      save: invoke('vendors:save'),
      remove: invoke('vendors:remove'),
      /** A catalogue file the person picks, read and kept with the vendor. */
      importCatalogue: invoke('vendors:importCatalogue'),
      /** A vendor's catalogue's first rows. */
      catalogueSample: invoke('vendors:catalogueSample'),
    },
    products: {
      /** One model looked for at the ticked vendors. */
      find: invoke('products:find'),
      /** Stops the search under way. */
      stop: invoke('products:stop'),
      /** The search's progress. Returns the way to stop listening. */
      onProgress: listen('products:progress'),
    },
  },
  setup(ctx) {
    const {assertTrusted, windowOf, mediaDir, scraperProfileDir} = ctx;
    let vendorStore = null;
    const vendors = () => {
      if (!vendorStore) vendorStore = require('../vendors/store.cjs').createVendorStore(path.join(ctx.userData(), 'vendors'));
      return vendorStore;
    };
    let productSearch = null;

    ctx.handle('vendors:list', (event, mode) => {
      assertTrusted(event);
      return vendors().list(mode === 'domestic' || mode === 'industrial' ? mode : undefined);
    });
    ctx.handle('vendors:save', (event, input) => {
      assertTrusted(event);
      return vendors().save(input && typeof input === 'object' ? input : {});
    });
    ctx.handle('vendors:remove', (event, id) => {
      assertTrusted(event);
      vendors().remove(String(id));
    });
    // A catalogue file picked here, never a path from the page; read into rows and kept with the vendor.
    ctx.handle('vendors:importCatalogue', async (event, id) => {
      assertTrusted(event);
      const vendor = vendors().get(String(id));
      if (!vendor) throw new Error('No such vendor.');
      const {dialog} = require('electron');
      const picked = await dialog.showOpenDialog(windowOf(event), {
        title: `${vendor.name}'s catalogue`,
        properties: ['openFile'],
        filters: [{name: 'Catalogues', extensions: ['csv', 'txt', 'tsv', 'xlsx', 'xml', 'pdf']}],
      });
      if (picked.canceled || !picked.filePaths[0]) return null;
      const catalogue = await require('../vendors/catalogue.cjs').importCatalogue(picked.filePaths[0]);
      vendors().setCatalogue(vendor.id, catalogue);
      return {vendor: vendors().get(vendor.id), rows: catalogue.rows.length, warnings: catalogue.warnings, sample: catalogue.rows.slice(0, 12)};
    });
    ctx.handle('vendors:catalogueSample', (event, id) => {
      assertTrusted(event);
      return vendors().catalogueRows(String(id)).slice(0, 50);
    });
    ctx.handle('products:find', async (event, request) => {
      assertTrusted(event);
      if (productSearch) throw new Error('A search is already running.');
      const ids = Array.isArray(request?.vendorIds) ? request.vendorIds.map(String) : null;
      const mode = request?.mode === 'domestic' ? 'domestic' : 'industrial';
      const chosen = vendors().list(mode).filter((vendor) => !ids || ids.includes(vendor.id));
      if (!chosen.length) throw new Error('No vendor is ticked for this project.');
      const {searchResults, learnSearch} = require('../scraper/related.cjs');
      const {fetchItem} = require('../scraper/index.cjs');
      const profile = {userDataDir: scraperProfileDir()};
      productSearch = {stopped: false};
      const search = productSearch;
      try {
        return await require('../vendors/search.cjs').findProduct(
          String(request?.query ?? ''),
          chosen,
          {
            searchResults: (address, product) => searchResults(address, product, profile),
            learnSearch: (address, words) => learnSearch(address, words, profile),
            fetchItem: (address) => fetchItem(address, {...profile, mediaDir: mediaDir(), skipImage: true}),
            learnt: (vendorId, patch) => vendors().learnt(vendorId, patch),
            catalogueRows: (vendorId) => vendors().catalogueRows(vendorId),
            stopped: () => search.stopped,
            onProgress: (progress) => {
              if (!event.sender.isDestroyed()) event.sender.send('products:progress', progress);
            },
          },
          request?.basis === 'gross' ? 'gross' : 'net',
        );
      } finally {
        productSearch = null;
      }
    });
    ctx.handle('products:stop', (event) => {
      assertTrusted(event);
      if (productSearch) productSearch.stopped = true;
    });
  },
};
