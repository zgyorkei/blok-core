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
 * The XXXLutz group (xxxlutz.hu, moemax.hu, moebelix.hu: XXXLutz, Mömax and
 * Möbelix, one platform; BLOK.STORES.HU-FURNITURE.XXXL-GROUP) publishes a
 * JSON-LD Product, or a ProductGroup whose variants carry width, height and
 * depth. Its name is the page's heading (a group's JSON-LD name may begin
 * "undefined"); its price is the one shown for the page's own product
 * (id "currentPriceId-<sku>"), the sale price where there is one, never the
 * struck-through one; its size is the line of its "Általános leírás",
 * "Általános jellemzők" or "Méret" section that names each measure in turn
 * ("szélesség/magasság/mélység: 188,8/86,5/44 cm", Mömax's
 * "hosszúság/szélesség/magasság: 70/70/40 cm"), else a corner sofa's
 * "sarokméret: 160/231 cm", else that line on its size chip, else its
 * variant's JSON-LD size. A part's size ("Lábak: szélesség kb.: 3.2 cm") and
 * the packages' ("Csomag 1: mérték. ...") are never read. They publish no 3D
 * model. Their robots.txt forbids their search (/s/) to every robot, so they
 * are never searched (store.cjs gives them as link only). They put a bot
 * check (Cloudflare's) before many a page; where the user pasted the link,
 * the collector shows its window for the user to pass the check himself
 * (index.cjs), and reads the page once it is passed.
 *
 * A page that is a bot check (Cloudflare's "Just a moment...") is said
 * plainly, never read as a product and never worked round: at most it is put
 * on screen for the user to pass. So is a shop's own "the site is being
 * updated" page in place of the product.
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

/**
 * A measure's Hungarian names, each to the axis it gives, as RS Bútor's "Méretek" rows and the XXXLutz group's size
 * lines write them. A "Hosszúság" (length) is placed by the others (placeNamed).
 */
const MEASURE_LABELS = [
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
    const axis = MEASURE_LABELS.find(([label]) => label.test(match[1].trim()))?.[1];
    const value = metres(match[2], match[3]);
    if (!axis || value === null || found[axis] !== undefined) continue;
    found[axis] = value;
    evidence[axis] = `Méretek: ${row}`;
  }
  return placeNamed(found, evidence);
}

/**
 * Measures found by their Hungarian names (width, depth, height, length, diameter) placed on the three axes, each with
 * what it came from: a length is the depth beside a width, else the width; a diameter is the width and the depth.
 */
function placeNamed(found, evidence) {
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

/** A page's JSON-LD blocks, parsed; a block that does not parse is left out. */
function jsonLdBlocks(html) {
  return [...String(html).matchAll(/<script[^>]*\btype=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].flatMap((block) => {
    try {
      return [JSON.parse(block[1])];
    } catch {
      return [];
    }
  });
}

/** The first JSON-LD node of a Product or ProductGroup type in parsed blocks (a @graph walked), or null. */
function productNode(blocks) {
  const queue = [...blocks];
  while (queue.length > 0) {
    const node = queue.shift();
    if (Array.isArray(node)) {
      queue.push(...node);
      continue;
    }
    if (!node || typeof node !== 'object') continue;
    const types = [node['@type']].flat();
    if (types.some((type) => type === 'Product' || type === 'ProductGroup')) return node;
    if (node['@graph']) queue.push(node['@graph']);
  }
  return null;
}

/** The axis a size line's label names, or null. */
const xxxlAxis = (label) => MEASURE_LABELS.find(([pattern]) => pattern.test(label.trim()))?.[1] ?? null;

/**
 * A size line as the XXXLutz group writes it: its labels, then its numbers, each list split by "/" ("szélesség/
 * magasság/mélység: 188,8/86,5/44 cm", Mömax's "hosszúság/szélesség/magasság: 70/70/40 cm", or one measure,
 * "magasság: 90 cm"), an "about" (kb.) allowed. The labels and numbers must pair up, every label a measure's name;
 * a package's line ("Csomag 1: mérték. 75/45/75 cm (hosszúság/szélesség/magasság)") is never one.
 */
function xxxlSizeLine(line) {
  const text = String(line).replace(/\s+/g, ' ').trim();
  if (/^csomag/i.test(text)) return null;
  const match = /^([^:]{3,80}?)\s*(?:kb\.?)?\s*:\s*(?:kb\.?\s*)?(\d+(?:[.,]\d+)?(?:\s*\/\s*\d+(?:[.,]\d+)?)*)\s*(mm|cm|m)\b/i.exec(text);
  if (!match) return null;
  const labels = match[1].split('/').map((label) => label.trim());
  const numbers = match[2].split('/').map((number) => number.trim());
  if (labels.length !== numbers.length) return null;
  const axes = labels.map(xxxlAxis);
  if (axes.some((axis) => axis === null) || new Set(axes).size !== axes.length) return null;
  const values = numbers.map((number) => metres(number, match[3]));
  if (values.some((value) => value === null)) return null;
  return {text, measures: axes.map((axis, index) => ({axis, value: values[index]}))};
}

/** The headings of the XXXLutz group's sections that state the whole piece's size: never its parts' or packages'. */
const XXXL_SIZE_HEADINGS = /^(?:[áa]ltal[áa]nos (?:le[íi]r[áa]s|jellemz[őo]k)|m[ée]ret(?:ek)?)$/i;

/** The sections of an XXXLutz group product page's details: each heading with the text of its list's entries. */
function xxxlSections(html) {
  return [...String(html).matchAll(/<div[^>]*>([^<]{2,80})<\/div>\s*<ul[^>]*>([\s\S]*?)<\/ul>/gi)].map((section) => ({
    heading: textOf(section[1]),
    lines: [...section[2].matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)].map((entry) => textOf(entry[1])).filter(Boolean),
  }));
}

/** A size from size lines: every measure each names, the first naming of an axis kept, then placed. Null below two measures. */
function xxxlNamedSize(lines, prefix) {
  const found = {};
  const evidence = {};
  for (const line of lines) {
    const read = xxxlSizeLine(line);
    if (!read) continue;
    for (const {axis, value} of read.measures) {
      if (found[axis] !== undefined) continue;
      found[axis] = value;
      evidence[axis] = `${prefix}${read.text}`;
    }
  }
  const placed = placeNamed(found, evidence);
  return Object.keys(placed.dimensions).length >= 2 ? placed : null;
}

/** schema.org units of a QuantitativeValue as a length's unit. */
const UNIT_CODES = {CMT: 'cm', MMT: 'mm', MTR: 'm'};

/**
 * The XXXLutz group's reader, one for each of its shops (XXXLutz, Mömax, Möbelix: one platform). Name, sale price and
 * size come off the page's own HTML; the photo the ladder takes from its JSON-LD. A bot check on these shops is shown
 * to the user to pass (`botCheck: 'user'`, index.cjs), where the user asked for the page.
 */
function xxxlShop({id, name, host}) {
  return {
    id,
    name,
    host,
    botCheck: 'user',
    /**
     * Its name (the page's heading), its sale price (the price to pay the page shows for its own product, never the
     * struck-through one) and its size in metres, each measure with the text it came from: the size line of the
     * sections that state the whole piece's size, else a corner piece's two sides ("sarokméret"), else a size line
     * anywhere else on the page (its size chip), else the size its JSON-LD gives the page's own variant. Never a
     * part's or a package's size. Null when the page gives neither a size nor a price (a page still drawing, or no product).
     */
    read(html) {
      const text = String(html);
      // The page's state rides in scripts too, so they go before the page is searched; the JSON-LD is read apart.
      const page = text.replace(/<script\b[\s\S]*?<\/script>/gi, ' ').replace(/<!--[\s\S]*?-->/g, '');
      const node = productNode(jsonLdBlocks(text));

      // The page's own product: the sku its price is shown for, else the JSON-LD's.
      const priced = /<[a-z]+[^>]*\bid="currentPriceId-([\w-]+)"[^>]*>([\s\S]*?)<\/[a-z]+>/i.exec(page);
      const sku = priced?.[1] ?? (node?.sku ? String(node.sku) : null);
      const variants = [node?.hasVariant ?? []].flat().filter((variant) => variant && typeof variant === 'object');
      const variant = variants.find((entry) => sku && String(entry.sku) === sku) ?? (variants.length === 1 ? variants[0] : null);

      // Its heading, as the page shows it; else its variant's or its own JSON-LD name (a group's may begin "undefined").
      const heading = /<h1[^>]*\bdata-purpose="productName[^"]*"[^>]*>([\s\S]*?)<\/h1>/i.exec(page);
      const fromHeading = heading ? textOf(heading[1]) : '';
      const fromData = String(variant?.name ?? node?.name ?? '').replace(/^undefined\s+/i, '').replace(/\s+/g, ' ').trim();
      const title = fromHeading || fromData;

      // "329 900,- Ft": the forints before the comma.
      const shown = priced ? /^(\d{1,3}(?:[ .]\d{3})*|\d+)(?:,|\s*Ft\b)/.exec(textOf(priced[2])) : null;
      const amount = shown ? Number(shown[1].replace(/\D/g, '')) : Number.NaN;
      const price = Number.isFinite(amount) && amount > 0 ? {amount, currency: 'HUF'} : null;

      const sections = xxxlSections(page);
      let size = null;
      let source = '';
      for (const section of sections.filter((entry) => XXXL_SIZE_HEADINGS.test(entry.heading))) {
        size = xxxlNamedSize(section.lines, `${section.heading}: `);
        if (size) {
          source = `shop: ${name} size line`;
          break;
        }
      }
      if (!size) {
        // A corner sofa's two sides ("sarokméret: 160/231 cm"): the longer along the wall, the shorter front to back.
        const corner = sections.flatMap((section) => section.lines.map((line) => ({heading: section.heading, line})))
          .map((entry) => ({...entry, match: /^sarokm[ée]ret\s*:\s*(\d+(?:[.,]\d+)?)\s*\/\s*(\d+(?:[.,]\d+)?)\s*(mm|cm|m)\b/i.exec(entry.line)}))
          .find((entry) => entry.match);
        const sides = corner ? [metres(corner.match[1], corner.match[3]), metres(corner.match[2], corner.match[3])] : [];
        if (sides.length === 2 && sides.every((side) => side !== null)) {
          const said = `${corner.heading}: ${corner.line}, the two sides of a corner piece: the longer taken as its width, the shorter as its depth`;
          size = {dimensions: {width: Math.max(...sides), depth: Math.min(...sides)}, evidence: {width: said, depth: said}};
          source = `shop: ${name} corner size`;
        }
      }
      if (!size) {
        // Its size chip, or a size line in another section: only one naming two measures or more, so never a part's.
        const lines = [...page.matchAll(/>([^<>]{6,160})</g)].map((entry) => decode(entry[1]).replace(/\s+/g, ' ').trim());
        const line = lines.find((entry) => (xxxlSizeLine(entry)?.measures.length ?? 0) >= 2);
        size = line ? xxxlNamedSize([line], '') : null;
        source = `shop: ${name} size line`;
      }
      if (!size) {
        // The width, height and depth its JSON-LD gives the page's own variant (or the product itself).
        const found = {};
        const evidence = {};
        for (const holder of [variant, node]) {
          for (const axis of ['width', 'height', 'depth']) {
            const value = holder?.[axis];
            const unit = UNIT_CODES[String(value?.unitCode ?? '').toUpperCase()];
            const inMetres = unit ? metres(value.value, unit) : null;
            if (inMetres === null || found[axis] !== undefined) continue;
            found[axis] = inMetres;
            evidence[axis] = `JSON-LD ${axis}: ${value.value} ${unit}`;
          }
        }
        size = Object.keys(found).length >= 2 ? {dimensions: found, evidence} : null;
        source = `shop: ${name} structured size`;
      }

      if (!size && !price) return null;
      return {
        ...(title ? {name: title, nameSource: `shop: ${name} heading`} : {}),
        ...(size ? {dimensions: size.dimensions, evidence: size.evidence, confidence: 'high', source} : {}),
        ...(price ? {price, priceSource: `shop: ${name} sale price`, salePrice: true} : {}),
      };
    },
  };
}

const XXXLUTZ = xxxlShop({id: 'xxxlutz', name: 'XXXLutz', host: 'xxxlutz.hu'});
const MOMAX = xxxlShop({id: 'moemax', name: 'Mömax', host: 'moemax.hu'});
const MOBELIX = xxxlShop({id: 'moebelix', name: 'Möbelix', host: 'moebelix.hu'});

/** The shops with a reader of their own. */
const SHOPS = [DIEGO, RS, XXXLUTZ, MOMAX, MOBELIX];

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
 * ladder found none or only guessed one off the page's layout, or over any the ladder read where it is the sale price
 * the page shows for its own product (`salePrice`, the XXXLutz group's). Its name, where it gives one (the XXXLutz
 * group's heading: their JSON-LD may name a product "undefined ..."), goes over the ladder's. Changes `product`.
 */
function applyShopReading(product, reading) {
  if (!reading) return product;
  if (reading.name) {
    product.name = reading.name;
    product.sources = {...product.sources, name: reading.nameSource};
  }
  if (reading.price && (reading.salePrice === true || !product.price || product.sources?.price === 'page-layout')) {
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

/** What is said when a shop's bot check was put on screen for the user to pass and was not passed (or its window was closed). */
function botCheckNotPassedMessage(url, minutes) {
  let host = 'The shop';
  try {
    host = new URL(url).host.replace(/^www\./, '');
  } catch {
    /* said without its name */
  }
  return `${host} showed a bot check, and it was not passed in the window put up for it within ${minutes} minutes, so the page was not read. Paste the link again to try once more, or type its name, price and size into the item by hand.`;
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

module.exports = {
  DIEGO,
  RS,
  XXXLUTZ,
  MOMAX,
  MOBELIX,
  SHOPS,
  shopFor,
  applyShopReading,
  attributeRows,
  xxxlSizeLine,
  isBotCheck,
  botCheckMessage,
  botCheckNotPassedMessage,
  isSiteDown,
  siteDownMessage,
  decode,
};
