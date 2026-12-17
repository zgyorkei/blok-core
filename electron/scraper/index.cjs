/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Entry point for the item collector.
 *
 * Loads a product page in a real browser, extracts what it can, and caches the
 * product image next to the app's data so the later "render this room" feature
 * has actual bytes to work with rather than a URL that may rot or refuse to be
 * hotlinked.
 */

'use strict';

const crypto = require('node:crypto');
const {mkdir, writeFile} = require('node:fs/promises');
const path = require('node:path');

const {withPage, close, getChannel, letUserPass, PASS_TIMEOUT_MS} = require('./browser.cjs');
const {extractProduct} = require('./extract.cjs');
const {sizesFromShop, wantsSizes} = require('./shopSizes.cjs');
const {shopFor, applyShopReading, isBotCheck, botCheckMessage, botCheckNotPassedMessage, isSiteDown, siteDownMessage} = require('./shops.cjs');

/** What a page shows: its title and the start of its text. */
const readShown = (page) => page.evaluate(() => ({title: document.title || '', text: (document.body?.innerText || '').slice(0, 4000)}));

/** Whether a page put on screen for its bot check still shows it: the check itself, or nothing drawn yet. */
const stillChecking = (shown) => !String(shown?.text ?? '').trim() || isBotCheck(shown);

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

const EXTENSION_BY_TYPE = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/avif': '.avif',
  'image/gif': '.gif',
};

/**
 * Downloads the product shot through the page's own context, so cookies and
 * referer match the page that referenced it. CDNs frequently reject an
 * anonymous request for the same URL.
 */
async function downloadImage(page, imageUrl) {
  try {
    const response = await page.request.get(imageUrl, {timeout: 20_000});
    if (!response.ok()) return null;

    const contentType = (response.headers()['content-type'] || '').split(';')[0].trim();
    if (!contentType.startsWith('image/')) return null;

    const body = await response.body();
    if (body.length === 0 || body.length > MAX_IMAGE_BYTES) return null;

    return {body, contentType};
  } catch {
    return null;
  }
}

/**
 * @param {string} url product page to read
 * @param {{userDataDir: string, mediaDir: string, headless?: boolean, skipImage?: boolean, showBotCheck?: boolean,
 *   sizes?: {file: string, apiKey: string | null, claude?: object | null, aiLog?: Function} | null}} options
 *   `sizes`, where a product's size the page's own data does not give is to be read with the shop's
 *   learnt recipe (shopSizes.cjs), learnt now if it has none and an AI can be asked: Claude Code's
 *   sign-in (`claude`) first, then Gemini with `apiKey`. `showBotCheck`, where the user asked for this
 *   page just now (pasted its link): a bot check of a shop whose check the user passes himself is put
 *   on screen for him to pass, rather than said and given up on
 * @returns {Promise<object>} the collected record
 */
async function fetchItem(url, options) {
  const {userDataDir, mediaDir, headless = false, skipImage = false, showBotCheck = false, sizes = null} = options;

  const collected = await withPage(
    url,
    async (page) => {
      // A bot check (Cloudflare's "Just a moment...") is no product page: said plainly, never read as one. Where the
      // user pasted the link (`showBotCheck`) and the shop's check is one he passes himself (shops.cjs, the XXXLutz
      // group's), its window is put on screen for him to pass it, and the page read once he has.
      let shown = await readShown(page).catch(() => null);
      if (shown && isBotCheck(shown)) {
        const shop = shopFor(page.url() || url);
        const offer = showBotCheck && !headless && shop?.botCheck === 'user';
        const outcome = offer ? await letUserPass(page, async (open) => stillChecking(await readShown(open))) : null;
        if (!outcome?.passed) {
          throw new Error(outcome?.shown ? botCheckNotPassedMessage(page.isClosed() ? url : page.url() || url, PASS_TIMEOUT_MS / 60_000) : botCheckMessage(page.url() || url));
        }
        shown = await readShown(page).catch(() => null);
      }
      // Nor is the shop's own "the site is being updated" notice (RS Bútor's, while it updates).
      if (shown && isSiteDown(shown)) throw new Error(siteDownMessage(page.url() || url));

      const product = await extractProduct(page, url);

      // A shop with a reader of its own (shops.cjs): what its page says beyond the general ladder, its size and price.
      const shop = shopFor(page.url() || url);
      if (shop) applyShopReading(product, shop.read(await page.content()));

      // No size the page's own data gives: the shop's recipe, where it has one or can be taught one.
      if (sizes && wantsSizes(product)) {
        const learnt = await sizesFromShop(page, {...sizes, name: product.name}).catch(() => null);
        if (learnt) {
          product.dimensions = learnt.dimensions;
          product.dimensionEvidence = learnt.evidence;
          product.dimensionConfidence = 'medium';
          product.sources = {...product.sources, dimensions: learnt.learnt ? 'shop-recipe (learnt now)' : 'shop-recipe'};
        }
      }

      // A price refresh already has the picture; skipping the download keeps
      // a sweep over a dozen items appreciably faster.
      let image = null;
      if (product.imageUrl && !skipImage) {
        image = await downloadImage(page, product.imageUrl);
      }

      return {product, image, finalUrl: page.url()};
    },
    {userDataDir, headless},
  );

  const {product, image, finalUrl} = collected;

  // Cache the image under a hash of its source URL so re-adding the same
  // product reuses the file instead of piling up duplicates.
  let imageFile = null;
  if (image) {
    const hash = crypto.createHash('sha1').update(product.imageUrl).digest('hex').slice(0, 16);
    imageFile = `${hash}${EXTENSION_BY_TYPE[image.contentType] || '.img'}`;
    await mkdir(mediaDir, {recursive: true});
    await writeFile(path.join(mediaDir, imageFile), image.body);
  }

  return {
    url,
    finalUrl,
    name: product.name,
    price: product.price,
    dimensions: product.dimensions,
    dimensionEvidence: product.dimensionEvidence,
    dimensionConfidence: product.dimensionConfidence,
    // The remote URL is kept alongside the local copy: the cache is a
    // convenience, the link is the record of where this came from.
    imageUrl: product.imageUrl,
    imageFile,
    description: product.description,
    identity: product.identity,
    // What the page says about the light it gives (lumen, kelvin, watt, ...), each value with where it was read from.
    lighting: product.lighting,
    sources: product.sources,
    collectedAt: new Date().toISOString(),
    browserChannel: getChannel(),
  };
}

module.exports = {fetchItem, close};
