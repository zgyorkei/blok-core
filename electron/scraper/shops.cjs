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
 * RS Bútor (rs.hu, rsbutor.hu sends there; Next.js) publishes no JSON-LD,
 * microdata or price tag: the ladder gets its name and photo from og:title
 * and og:image, and nothing else it trusts. Its rendered page gives the rest:
 * the sale price in large type ("139 990 Ft", the struck-through price beside
 * it is not read), and the size in its "Méretek" block with each measure named
 * ("Szélesség: 160 cm", "Magasság: 86 cm", "Mélység" or a bed's "Hosszúság"),
 * else in its "Méret:" line (one size, or a choice of sizes where the page's
 * own is the option without a value), which it writes wide × high × deep
 * ("160 x 86 x 213 cm": its Méretek rows bear that out), not the width × depth × height the general
 * parser reads. Both are the shop's own stated size, so they stand over what
 * the ladder parsed. Its search and lists are drawn by script with no address
 * of their own, so it is not searched (store.cjs gives it as link only).
 *
 * A page that is a bot check (Cloudflare's "Just a moment...") is said
 * plainly, never read as a product and never worked round. So is a shop's
 * own "the site is being updated" page in place of the product.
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

/** A length as RS Bútor writes it ("160 cm", "72,5 cm", "1200 mm") in metres; null when it is none or out of a room's range. */
function metres(value, unit) {
  const number = Number.parseFloat(String(value).replace(',', '.'));
  if (!Number.isFinite(number) || number <= 0) return null;
  const inMetres = {mm: number / 1000, cm: number / 100, m: number}[String(unit).toLowerCase()];
  return inMetres >= 0.01 && inMetres <= 30 ? Math.round(inMetres * 10000) / 10000 : null;
}

/** The labels of RS Bútor's "Méretek" rows, each to the axis it gives. A "Hosszúság" (length) is placed by the others. */
const RS_LABELS = [
  [/^sz[ée]less[ée]g$/i, 'width'],
  [/^m[ée]lys[ée]g$/i, 'depth'],
  [/^magass[áa]g$/i, 'height'],
  [/^hossz[úu]s[áa]g$/i, 'length'],
  [/^[áa]tm[ée]r[őo]$/i, 'diameter'],
];

/**
 * RS Bútor's sale price: the large figure ("text-xxl"), never the struck-through one beside it. Its thousands may be
 * spaced with a plain or a no-break space, the latter written "&nbsp;" or "&#160;" where the browser gives the page back.
 */
const RS_PRICE = /<div[^>]*\bclass="[^"]*\btext-xxl\b[^"]*"[^>]*>\s*(\d{1,3}(?:(?:\s|&nbsp;|&#160;|\.)\d{3})*)(?:\s|&nbsp;|&#160;)*Ft\s*<\/div>/i;

/**
 * The size RS Bútor's "Méret:" line shows, as text: its one size ("320 x 239 x 200 cm"), or, where it offers a choice of
 * sizes, the option that is this page's own (no value; the others name the page of another size). Null when there is none.
 */
function rsSizeLine(html) {
  const one = /<span[^>]*>\s*M[ée]ret:\s*<\/span>\s*<span[^>]*>([^<]*)<\/span>/i.exec(html);
  if (one) return decode(one[1]);
  const choice = /M[ée]ret:\s*<\/div>\s*<\/div>\s*<div[^>]*>\s*<select[^>]*>([\s\S]*?)<\/select>/i.exec(html);
  if (!choice) return null;
  const options = [...choice[1].matchAll(/<option([^>]*)>([^<]*)<\/option>/gi)];
  const own = options.find((option) => /\bvalue=""/.test(option[1])) ?? options[0];
  return own ? decode(own[2]) : null;
}

/** The rows of a block RS Bútor heads with a label of its own ("Méretek"), as text: ["Szélesség: 160 cm", ...]. */
function rsBlockRows(html, heading) {
  const block = new RegExp(`<div[^>]*\\bheavy\\b[^>]*>\\s*<div>\\s*${heading}\\s*</div>\\s*</div>\\s*<div>([\\s\\S]*?)</div>\\s*</div>`, 'i').exec(String(html));
  if (!block) return [];
  return [...block[1].matchAll(/<div[^>]*>([^<]*)/g)].map((row) => decode(row[1]).replace(/\s+/g, ' ').trim()).filter(Boolean);
}

/** The size of RS Bútor's "Méretek" rows: each measure by its label; a length is the depth beside a width, else the width. */
function rsNamedSize(rows) {
  const found = {};
  const evidence = {};
  for (const row of rows) {
    const match = /^([^:]+):\s*(\d+(?:[.,]\d+)?)\s*(mm|cm|m)\b/i.exec(row);
    if (!match) continue;
    const axis = RS_LABELS.find(([label]) => label.test(match[1].trim()))?.[1];
    const value = metres(match[2], match[3]);
    if (!axis || value === null || found[axis] !== undefined) continue;
    found[axis] = value;
    evidence[axis] = `Méretek: ${row}`;
  }
  const dimensions = {};
  const said = {};
  const put = (axis, from) => {
    if (dimensions[axis] !== undefined || found[from] === undefined) return;
    dimensions[axis] = found[from];
    said[axis] = evidence[from];
  };
  put('width', 'width');
  put('depth', 'depth');
  put('height', 'height');
  // A bed's "Hosszúság" beside its "Szélesség" lies front to back; a sofa's on its own runs along the wall.
  put(dimensions.width === undefined ? 'width' : 'depth', 'length');
  put('width', 'diameter');
  put('depth', 'diameter');
  return {dimensions, evidence: said};
}

const RS = {
  id: 'rs',
  name: 'RS Bútor',
  host: 'rs.hu',
  /**
   * Its sale price, and its size: the "Méretek" rows, else the "Méret:" line read wide × high × deep. Metres, each
   * measure with the text it came from; null when the page gives neither (a page still drawing, or not a product).
   */
  read(html) {
    const text = String(html);
    const priceMatch = RS_PRICE.exec(text);
    // Its entities read first, so the "160" of a "&#160;" is never taken for digits of the price.
    const amount = priceMatch ? Number(decode(priceMatch[1]).replace(/[^\d]/g, '')) : Number.NaN;
    const price = Number.isFinite(amount) && amount > 0 ? {amount, currency: 'HUF'} : null;

    let {dimensions, evidence} = rsNamedSize(rsBlockRows(text, 'M[ée]retek'));
    let source = 'shop: RS Bútor Méretek';
    if (Object.keys(dimensions).length < 2) {
      // "Méret: 160 x 86 x 213 cm", which RS writes wide × high × deep.
      const line = rsSizeLine(text);
      const triple = line && /(\d+(?:[.,]\d+)?)\s*[x×]\s*(\d+(?:[.,]\d+)?)\s*[x×]\s*(\d+(?:[.,]\d+)?)\s*(mm|cm|m)\b/i.exec(line);
      const sizes = triple ? [triple[1], triple[2], triple[3]].map((value) => metres(value, triple[4])) : [];
      if (sizes.length === 3 && sizes.every((value) => value !== null)) {
        const said = `Méret: ${triple[0].replace(/\s+/g, ' ')}, which RS Bútor writes wide × high × deep`;
        dimensions = {width: sizes[0], height: sizes[1], depth: sizes[2]};
        evidence = {width: said, height: said, depth: said};
        source = 'shop: RS Bútor Méret line';
      } else {
        dimensions = {};
        evidence = {};
      }
    }
    const sized = Object.keys(dimensions).length >= 2;
    if (!sized && !price) return null;
    return {
      ...(sized ? {dimensions, evidence, confidence: 'high', source} : {}),
      ...(price ? {price, priceSource: 'shop: RS Bútor sale price'} : {}),
    };
  },
};

/** The shops with a reader of their own. */
const SHOPS = [DIEGO, RS];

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
 * A shop's own reading put on what the ladder collected. Its size goes over one the ladder only parsed or guessed (a
 * size the page's structured data or the whole piece's stated size gave, "high", stands), and a size the shop states
 * with each measure named ("high" reading, RS Bútor's) goes over anything the ladder read. Its price goes where the
 * ladder found none or only guessed one off the page's layout. Changes `product`.
 */
function applyShopReading(product, reading) {
  if (!reading) return product;
  if (reading.price && (!product.price || product.sources?.price === 'page-layout')) {
    product.price = reading.price;
    product.sources = {...product.sources, price: reading.priceSource};
  }
  if (reading.dimensions && (product.dimensionConfidence !== 'high' || reading.confidence === 'high')) {
    product.dimensions = reading.dimensions;
    product.dimensionEvidence = reading.evidence;
    product.dimensionConfidence = reading.confidence;
    product.sources = {...product.sources, dimensions: reading.source};
  }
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

/** A shop's own "the site is being updated" page, in Hungarian and English: short, and nothing else on it. */
const DOWN_TEXTS = [/rendszerfriss[ií]t[ée]si munk[áa]k folynak/i, /oldal(?:unk)? karbantart[áa]s alatt/i, /karbantart[áa]s miatt (?:ideiglenesen )?nem el[ée]rhet[őo]/i, /(?:site|website) is (?:currently )?(?:down for|under) maintenance/i];

/** Whether a page is the shop's notice that its site is being updated, rather than the page asked for. */
function isSiteDown({text}) {
  const body = String(text ?? '').trim();
  return body.length < 1000 && DOWN_TEXTS.some((pattern) => pattern.test(body));
}

/** What is said when a shop showed its "being updated" notice instead of its page. */
function siteDownMessage(url) {
  let host = 'The shop';
  try {
    host = new URL(url).host.replace(/^www\./, '');
  } catch {
    /* said without its name */
  }
  return `${host} said its site is being updated instead of showing the product page, so it could not be read. Try the link again later.`;
}

module.exports = {DIEGO, RS, SHOPS, shopFor, applyShopReading, attributeRows, isBotCheck, botCheckMessage, isSiteDown, siteDownMessage, decode};
