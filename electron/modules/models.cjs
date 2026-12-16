/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

'use strict';

// 3D models made from product photos' cut-outs (models.cjs), and the 3D model
// a product page publishes of its product (productModels.cjs). Loaded on first
// use; progress goes back to the page that asked.

const {invoke, listen} = require('../bridgeSpec.cjs');

module.exports = {
  id: 'models',
  bridge: {
    models: {
      /** Whether the model maker and its weights are here. */
      status: invoke('models:status'),
      /** Fetches the model maker's weights, once. */
      fetch: invoke('models:fetch'),
      /** A 3D model made from a product photo's cut-out, kept in the media folder. */
      make: invoke('models:make'),
      /** Stops the model under way. */
      cancel: invoke('models:cancel'),
      /** The 3D model a product page publishes, read through the item collector's browser. */
      fromProductPage: invoke('models:fromProductPage'),
      /** The model maker's progress. Returns the way to stop listening. */
      onProgress: listen('models:progress'),
    },
  },
  setup(ctx) {
    const {assertTrusted, mediaDir, scraperProfileDir} = ctx;
    const models = () => require('../models.cjs');
    ctx.handle('models:status', (event) => {
      assertTrusted(event);
      return models().status();
    });
    ctx.handle('models:fetch', (event) => {
      assertTrusted(event);
      return models().fetchWeights((progress) => event.sender.send('models:progress', progress));
    });
    ctx.handle('models:make', (event, request) => {
      assertTrusted(event);
      return models().make(
        {cutout: request?.cutout, width: request?.width, depth: request?.depth, form: request?.form, style: request?.style, mediaDir: mediaDir()},
        (progress) => event.sender.send('models:progress', progress),
      );
    });
    ctx.handle('models:cancel', (event) => {
      assertTrusted(event);
      models().cancel();
    });
    // A 3D model the product page publishes of its product, read through the
    // item collector's browser and kept in the media folder.
    ctx.handle('models:fromProductPage', (event, request) => {
      assertTrusted(event);
      return require('../productModels.cjs').fromProductPage({
        url: request?.url,
        photo: request?.photo,
        mediaDir: mediaDir(),
        userDataDir: scraperProfileDir(),
      });
    });
  },
};
