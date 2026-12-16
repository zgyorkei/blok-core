/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * What the collector knows of particular shops beyond the general ladder
 * (extract.cjs), read off the page's own HTML (BLOK.STORES.HU-FURNITURE.MAKE,
 * docs/research/stores-hu-furniture.md).
 *
 * DIEGO (diego.hu, Magento 2): name, price and photo come from its JSON-LD
 * Product, which the ladder reads. Its size is one row of its "Tulajdonságok"
 * table, "Méret / Kiszerelés", written per box ("54 x 46 x 80 cm/doboz"):
 * read as the piece's size, but said to be maybe the packed size, so it is
 * checked. DIEGO's robots.txt forbids its search pages to every robot, so it
 * is never searched (store.cjs gives it as link only).
 *
 * A page that is a bot check (Cloudflare's "Just a moment...") is said
 * plainly, never read as a product and never worked round.
 *
 * Pure: HTML text in, a reading out, so saved pages test it.
 */

'use strict';

const {parseDimensions} = require('./dimensions.cjs');

const ENTITIES = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' '};

/** HTML entities as text. */
function decode(text) {
  return String(text)
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&([a-z]+);/gi, (whole, name) => ENTITIES[name.toLowerCase()] ?? whole);
}

/** An element's text: its tags dropped, its entities read, its spaces made one. */
const textOf = (html) => decode(String(html).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

/** A Magento product page's attribute table (#product-attribute-specs-table): each row's label and value. */
function attributeRows(html) {
  const table = /<table[^>]*\bid="product-attribute-specs-table"[^>]*>([\s\S]*?)<\/table>/i.exec(String(html));
  if (!table) return [];
  return [...table[1].matchAll(/<tr[^>]*>\s*<th[^>]*>([\s\S]*?)<\/th>\s*<td[^>]*>([\s\S]*?)<\/td>\s*<\/tr>/gi)].map((row) => ({label: textOf(row[1]), value: textOf(row[2])}));
}

/** What DIEGO says of a size it gives per box. */
const PER_BOX = 'DIEGO gives it per box, so it may be the packed size: check it against the piece';

const DIEGO = {
  id: 'diego',
  name: 'DIEGO',
  host: 'diego.hu',
  /**
   * The size of its "Méret / Kiszerelés" row: width, depth and height in metres, each with the row it came from;
   * null when the page has no such row or it gives fewer than two measures.
   */
  read(html) {
    const row = attributeRows(html).find((entry) => /^m[ée]ret\b/i.test(entry.label));
    if (!row) return null;
    const perBox = /doboz/i.test(row.value);
    const parsed = parseDimensions(row.value.replace(/\s*\/\s*doboz\b/i, ''));
    const dimensions = {};
    const evidence = {};
    for (const axis of ['width', 'depth', 'height']) {
      if (parsed[axis] === undefined) continue;
      dimensions[axis] = parsed[axis];
      evidence[axis] = `${row.label}: ${row.value}${perBox ? `; ${PER_BOX}` : ''}`;
    }
    if (Object.keys(dimensions).length < 2) return null;
    return {dimensions, evidence, confidence: 'medium', source: `shop: DIEGO ${row.label}${perBox ? ', per box' : ''}`, perBox};
  },
};

/** The shops with a reader of their own. */
const SHOPS = [DIEGO];

/** The shop reader for a page's address, "www." aside; null for any other shop. */
function shopFor(url) {
  let host;
  try {
    host = new URL(url).host.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
  return SHOPS.find((shop) => host === shop.host || host.endsWith(`.${shop.host}`)) ?? null;
}

/**
 * A shop's own reading put on what the ladder collected: its size over one the ladder only parsed or guessed (a
 * size the page's structured data or the whole piece's stated size gave, "high", stands). Changes `product`.
 */
function applyShopReading(product, reading) {
  if (!reading?.dimensions || product.dimensionConfidence === 'high') return product;
  product.dimensions = reading.dimensions;
  product.dimensionEvidence = reading.evidence;
  product.dimensionConfidence = reading.confidence;
  product.sources = {...product.sources, dimensions: reading.source};
  return product;
}

/** Bot checks seen in a page's title or opening text: Cloudflare's, in English and Hungarian, and the like. */
const BOT_TITLES = [/^just a moment/i, /^egy pillanat/i, /^attention required/i, /^access denied/i, /^verifying you are human/i];
const BOT_TEXTS = [/checking your browser before accessing/i, /verify you are human/i, /enable javascript and cookies to continue/i, /performing security verification/i, /cf-chl/i];

/** Whether a page is a bot check rather than the page asked for. */
function isBotCheck({title, text}) {
  const heading = String(title ?? '').trim();
  return BOT_TITLES.some((pattern) => pattern.test(heading)) || BOT_TEXTS.some((pattern) => pattern.test(String(text ?? '').slice(0, 4000)));
}

/** What is said when a shop showed a bot check instead of its page. */
function botCheckMessage(url) {
  let host = 'The shop';
  try {
    host = new URL(url).host.replace(/^www\./, '');
  } catch {
    /* said without its name */
  }
  return `${host} showed a bot check instead of the product page, so it could not be read automatically. Open the link in your browser and type its name, price and size into the item by hand.`;
}

module.exports = {DIEGO, SHOPS, shopFor, applyShopReading, attributeRows, isBotCheck, botCheckMessage, decode};
