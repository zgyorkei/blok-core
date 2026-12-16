/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Pulls name, price, dimensions and a product image out of a loaded page.
 *
 * Retailers disagree about almost everything, so this works down a ladder of
 * decreasing reliability: schema.org JSON-LD, then microdata, then OpenGraph
 * meta tags, then the visible spec tables. Each field records which rung it
 * came from, and the UI surfaces that so a wrong guess is easy to spot and
 * correct by hand.
 */

'use strict';

const {parseDimensions} = require('./dimensions.cjs');
const {readLighting} = require('./lighting.cjs');

const SPEC_HINTS = [
  'spec', 'dimension', 'measure', 'measurement', 'size', 'detail', 'attribute',
  'property', 'technical', 'meret', 'méret', 'adatok', 'tulajdons', 'jellemz',
];

const DIMENSION_WORDS = [
  'width', 'depth', 'height', 'length', 'diameter',
  'szélesség', 'szelesseg', 'mélység', 'melyseg', 'magasság', 'magassag', 'hossz', 'átmérő',
  'breite', 'tiefe', 'höhe', 'largeur', 'profondeur', 'hauteur',
];

/**
 * Harvests raw signals in one pass. Runs inside the page, so it must stay
 * self-contained — no imports, no Node globals.
 */
function harvest(hints) {
  const {specHints, dimensionWords} = hints;
  const text = (node) => (node && node.textContent ? node.textContent.replace(/\s+/g, ' ').trim() : '');

  const jsonLd = [];
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      jsonLd.push(JSON.parse(script.textContent));
    } catch {
      /* malformed blocks are common; skip */
    }
  }

  const metaOf = (selector, attribute) => {
    const node = document.querySelector(selector);
    return node ? node.getAttribute(attribute || 'content') : null;
  };

  const meta = {
    ogTitle: metaOf('meta[property="og:title"]'),
    ogImage: metaOf('meta[property="og:image"]'),
    ogDescription: metaOf('meta[property="og:description"]'),
    description: metaOf('meta[name="description"]'),
    twitterImage: metaOf('meta[name="twitter:image"]'),
    priceAmount:
      metaOf('meta[property="product:price:amount"]') ||
      metaOf('meta[property="og:price:amount"]') ||
      metaOf('meta[itemprop="price"]'),
    priceCurrency:
      metaOf('meta[property="product:price:currency"]') ||
      metaOf('meta[property="og:price:currency"]') ||
      metaOf('meta[itemprop="priceCurrency"]'),
    brand: metaOf('meta[property="product:brand"]') || metaOf('meta[property="og:brand"]'),
    sku: metaOf('meta[property="product:retailer_item_id"]'),
    availability: metaOf('meta[property="product:availability"]') || metaOf('meta[property="og:availability"]'),
  };

  const itemprop = (name) => {
    const node = document.querySelector(`[itemprop="${name}"]`);
    if (!node) return null;
    return node.getAttribute('content') || node.getAttribute('src') || text(node) || null;
  };

  const microdata = {
    name: itemprop('name'),
    price: itemprop('price'),
    priceCurrency: itemprop('priceCurrency'),
    image: itemprop('image'),
    // A brand is often a container of its own (itemprop="brand" itemscope, its name inside), else its first line.
    brand: (() => {
      const node = document.querySelector('[itemprop="brand"]');
      if (!node) return null;
      const named = node.querySelector('[itemprop="name"]');
      return (named && (named.getAttribute('content') || text(named))) || node.getAttribute('content') || (node.innerText || node.textContent || '').trim().split('\n')[0].trim() || null;
    })(),
    mpn: itemprop('mpn'),
    gtin: itemprop('gtin13') || itemprop('gtin') || itemprop('gtin14') || itemprop('gtin12') || itemprop('gtin8'),
    sku: itemprop('sku') || itemprop('productID'),
    availability: itemprop('availability'),
  };

  // Spec tables, definition lists, and any container whose class or id looks
  // like it holds product attributes.
  const blocks = [];
  const seen = new Set();
  const push = (node) => {
    if (!node || seen.has(node)) return;
    seen.add(node);
    const value = text(node);
    if (value && value.length < 6000) blocks.push(value);
  };

  for (const node of document.querySelectorAll('table, dl')) push(node);

  for (const node of document.querySelectorAll('[class],[id]')) {
    const token = `${node.className || ''} ${node.id || ''}`.toLowerCase();
    if (specHints.some((hint) => token.includes(hint))) push(node);
  }

  // Anything that literally mentions a dimension word, as a last resort.
  for (const node of document.querySelectorAll('li, td, th, dd, dt, p, span, div')) {
    if (node.children.length > 3) continue;
    const value = text(node);
    if (!value || value.length > 200) continue;
    const lower = value.toLowerCase();
    if (dimensionWords.some((word) => lower.includes(word))) push(node);
  }

  // Price-bearing elements, for sites that publish no structured price at all.
  // Only near-leaf nodes, so we get "5 899 Ft" rather than the whole panel.
  const priceCandidates = [];
  for (const node of document.querySelectorAll('[class],[id],[itemprop],[data-testid],[data-ui-name]')) {
    const token = `${node.className || ''} ${node.id || ''} ${node.getAttribute('itemprop') || ''} ${
      node.getAttribute('data-testid') || ''
    } ${node.getAttribute('data-ui-name') || ''}`.toLowerCase();
    if (!token.includes('price') && !token.includes('preis')) continue;
    if (node.children.length > 2) continue;

    const value = text(node);
    if (!value || value.length > 40 || !/\d/.test(value)) continue;
    priceCandidates.push({token, text: value});
  }

  // Label and value rows ("Luminous flux" / "1600 lm"): table rows, definition lists, and two-part list items or
  // divs whose class says they are a row of a spec list. The lighting reader takes its figures from these, never
  // from running text.
  const rows = [];
  const rowKeys = new Set();
  const addRow = (name, value) => {
    // A long cell is a block of text (an accordion's whole body), not the value of a row.
    if (!name || !value || name.length > 80 || value.length > 120 || rows.length >= 400) return;
    const key = `${name}\u0000${value}`;
    if (rowKeys.has(key)) return;
    rowKeys.add(key);
    rows.push([name, value]);
  };
  const cell = (node) => text(node);
  for (const tr of document.querySelectorAll('tr')) {
    const cells = [...tr.children].filter((child) => child.tagName === 'TH' || child.tagName === 'TD');
    if (cells.length >= 2) addRow(cell(cells[0]), cells.slice(1).map(cell).join(' '));
  }
  for (const dt of document.querySelectorAll('dt')) {
    const dd = dt.nextElementSibling;
    if (dd && dd.tagName === 'DD') addRow(cell(dt), cell(dd));
  }
  for (const node of document.querySelectorAll('li, div')) {
    if (node.children.length !== 2) continue;
    const token = String(node.className || '').toLowerCase();
    if (!/(?:^|[^a-z])row(?![a-z])|spec|measure|attribute|propert|detail|param/.test(token)) continue;
    const [first, second] = node.children;
    if (first.children.length > 1 || second.children.length > 1) continue;
    addRow(cell(first), cell(second));
  }

  // Short feature lines a shop puts beside the product ("Works with IKEA Home smart", "Wireless dimming").
  const features = [];
  const featureNodes = document.querySelectorAll(
    '[class*="key-facts__type"], [class*="key-fact"] li, [class*="key-feature"] li, [class*="keyfeature"] li, [id*="feature-bullets"] li',
  );
  for (const node of featureNodes) {
    const value = text(node);
    if (value && value.length <= 160 && !features.includes(value) && features.length < 24) features.push(value);
  }

  // The product's own description: its summary paragraph, not a "good to know" list, a review or a story.
  const notOwn = '[class*="review"], [class*="story"], [class*="stories"], [class*="good-to-know"], [class*="comment"], [class*="faq"], [class*="question"], [class*="recommend"], [class*="similar"], [class*="carousel"]';
  const descriptionLines = [];
  const descriptionNodes = document.querySelectorAll(
    '[itemprop="description"], [class*="overview-summary__description"], [class*="product-description"], [class*="productDescription"], [class*="short-description"], [class*="shortDescription"], [id*="productDescription"], [id*="product-description"]',
  );
  for (const node of descriptionNodes) {
    if (node.closest(notOwn)) continue;
    const value = text(node);
    if (value && value.length <= 1200 && !descriptionLines.includes(value) && descriptionLines.length < 6) descriptionLines.push(value);
  }

  // Largest images on the page, as a fallback product shot.
  const images = [...document.querySelectorAll('img')]
    .map((img) => ({
      src: img.currentSrc || img.src,
      area: (img.naturalWidth || 0) * (img.naturalHeight || 0),
      alt: img.alt || '',
    }))
    .filter((entry) => entry.src && entry.src.startsWith('http') && entry.area > 40000)
    .sort((a, b) => b.area - a.area)
    .slice(0, 5);

  // The product's own heading: a shop's title element, else the first h1 a reader sees. Amazon starts the page with
  // an h1 for screen readers only ("Product summary presents key product information · Keyboard shortcut …").
  const shown = (el) => {
    const box = el.getBoundingClientRect();
    return box.width > 1 && box.height > 1 && box.left > -1000 && !/keyboard shortcut/i.test(el.textContent || '');
  };
  const h1 = document.querySelector('#productTitle') || [...document.querySelectorAll('h1')].find(shown) || document.querySelector('h1');

  return {
    jsonLd,
    meta,
    microdata,
    images,
    priceCandidates: priceCandidates.slice(0, 40),
    title: document.title || '',
    h1: text(h1),
    specText: blocks.join('\n').slice(0, 40000),
    rows,
    features,
    descriptionLines,
    // What the page shows first, then everything else: the raw text runs through scripts and styles,
    // and a description far down it was cut off ("A teljes mérete… 207 cm" at 34 800 characters on OBI's).
    bodyText: `${(document.body?.innerText ?? '').replace(/\s+/g, ' ')} ${text(document.body)}`.slice(0, 30000),
  };
}

/** Walks JSON-LD (including @graph and arrays) collecting Product nodes. */
function collectProducts(node, found = []) {
  if (!node || typeof node !== 'object') return found;

  if (Array.isArray(node)) {
    for (const entry of node) collectProducts(entry, found);
    return found;
  }

  const type = node['@type'];
  const types = Array.isArray(type) ? type : [type];
  if (types.some((t) => typeof t === 'string' && /product|offer|individualproduct/i.test(t))) {
    found.push(node);
  }

  for (const key of ['@graph', 'mainEntity', 'itemListElement', 'hasVariant', 'isSimilarTo']) {
    if (node[key]) collectProducts(node[key], found);
  }

  return found;
}

function firstString(value) {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    for (const entry of value) {
      const found = firstString(entry);
      if (found) return found;
    }
    return null;
  }
  if (value && typeof value === 'object') return firstString(value.url || value.contentUrl || value['@id']);
  return null;
}

function readOffer(product) {
  const offers = product.offers;
  const candidates = Array.isArray(offers) ? offers : offers ? [offers] : [];

  for (const offer of candidates) {
    if (!offer || typeof offer !== 'object') continue;
    const raw = offer.price ?? offer.lowPrice ?? offer.highPrice ?? offer.priceSpecification?.price;
    const amount = Number.parseFloat(String(raw).replace(/[^\d.,-]/g, '').replace(',', '.'));
    if (Number.isFinite(amount)) {
      return {
        amount,
        currency: offer.priceCurrency || offer.priceSpecification?.priceCurrency || null,
      };
    }
  }
  return null;
}

/** schema.org sometimes gives real QuantitativeValue dimensions — use them. */
function readStructuredDimensions(product) {
  const axes = {width: 'width', depth: 'depth', height: 'height'};
  const found = {};
  const evidence = {};

  for (const [axis, key] of Object.entries(axes)) {
    const raw = product[key];
    if (!raw) continue;

    const value = typeof raw === 'object' ? raw.value ?? raw.minValue : raw;
    const unit = typeof raw === 'object' ? raw.unitCode || raw.unitText || '' : '';
    const number = Number.parseFloat(String(value).replace(',', '.'));
    if (!Number.isFinite(number)) continue;

    // UN/CEFACT codes: CMT centimetre, MMT millimetre, MTR metre, INH inch.
    const factor = {CMT: 0.01, cm: 0.01, MMT: 0.001, mm: 0.001, MTR: 1, m: 1, INH: 0.0254, in: 0.0254}[
      String(unit).trim()
    ];
    if (!factor) continue;

    const meters = number * factor;
    if (meters > 0.02 && meters < 6) {
      found[axis] = Number(meters.toFixed(4));
      evidence[axis] = `schema.org ${key}: ${value} ${unit}`;
    }
  }

  return {found, evidence};
}

const CURRENCY_MARKERS = [
  [/\bhuf\b|ft\b/i, 'HUF'],
  [/€|\beur\b/i, 'EUR'],
  [/\$|\busd\b/i, 'USD'],
  [/£|\bgbp\b/i, 'GBP'],
  [/kč|\bczk\b/i, 'CZK'],
  [/zł|\bpln\b/i, 'PLN'],
  [/\bron\b|\blei\b/i, 'RON'],
];

// Reference, unit and historical prices that must not be mistaken for the
// one the customer would actually pay.
const PRICE_TOKEN_BLOCKLIST = /strike|omnibus|old|was|previous|regi|régi|crossed|unit|per-|save|discount|rrp|list/;

/**
 * Last-resort price read from the page layout, for retailers that publish no
 * JSON-LD, microdata or price meta tag at all.
 *
 * Deliberately conservative: it skips crossed-out and reference prices, skips
 * per-unit prices, requires a currency marker, and prefers the shortest
 * candidate because that is the leaf element holding just the number.
 */
function readDomPrice(candidates, fallbackCurrency) {
  const usable = [];

  for (const candidate of candidates || []) {
    if (PRICE_TOKEN_BLOCKLIST.test(candidate.token)) continue;
    if (candidate.text.includes('/')) continue; // "1 234 Ft/m²"
    if (candidate.text.includes('%')) continue; // "Áfa 27%"

    // Grouped form first ("5 899", "1.299,50"), so a thousands separator is
    // consumed rather than the match stopping at the first three digits.
    const match = /(\d{1,3}(?:[.,\s]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)/.exec(candidate.text);
    if (!match) continue;

    const currency =
      (CURRENCY_MARKERS.find(([pattern]) => pattern.test(candidate.text)) || [])[1] || fallbackCurrency || null;
    if (!currency) continue; // no currency anywhere: too risky to guess

    const amount = parsePriceNumber(match[1]);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 100_000_000) continue;

    usable.push({amount, currency, length: candidate.text.length});
  }

  if (usable.length === 0) return null;
  usable.sort((a, b) => a.length - b.length);
  return {amount: usable[0].amount, currency: usable[0].currency};
}

/** "5 899" -> 5899, "1.299,50" -> 1299.5, "1,299.50" -> 1299.5 */
function parsePriceNumber(raw) {
  let text = String(raw).replace(/\s/g, '');
  const lastComma = text.lastIndexOf(',');
  const lastDot = text.lastIndexOf('.');

  if (lastComma >= 0 && lastDot >= 0) {
    const decimal = lastComma > lastDot ? ',' : '.';
    const thousands = decimal === ',' ? '.' : ',';
    text = text.split(thousands).join('').replace(decimal, '.');
  } else if (lastComma >= 0) {
    text = /,\d{3}$/.test(text) ? text.replace(',', '') : text.replace(',', '.');
  } else if (lastDot >= 0 && /\.\d{3}$/.test(text)) {
    text = text.replace('.', '');
  }

  return Number.parseFloat(text);
}

function absolute(url, base) {
  if (!url) return null;
  try {
    return new URL(url, base).toString();
  } catch {
    return null;
  }
}

/**
 * @returns {Promise<object>} raw fields plus a `sources` map recording where
 *   each one came from.
 */
async function extractProduct(page, url) {
  const raw = await page.evaluate(harvest, {specHints: SPEC_HINTS, dimensionWords: DIMENSION_WORDS});
  return extractFromHarvest(raw, url);
}

/**
 * The part of extractProduct that needs no browser: what `harvest` collected in
 * the page, read down the ladder. Split out so a saved harvest of a page can be
 * read again (the tests do, with the harvests of real pages).
 *
 * @param {object} raw what `harvest` returned
 * @param {string} url the page's address
 */
function extractFromHarvest(raw, url) {
  const products = collectProducts(raw.jsonLd);
  const product = products[0] || {};
  const sources = {};

  // Name.
  let name = null;
  if (typeof product.name === 'string' && product.name.trim()) {
    name = product.name.trim();
    sources.name = 'json-ld';
  } else if (raw.meta.ogTitle) {
    name = raw.meta.ogTitle.trim();
    sources.name = 'og:title';
  } else if (raw.microdata.name) {
    name = raw.microdata.name.trim();
    sources.name = 'microdata';
  } else if (raw.h1) {
    name = raw.h1;
    sources.name = 'h1';
  } else if (raw.title) {
    name = raw.title.split(/[|–—]/)[0].trim();
    sources.name = 'title';
  }

  // Price.
  let price = null;
  const offer = readOffer(product);
  if (offer) {
    price = offer;
    sources.price = 'json-ld';
  } else if (raw.meta.priceAmount) {
    const amount = Number.parseFloat(String(raw.meta.priceAmount).replace(/\s/g, '').replace(',', '.'));
    if (Number.isFinite(amount)) {
      price = {amount, currency: raw.meta.priceCurrency || null};
      sources.price = 'meta';
    }
  } else if (raw.microdata.price) {
    const amount = Number.parseFloat(String(raw.microdata.price).replace(/[^\d.,]/g, '').replace(',', '.'));
    if (Number.isFinite(amount)) {
      price = {amount, currency: raw.microdata.priceCurrency || null};
      sources.price = 'microdata';
    }
  }

  if (!price) {
    // Nothing structured. Read it off the rendered page, and say so: a price
    // recovered this way is the one field most worth a human glance.
    const domPrice = readDomPrice(
      raw.priceCandidates,
      raw.meta.priceCurrency || raw.microdata.priceCurrency || null,
    );
    if (domPrice) {
      price = domPrice;
      sources.price = 'page-layout';
    }
  }

  // Image.
  let imageUrl =
    absolute(firstString(product.image), url) ||
    absolute(raw.meta.ogImage, url) ||
    absolute(raw.microdata.image, url) ||
    absolute(raw.meta.twitterImage, url);
  if (imageUrl) {
    sources.image = product.image ? 'json-ld' : 'og:image';
  } else if (raw.images.length > 0) {
    imageUrl = absolute(raw.images[0].src, url);
    sources.image = 'largest-img';
  }

  // Dimensions: structured values win, then the spec tables, then body text.
  const structured = readStructuredDimensions(product);
  const dimensions = {...structured.found};
  const evidence = {...structured.evidence};
  let confidence = Object.keys(structured.found).length >= 2 ? 'high' : 'none';

  const haystacks = [raw.specText, product.description, raw.meta.ogDescription, raw.bodyText];
  // The whole piece's size, said as such anywhere on the page, over the rows a part of it fills.
  const overall = dimensions.width === undefined || dimensions.depth === undefined ? haystacks.map((text) => text && parseDimensions(text)).find((parsed) => parsed?.overall) : null;
  if (overall) {
    for (const axis of ['width', 'depth', 'height']) {
      dimensions[axis] = overall[axis];
      evidence[axis] = overall.evidence[axis];
    }
    confidence = 'high';
  } else if (dimensions.width === undefined || dimensions.depth === undefined) {
    for (const haystack of haystacks) {
      if (!haystack) continue;
      const parsed = parseDimensions(haystack);
      for (const axis of ['width', 'depth', 'height']) {
        if (dimensions[axis] === undefined && parsed[axis] !== undefined) {
          dimensions[axis] = parsed[axis];
          evidence[axis] = parsed.evidence[axis];
        }
      }
      if (parsed.confidence !== 'none' && confidence === 'none') confidence = parsed.confidence;
      if (dimensions.width !== undefined && dimensions.depth !== undefined) break;
    }
  }

  // A full width × depth × height in the product's own name, over sizes read off the page's text, where the two
  // disagree: Amazon's "Bird Villa … 44 x 44 x 101 cm" has "28 x 37 x 101 cm" in its table, the feeder on top with the
  // stand's height. Where they hold the same three sizes, the page's order stands: OBI's Ebert planter is named
  // "30 cm x 50 cm x 20 cm" and lies 50 cm along the rail, as its page says.
  const named = name && !Object.keys(structured.found).length ? parseDimensions(name) : null;
  if (named && ['width', 'depth', 'height'].every((axis) => named[axis] !== undefined) && !named.evidence.width?.match(/[a-z]{3,}\s*[:=]/i)) {
    const key = (sizes) => sizes.map((v) => Math.round(v * 1000)).sort((a, b) => a - b).join(',');
    if (key([dimensions.width, dimensions.depth, dimensions.height].filter((v) => v !== undefined)) !== key([named.width, named.depth, named.height])) {
      for (const axis of ['width', 'depth', 'height']) {
        dimensions[axis] = named[axis];
        evidence[axis] = `name: ${named.evidence[axis]}`;
      }
      confidence = 'medium';
    }
  }

  if (Object.keys(dimensions).length > 0) sources.dimensions = confidence;

  return {
    name,
    price,
    imageUrl,
    dimensions,
    dimensionEvidence: evidence,
    dimensionConfidence: Object.keys(dimensions).length === 0 ? 'none' : confidence,
    description: (typeof product.description === 'string' ? product.description : raw.meta.ogDescription) || null,
    identity: readIdentity(product, raw, name),
    lighting: readLighting({
      products: [product],
      rows: raw.rows,
      features: raw.features,
      lines: raw.descriptionLines,
      descriptions: [typeof product.description === 'string' ? product.description : null, raw.meta.description, raw.meta.ogDescription],
      name,
      specText: raw.specText,
    }),
    sources,
  };
}

/** A spec row's label and value: "Gyártói cikkszám: DHP485Z", "Model number DHP485Z". */
const IDENTITY_LABELS = {
  mpn: [
    'manufacturer part number', 'manufacturer reference', 'item model number', 'model number', 'part number', 'mpn',
    'gyártói cikkszám', 'gyartoi cikkszam', 'gyártói azonosító', 'típusszám', 'tipusszam', 'típus', 'tipus', 'modell',
    'herstellernummer', 'hersteller-artikelnummer', 'typ', 'modèle', 'référence fabricant',
  ],
  gtin: ['ean', 'gtin', 'ean-13', 'ean code', 'vonalkód', 'vonalkod', 'barcode'],
  sku: ['cikkszám', 'cikkszam', 'termékkód', 'termekkod', 'article number', 'art.-nr', 'artikelnummer', 'sku', 'item number', 'asin'],
  brand: ['brand', 'manufacturer', 'márka', 'marka', 'gyártó', 'gyarto', 'hersteller', 'marke', 'marque'],
};

function labelled(text, labels) {
  for (const label of labels) {
    const pattern = new RegExp(`(?:^|[\\s|;])${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[:=]?\\s*([A-Za-z0-9][A-Za-z0-9 ./_-]{1,40}?)(?=\\s{2,}|\\s*[|;\\n]|\\s+[A-ZÁÉÍÓÖŐÚÜŰ][a-záéíóöőúüű]{2,}|$)`, 'i');
    const match = pattern.exec(text);
    if (match) return match[1].trim();
  }
  return null;
}

/**
 * A brand read off the spec rows, as far as the product's name bears it out:
 * the label's value is read loosely ("MAKITA ra…" where the row ran on), so
 * only its first words that the name also says are kept.
 */
function brandInName(value, name) {
  if (!value) return null;
  const said = new Set(String(name || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean));
  const kept = [];
  for (const word of value.split(/\s+/)) {
    if (word.length < 2 || !said.has(word.toLowerCase())) break;
    kept.push(word);
  }
  return kept.length ? kept.join(' ') : null;
}

/** A spec row's value as a part or article number, if it is one: a digit in it, a few characters, one word or two ("DHP485Z", "GSB 18V-55"); "Típus: Standard" is not. */
const codeLike = (value) => (value && /\d/.test(value) && value.replace(/[^A-Za-z0-9]/g, '').length >= 3 && value.trim().split(/\s+/).length <= 3 ? value.trim() : null);

const stringOf = (value) => {
  if (typeof value === 'string' || typeof value === 'number') return String(value).trim() || null;
  if (value && typeof value === 'object') return stringOf(value.name ?? value['@value'] ?? value.value);
  return null;
};

/**
 * What the product is, to tell one vendor's listing of it from another's: its
 * brand, its manufacturer's part number (MPN), its barcode (GTIN), the vendor's
 * own article number (SKU), and whether it is in stock. Declared data first
 * (schema.org, the page's meta tags, microdata), then the spec rows.
 */
function readIdentity(product, raw, name) {
  const offers = Array.isArray(product.offers) ? product.offers[0] : product.offers;
  const gtin = stringOf(product.gtin13 ?? product.gtin ?? product.gtin14 ?? product.gtin12 ?? product.gtin8) || raw.microdata.gtin || labelled(raw.specText || '', IDENTITY_LABELS.gtin);
  const availability = stringOf(offers?.availability) || raw.microdata.availability || raw.meta.availability;
  return {
    brand: stringOf(product.brand) || stringOf(product.manufacturer) || raw.meta.brand || brandInName(raw.microdata.brand, name) || brandInName(labelled(raw.specText || '', IDENTITY_LABELS.brand), name),
    mpn: stringOf(product.mpn) || raw.microdata.mpn || codeLike(labelled(raw.specText || '', IDENTITY_LABELS.mpn)),
    gtin: gtin && /^\d{8,14}$/.test(gtin.replace(/\s/g, '')) ? gtin.replace(/\s/g, '') : null,
    sku: stringOf(product.sku) || raw.microdata.sku || raw.meta.sku || codeLike(labelled(raw.specText || '', IDENTITY_LABELS.sku)),
    availability: availability ? availabilityOf(availability) : null,
  };
}

/** schema.org's availability, or a shop's own words for it, as one of four. */
function availabilityOf(value) {
  const v = String(value).toLowerCase();
  if (/instock|in_stock|in stock|raktáron|raktaron|készleten|keszleten|auf lager|lieferbar/.test(v)) return 'in_stock';
  if (/preorder|pre_order|backorder|előrendel|elorendel/.test(v)) return 'preorder';
  if (/outofstock|out_of_stock|out of stock|soldout|discontinued|nincs raktáron|elfogyott|nicht/.test(v)) return 'out_of_stock';
  return 'unknown';
}

module.exports = {
  extractProduct,
  extractFromHarvest,
  harvest,
  SPEC_HINTS,
  DIMENSION_WORDS,
  collectProducts,
  readOffer,
  readStructuredDimensions,
  readDomPrice,
  parsePriceNumber,
};
