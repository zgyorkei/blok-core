/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// The XXXLutz group (XXXLutz, Mömax, Möbelix: one platform) in the collector and the vendors
// (BLOK.STORES.HU-FURNITURE.XXXL-GROUP), on seven of their product pages saved as the shops drew them and trimmed
// (test/electron/fixtures/xxxl/, each saying where it came from), never the live shops: the page's heading as its
// name, the sale price shown for its own product and not the struck-through one, the whole piece's size from its size
// line (never a part's or a package's), a corner sofa's two sides, no search, and a bot check put on screen for the
// user to pass rather than failed.
import fs from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {afterAll, describe, expect, it} from 'vitest';

// The .cjs modules carry no types, so each is cast to the members this test uses (a require gives any).

/** A shop's reading of a product page: its name, its price, and its size in metres per axis with the text each came from. */
interface Reading {
  name?: string;
  nameSource?: string;
  dimensions?: Record<string, number>;
  evidence?: Record<string, string>;
  confidence?: string;
  source?: string;
  price?: {amount: number; currency: string};
  priceSource?: string;
  salePrice?: boolean;
}

/** What the collector keeps of a product, as far as the shop reading changes it. */
interface Collected {
  name: string | null;
  price: {amount: number; currency: string | null} | null;
  imageUrl: string | null;
  dimensions: Record<string, number>;
  dimensionEvidence: Record<string, string>;
  dimensionConfidence: string;
  sources: Record<string, string>;
}

interface ShopReader {
  id: string;
  name: string;
  host: string;
  botCheck?: string;
  read: (html: string) => Reading | null;
}

interface ShopsModule {
  XXXLUTZ: ShopReader;
  MOMAX: ShopReader;
  MOBELIX: ShopReader;
  DIEGO: ShopReader;
  RS: ShopReader;
  shopFor: (url: string) => ShopReader | null;
  applyShopReading: (product: Collected, reading: Reading | null) => Collected;
  xxxlSizeLine: (line: string) => {text: string; measures: {axis: string; value: number}[]} | null;
  isBotCheck: (page: {title: string; text: string}) => boolean;
  botCheckMessage: (url: string) => string;
  botCheckNotPassedMessage: (url: string, minutes: number) => string;
  decode: (text: string) => string;
}

interface ExtractModule {
  extractFromHarvest: (raw: Record<string, unknown>, url: string) => Collected;
}

interface ShopSizesModule {
  wantsSizes: (product: {dimensions: Record<string, number>; dimensionConfidence: string}) => boolean;
}

interface BrowserModule {
  waitForPass: (options: {
    isBlocked: () => Promise<boolean>;
    gone?: () => boolean;
    sleep?: (ms: number) => Promise<void>;
    now?: () => number;
    timeoutMs?: number;
    pollMs?: number;
  }) => Promise<boolean>;
  PASS_TIMEOUT_MS: number;
}

interface Vendor {
  id: string;
  name: string;
  url: string | null;
  search: string | null;
  product: string | null;
  preset?: boolean;
  linkOnly: string | null;
}

interface VendorStore {
  list: (mode?: string) => Vendor[];
  get: (id: string) => Vendor | null;
  save: (input: Partial<Vendor> & {vatRate?: number}) => Vendor;
}

interface StoreModule {
  createVendorStore: (dir: string) => VendorStore;
  PRESETS: {name: string; url: string; linkOnly?: string | null}[];
}

/** What the finder asks of the collector, as far as this test stands in for it. */
interface FinderDeps {
  searchResults: (url: string) => Promise<unknown[]>;
  learnSearch: (url: string) => Promise<{search: string | null; product: string | null; links: unknown[]}>;
  fetchItem: (url: string) => Promise<unknown>;
  learnt: () => void;
  catalogueRows: () => unknown[];
  onProgress: (progress: {vendorId: string; state: string}) => void;
}

interface SearchModule {
  findProduct: (query: string, vendors: Vendor[], deps: FinderDeps, basis: string) => Promise<{vendors: Record<string, unknown>[]}>;
}

const require = createRequire(import.meta.url);
const shops = require('../../electron/scraper/shops.cjs') as ShopsModule;
const {XXXLUTZ, MOMAX, MOBELIX, shopFor, applyShopReading, xxxlSizeLine, isBotCheck, botCheckMessage, botCheckNotPassedMessage, decode} = shops;
const {extractFromHarvest} = require('../../electron/scraper/extract.cjs') as ExtractModule;
const {wantsSizes} = require('../../electron/scraper/shopSizes.cjs') as ShopSizesModule;
const {waitForPass, PASS_TIMEOUT_MS} = require('../../electron/scraper/browser.cjs') as BrowserModule;
const {createVendorStore, PRESETS} = require('../../electron/vendors/store.cjs') as StoreModule;
const {findProduct} = require('../../electron/vendors/search.cjs') as SearchModule;

const FIXTURES = path.resolve('test/electron/fixtures/xxxl');
const page = (name: string) => fs.readFileSync(path.join(FIXTURES, `${name}.html`), 'utf8');

/** A meta tag's content, as the browser gives the attribute: its entities read. */
const metaOf = (html: string, property: string): string | null => {
  const found = new RegExp(`<meta property="${property}" content="([^"]*)"`).exec(html);
  return found ? decode(found[1]) : null;
};

/** An element's text, as the browser's textContent gives it with its spaces made one. */
const textOf = (html: string) => decode(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

/** The page's JSON-LD blocks, parsed as the harvest parses them. */
const jsonLdOf = (html: string): unknown[] =>
  [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((block) => JSON.parse(block[1]) as unknown);

/**
 * What the collector's harvest gathers on a saved page, as far as it matters here: its JSON-LD (a group's product may
 * be named "undefined ..." there), its og tags, its heading and title, and its text. No price candidates or rows.
 */
function harvestOf(html: string): Record<string, unknown> {
  return {
    jsonLd: jsonLdOf(html),
    meta: {ogTitle: metaOf(html, 'og:title'), ogImage: metaOf(html, 'og:image'), ogDescription: metaOf(html, 'og:description')},
    microdata: {},
    h1: textOf(/<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1] ?? ''),
    title: textOf(/<title>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? ''),
    priceCandidates: [],
    images: [],
    specText: '',
    bodyText: textOf(/<body[^>]*>([\s\S]*)<\/body>/i.exec(html)?.[1] ?? html),
    rows: [],
    features: [],
    descriptionLines: [],
  };
}

/** A shop's reading of a page, which the test fails by name when there is none. */
function readingOf(shop: ShopReader, html: string): Reading {
  const reading = shop.read(html);
  if (!reading) throw new Error(`${shop.name} gave no reading for the page`);
  return reading;
}

/** The page with one piece of it swapped, failing where the piece is not on it (so a changed fixture is noticed). */
const swapped = (html: string, from: string, to: string) => {
  expect(html).toContain(from);
  return html.replace(from, to);
};

/** The page with its JSON-LD changed, written back into its script as the shop would carry it. */
function withJsonLd(html: string, change: (node: Record<string, unknown>) => void): string {
  const block = /(<script type="application\/ld\+json">)([\s\S]*?)(<\/script>)/.exec(html);
  if (!block) throw new Error('the page has no JSON-LD');
  const node = JSON.parse(block[2]) as Record<string, unknown>;
  change(node);
  return html.replace(block[0], () => `${block[1]}${JSON.stringify(node)}${block[3]}`);
}

/** A group's variant in its JSON-LD, as far as this test changes it. */
interface Variant {
  sku: string;
  width: {value: number};
}

const PAGES = [
  {
    file: 'xxxlutz-talaloszekreny',
    url: 'https://www.xxxlutz.hu/p/linea-natura-talaloszekreny-188-8-86-5-44-cm-002748016003',
    shop: XXXLUTZ,
    name: 'TÁLALÓSZEKRÉNY 188,8/86,5/44 cm',
    image: /\/PI9krEk33EJh6eItgFQkod_A/,
    price: 329900,
    old: '429&nbsp;900,‒&nbsp;Ft** helyett',
    size: {width: 1.888, height: 0.865, depth: 0.44},
    line: 'Általános leírás: szélesség/magasság/mélység: 188,8/86,5/44 cm',
  },
  {
    // A group of two colours: its JSON-LD names the group oddly ("Hom`in TV-ELEM"); the page is the first colour's.
    file: 'xxxlutz-tv-elem',
    url: 'https://www.xxxlutz.hu/p/hom-in-tv-elem-210-64-4-44-6-cm-001803080402',
    shop: XXXLUTZ,
    name: 'TV-ELEM 210/64,4/44,6 cm',
    image: /\/PIyF3g2TwdBz-A39jcefLb9g/,
    price: 199900,
    old: '249&nbsp;900,‒&nbsp;Ft helyett',
    size: {width: 2.1, height: 0.644, depth: 0.446},
    line: 'Általános leírás: szélesség/magasság/mélység: 210/64,4/44,6 cm',
  },
  {
    file: 'xxxlutz-karosszek',
    url: 'https://www.xxxlutz.hu/p/livetastic-karosszek-bezs-fekete-001125005506',
    shop: XXXLUTZ,
    name: 'KAROSSZÉK bézs, fekete',
    image: /\/PIfDLeeojLp0YZHzLPIMbW3Q/,
    price: 17990,
    old: '24&nbsp;990,‒&nbsp;Ft** helyett',
    size: {width: 0.55, height: 0.84, depth: 0.6},
    line: 'Általános leírás: szélesség/magasság/mélység: 55/84/60 cm',
  },
  {
    // A group whose JSON-LD names it "undefined Dohányzóasztal Üveg"; its size line gives a length beside the width.
    file: 'moemax-dohanyzoasztal',
    url: 'https://www.moemax.hu/p/dohanyzoasztal-ueveg-wing-001973003701',
    shop: MOMAX,
    name: 'Dohányzóasztal Üveg Wing',
    image: /\/PIP_36hzFfgJozLdamAcBiBA/,
    price: 39990,
    old: '59&nbsp;990,‒&nbsp;Ft** helyett',
    size: {width: 0.7, height: 0.4, depth: 0.7},
    line: 'Méret: hosszúság/szélesség/magasság: 70/70/40 cm',
  },
  {
    // No struck-through price.
    file: 'moemax-szekreny',
    url: 'https://www.moemax.hu/p/2-ajtos-szekreny-70cm-szeles-bobby-1-001723014701',
    shop: MOMAX,
    name: '2 Ajtós Szekrény, 70cm Széles Bobby 1',
    image: /\/PIAjGmR1dhDKBhUYpVrTo-Eg/,
    price: 36990,
    old: null,
    size: {width: 0.7, height: 1.79, depth: 0.34},
    line: 'Méret: szélesség/magasság/mélység: 70/179/34 cm',
  },
  {
    // A group of three widths whose JSON-LD names it "undefined Komód"; the page is the narrowest one's.
    file: 'moebelix-komod',
    url: 'https://www.moebelix.hu/p/komod-christian-new-60-85-cm-000588000701',
    shop: MOBELIX,
    name: 'Komód Christian New 60/85 Cm',
    image: /\/PIsXG5Ml-ta1klvZOd6Vaw8Q/,
    price: 49990,
    old: '149&nbsp;900,‒&nbsp;Ft** helyett',
    size: {width: 0.6, height: 0.85, depth: 0.35},
    line: 'Méret: szélesség/magasság/mélység: 60/85/35 cm',
  },
];

describe('an XXXLutz group product page', () => {
  for (const sample of PAGES) {
    it(`gives its heading as its name, its sale price and the whole piece's size from its size line: ${sample.file}`, () => {
      const reading = readingOf(sample.shop, page(sample.file));
      expect(reading.name).toBe(sample.name);
      expect(reading.nameSource).toBe(`shop: ${sample.shop.name} heading`);
      expect(reading.price).toEqual({amount: sample.price, currency: 'HUF'});
      expect(reading.priceSource).toBe(`shop: ${sample.shop.name} sale price`);
      expect(reading.salePrice).toBe(true);
      expect(reading.dimensions).toEqual(sample.size);
      expect(reading.confidence).toBe('high');
      expect(reading.source).toBe(`shop: ${sample.shop.name} size line`);
      expect(reading.evidence).toEqual({width: sample.line, height: sample.line, depth: sample.line});
    });

    it(`is read whole once the ladder has collected it, so no size recipe is asked: ${sample.file}`, () => {
      const html = page(sample.file);
      const collected = extractFromHarvest(harvestOf(html), sample.url);
      // the photo the ladder takes from its JSON-LD
      expect(collected.imageUrl).toMatch(sample.image);
      expect(collected.sources.image).toBe('json-ld');
      const product = applyShopReading(collected, readingOf(sample.shop, html));
      expect(product).toMatchObject({
        name: sample.name,
        price: {amount: sample.price, currency: 'HUF'},
        dimensions: sample.size,
        dimensionConfidence: 'high',
        sources: {
          name: `shop: ${sample.shop.name} heading`,
          price: `shop: ${sample.shop.name} sale price`,
          dimensions: `shop: ${sample.shop.name} size line`,
        },
      });
      expect(wantsSizes(product)).toBe(false);
    });

    it(`never gives the struck-through price: ${sample.file}`, () => {
      const html = page(sample.file);
      if (sample.old) {
        expect(html).toContain(`<s>${sample.old}</s>`);
      } else {
        expect(html).not.toContain('product.price.old');
      }
      // the old price put after the current one changes nothing
      const old = /<div[^>]*data-purpose="product\.price\.old"[^>]*>[\s\S]*?<\/div>/.exec(html)?.[0] ?? '';
      const current = /<div[^>]*\bid="currentPriceId-[^"]+"[^>]*>[\s\S]*?<\/div>/.exec(html)?.[0] ?? '';
      expect(current).not.toBe('');
      const reordered = html.replace(`${old}${current}`, `${current}${old}`);
      expect(readingOf(sample.shop, reordered).price).toEqual({amount: sample.price, currency: 'HUF'});
    });
  }

  it("takes a group's name from its heading, not its JSON-LD's \"undefined ...\"", () => {
    const html = page('moemax-dohanyzoasztal');
    expect(html).toContain('"@type":"ProductGroup","name":"undefined Dohányzóasztal Üveg"');
    const collected = extractFromHarvest(harvestOf(html), 'https://www.moemax.hu/p/dohanyzoasztal-ueveg-wing-001973003701');
    expect(collected.name).toBe('undefined Dohányzóasztal Üveg');
    expect(applyShopReading(collected, readingOf(MOMAX, html)).name).toBe('Dohányzóasztal Üveg Wing');
    // with no heading on the page, its own variant's JSON-LD name, else the group's with the "undefined" taken off
    const headless = html.replace(/<h1[\s\S]*?<\/h1>/, '');
    expect(readingOf(MOMAX, headless).name).toBe('Dohányzóasztal Üveg Wing');
    const ungrouped = withJsonLd(headless, (group) => {
      group.hasVariant = [];
    });
    expect(readingOf(MOMAX, ungrouped).name).toBe('Dohányzóasztal Üveg');
  });

  it("gives a corner sofa's two sides, the longer as its width, never a cushion's, a bed's or a package's size", () => {
    const html = page('moemax-sarokkanape');
    // the sizes of its parts and packages the reader passes over
    for (const part of ['szélesség kb.: 40 cm', 'szélesség kb.: 123 cm', 'hosszúság kb.: 200 cm', 'Csomag 1: mérték. 85/77/135 cm']) expect(html).toContain(part);
    const reading = readingOf(MOMAX, html);
    const said = 'Általános jellemzők: sarokméret: 160/231 cm, the two sides of a corner piece: the longer taken as its width, the shorter as its depth';
    expect(reading).toMatchObject({
      name: 'Sarokkanapé Bergen',
      price: {amount: 279900, currency: 'HUF'},
      dimensions: {width: 2.31, depth: 1.6},
      evidence: {width: said, depth: said},
      confidence: 'high',
      source: 'shop: Mömax corner size',
    });
    expect(reading.dimensions).not.toHaveProperty('height');
  });

  it("never reads a part's sizes as the piece's, nor a package's: with no size line it falls to the JSON-LD or gives none", () => {
    // The armchair without its size line: its legs' and seat's single measures and its package are left, and its
    // JSON-LD gives no width, height or depth, so it has a price and no size.
    const karosszek = swapped(page('xxxlutz-karosszek'), 'szélesség/magasság/mélység: 55/84/60 cm', 'stílus: modern');
    const armchair = readingOf(XXXLUTZ, karosszek);
    expect(armchair.dimensions).toBeUndefined();
    expect(armchair.price).toEqual({amount: 17990, currency: 'HUF'});
    // The TV unit without its size line: the width, height and depth its JSON-LD gives the page's own variant.
    const tv = readingOf(XXXLUTZ, swapped(page('xxxlutz-tv-elem'), 'szélesség/magasság/mélység: 210/64,4/44,6 cm', 'stílus: modern'));
    expect(tv.dimensions).toEqual({width: 2.1, height: 0.644, depth: 0.446});
    expect(tv.source).toBe('shop: XXXLutz structured size');
    expect(tv.evidence).toEqual({width: 'JSON-LD width: 210 cm', height: 'JSON-LD height: 64.4 cm', depth: 'JSON-LD depth: 44.6 cm'});
  });

  it('reads a size line shown outside its sections, such as its size chip, where it names two measures or more', () => {
    const html = swapped(page('moemax-szekreny'), 'szélesség/magasság/mélység: 70/179/34 cm', 'stílus: modern');
    const chip = html.replace('<main>', '<main><span class="chip">szélesség/magasság/mélység: 70/179/34 cm</span>');
    const reading = readingOf(MOMAX, chip);
    const said = 'szélesség/magasság/mélység: 70/179/34 cm';
    expect(reading.dimensions).toEqual({width: 0.7, height: 1.79, depth: 0.34});
    expect(reading.evidence).toEqual({width: said, height: said, depth: said});
    expect(reading.source).toBe('shop: Mömax size line');
  });

  it("takes the price shown for the page's own product, and its own variant's size", () => {
    // The TV unit's page is the first of its two colours; the other costs more.
    const html = page('xxxlutz-tv-elem');
    expect(html).toContain('"sku":"001803087002"');
    expect(html).toContain('"price":249900');
    const withoutLine = swapped(html, 'szélesség/magasság/mélység: 210/64,4/44,6 cm', 'stílus: modern');
    // the other colour's variant made larger: the page's own (sku 001803080402) is still the one read
    const other = withJsonLd(withoutLine, (group) => {
      const second = (group.hasVariant as Variant[]).find((variant) => variant.sku === '001803087002');
      if (!second) throw new Error('the page lists no second colour');
      second.width.value = 250;
    });
    const reading = readingOf(XXXLUTZ, other);
    expect(reading.price).toEqual({amount: 199900, currency: 'HUF'});
    expect(reading.dimensions?.width).toBe(2.1);
  });

  it('gives nothing where the page is no product page', () => {
    expect(XXXLUTZ.read('<html><head><title>Kanapék</title></head><body><h1>Kanapék</h1><div>magasság: 90 cm</div></body></html>')).toBeNull();
  });
});

describe("the XXXLutz group's size lines", () => {
  it('read their labels against their numbers, in mm, cm or m, an "about" allowed', () => {
    expect(xxxlSizeLine('szélesség/magasság/mélység: 188,8/86,5/44 cm')?.measures).toEqual([
      {axis: 'width', value: 1.888},
      {axis: 'height', value: 0.865},
      {axis: 'depth', value: 0.44},
    ]);
    expect(xxxlSizeLine('hosszúság/szélesség/magasság: 70/70/40 cm')?.measures).toEqual([
      {axis: 'length', value: 0.7},
      {axis: 'width', value: 0.7},
      {axis: 'height', value: 0.4},
    ]);
    expect(xxxlSizeLine('magasság kb.: 870 mm')?.measures).toEqual([{axis: 'height', value: 0.87}]);
    expect(xxxlSizeLine('átmérő: 1,2 m')?.measures).toEqual([{axis: 'diameter', value: 1.2}]);
  });

  it("are never a package's, a part's or a line whose labels and numbers do not pair up", () => {
    expect(xxxlSizeLine('Csomag 1: mérték. 75/45/75 cm (hosszúság/szélesség/magasság), súly 30 kg')).toBeNull();
    expect(xxxlSizeLine('ülés szélessége kb.: 42 cm')).toBeNull();
    expect(xxxlSizeLine('1. belső polc szélessége kb.: 94 cm')).toBeNull();
    expect(xxxlSizeLine('sarokméret: 160/231 cm')).toBeNull();
    expect(xxxlSizeLine('szélesség/magasság: 70/179/34 cm')).toBeNull();
    expect(xxxlSizeLine('szélesség/szélesség: 70/70 cm')).toBeNull();
    expect(xxxlSizeLine('max. terhelhetőség: 30 kg')).toBeNull();
  });
});

describe('the XXXLutz group in the collector', () => {
  it('is known by its three addresses, and puts its bot check on screen for the user', () => {
    expect(shopFor('https://www.xxxlutz.hu/p/livetastic-karosszek-bezs-fekete-001125005506')).toBe(XXXLUTZ);
    expect(shopFor('https://xxxlutz.hu/p/x')).toBe(XXXLUTZ);
    expect(shopFor('https://www.moemax.hu/p/based-sarokkanape-bergen-000812002505')).toBe(MOMAX);
    expect(shopFor('https://www.moebelix.hu/p/x')).toBe(MOBELIX);
    expect(shopFor('https://www.xxxlutz.at/p/x')).toBeNull();
    expect(shopFor('https://moemax.hu.example.com/p/x')).toBeNull();
    expect([XXXLUTZ, MOMAX, MOBELIX].map((shop) => [shop.name, shop.botCheck])).toEqual([
      ['XXXLutz', 'user'],
      ['Mömax', 'user'],
      ['Möbelix', 'user'],
    ]);
    // the other shops' bot checks are said, never put on screen
    expect(shops.DIEGO.botCheck).toBeUndefined();
    expect(shops.RS.botCheck).toBeUndefined();
  });

  it("puts its name and sale price over the ladder's, and its size over any", () => {
    const reading = readingOf(MOMAX, page('moemax-dohanyzoasztal'));
    const ladder: Collected = {
      name: 'undefined Dohányzóasztal Üveg',
      // a price its JSON-LD stated, which a sale may have left behind
      price: {amount: 59990, currency: 'HUF'},
      imageUrl: null,
      dimensions: {width: 0.7, depth: 0.4, height: 0.7},
      dimensionEvidence: {width: '70x70x40 cm', depth: '70x70x40 cm', height: '70x70x40 cm'},
      dimensionConfidence: 'high',
      sources: {name: 'json-ld', price: 'json-ld', dimensions: 'high'},
    };
    const product = applyShopReading(ladder, reading);
    expect(product.name).toBe('Dohányzóasztal Üveg Wing');
    expect(product.price).toEqual({amount: 39990, currency: 'HUF'});
    expect(product.dimensions).toEqual({width: 0.7, height: 0.4, depth: 0.7});
    expect(product.sources).toEqual({name: 'shop: Mömax heading', price: 'shop: Mömax sale price', dimensions: 'shop: Mömax size line'});
  });

  it('tells its bot check from its page, and says plainly when the check put on screen was not passed', () => {
    expect(isBotCheck({title: 'Egy pillanat...', text: ''})).toBe(true);
    expect(isBotCheck({title: 'Sarokkanapé Bergen online vásárlás ➤ mömax', text: textOf(page('moemax-sarokkanape'))})).toBe(false);
    expect(PASS_TIMEOUT_MS).toBe(180_000);
    expect(botCheckNotPassedMessage('https://www.moebelix.hu/p/x', 3)).toBe(
      'moebelix.hu showed a bot check, and it was not passed in the window put up for it within 3 minutes, so the page was not read. Paste the link again to try once more, or type its name, price and size into the item by hand.',
    );
    expect(botCheckNotPassedMessage('not a link', 3)).toMatch(/^The shop showed a bot check, /);
    // where no window could be put up (the collector headless, or a size refresh), as before
    expect(botCheckMessage('https://www.moebelix.hu/p/x')).toMatch(/^moebelix\.hu showed a bot check instead of the product page/);
  });
});

describe('waiting for the user to pass a bot check', () => {
  /** A clock that moves only when the wait sleeps, and the looks it was asked for. */
  function clock() {
    let time = 0;
    const slept: number[] = [];
    return {
      now: () => time,
      sleep: (ms: number) => {
        slept.push(ms);
        time += ms;
        return Promise.resolve();
      },
      slept,
    };
  }

  /** Answers to "still blocked?" in turn, the last one kept; an Error is thrown, as a look at a page between addresses fails. */
  const answers = (...given: (boolean | Error)[]) => {
    let at = 0;
    return () => {
      const answer = given[Math.min(at++, given.length - 1)];
      return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
    };
  };

  it('ends once the page has been clear twice running', async () => {
    const time = clock();
    const passed = await waitForPass({isBlocked: answers(true, true, false, false), sleep: time.sleep, now: time.now, pollMs: 1000, timeoutMs: 60_000});
    expect(passed).toBe(true);
    expect(time.slept).toEqual([1000, 1000, 1000, 1000]);
  });

  it('counts a look that failed, or a check shown again, as still blocked', async () => {
    const time = clock();
    const passed = await waitForPass({
      isBlocked: answers(false, new Error('Execution context was destroyed'), false, true, false, false),
      sleep: time.sleep,
      now: time.now,
      pollMs: 1000,
      timeoutMs: 60_000,
    });
    expect(passed).toBe(true);
    expect(time.slept).toHaveLength(6);
  });

  it('gives up when the window is closed, or the time is out', async () => {
    const closing = clock();
    let looks = 0;
    const gone = await waitForPass({isBlocked: answers(true), gone: () => ++looks > 2, sleep: closing.sleep, now: closing.now, pollMs: 1000, timeoutMs: 60_000});
    expect(gone).toBe(false);
    expect(closing.slept).toHaveLength(3);

    const waiting = clock();
    const out = await waitForPass({isBlocked: answers(true), sleep: waiting.sleep, now: waiting.now, pollMs: 1500, timeoutMs: 6000});
    expect(out).toBe(false);
    expect(waiting.slept).toEqual([1500, 1500, 1500, 1500]);
  });
});

const root = path.resolve('.checks', `test-vendors-xxxl-${process.pid}`);
afterAll(() => fs.rmSync(root, {recursive: true, force: true}));
let made = 0;
const folder = () => path.join(root, `case-${++made}`);
const LINK_ONLY = 'its robots.txt forbids its search pages to every robot';
const GROUP = [
  {id: 'xxxlutz-domestic', name: 'XXXLutz', url: 'https://www.xxxlutz.hu/'},
  {id: 'momax-domestic', name: 'Mömax', url: 'https://www.moemax.hu/'},
  {id: 'mobelix-domestic', name: 'Möbelix', url: 'https://www.moebelix.hu/'},
];

describe('the XXXLutz group among the vendors', () => {
  it('is listed for a home, each shop link only and named as the shop writes it', () => {
    const store = createVendorStore(folder());
    for (const shop of GROUP) {
      expect(store.list('domestic').find((vendor) => vendor.name === shop.name)).toMatchObject({...shop, search: null, product: null, preset: true, linkOnly: LINK_ONLY});
      expect(store.list('industrial').some((vendor) => vendor.name === shop.name)).toBe(false);
    }
    expect(PRESETS.slice(-3).map((preset) => preset.name)).toEqual(['XXXLutz', 'Mömax', 'Möbelix']);
    // a change made in the dialog keeps it link only
    expect(store.save({id: 'momax-domestic', name: 'Mömax', vatRate: 0.27}).linkOnly).toBe(LINK_ONLY);
  });

  it('is never searched: the finder says to add its products by their link', async () => {
    const searched: string[] = [];
    const progress: string[] = [];
    const deps: FinderDeps = {
      searchResults: (url) => {
        searched.push(url);
        return Promise.resolve([]);
      },
      learnSearch: (url) => {
        searched.push(`learn ${url}`);
        return Promise.resolve({search: null, product: null, links: []});
      },
      fetchItem: () => Promise.resolve(null),
      learnt: () => undefined,
      catalogueRows: () => [],
      onProgress: (p) => progress.push(`${p.vendorId}:${p.state}`),
    };
    const store = createVendorStore(folder());
    const vendors = GROUP.map((shop) => store.get(shop.id)).filter((vendor): vendor is Vendor => vendor !== null);
    expect(vendors).toHaveLength(3);
    const result = await findProduct('Sarokkanapé Bergen', vendors, deps, 'gross');
    expect(searched).toEqual([]);
    expect(progress).toEqual(GROUP.map((shop) => `${shop.id}:link-only`));
    expect(result.vendors.map((vendor) => vendor.note)).toEqual(GROUP.map((shop) => `${shop.name} is not searched: ${LINK_ONLY}. Add its products by pasting their link.`));
    for (const vendor of result.vendors) expect(vendor).toMatchObject({status: 'link-only', error: null, looked: 0, offers: []});
  });
});
