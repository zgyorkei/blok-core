/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// RS Bútor (rs.hu) in the collector and the vendors (BLOK.STORES.HU-FURNITURE.MAKE), on four of its product pages saved
// and trimmed (test/electron/fixtures/rs/, each saying where it came from), never the live shop: the name and photo its
// og tags give, the sale price in large type and not the struck-through one, the size of its Méretek rows (else its
// Méret line, read wide × high × deep) over what the general ladder parsed, the bundled size recipe, no search, and its
// "being updated" notice said plainly.
import fs from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {afterAll, describe, expect, it} from 'vitest';

// The .cjs modules carry no types, so each is cast to the members this test uses (a require gives any).

/** RS Bútor's reading of a product page: its price, and its size in metres per axis with the text each came from. */
interface Reading {
  dimensions?: Record<string, number>;
  evidence?: Record<string, string>;
  confidence?: string;
  source?: string;
  price?: {amount: number; currency: string};
  priceSource?: string;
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
  read: (html: string) => Reading | null;
}

interface ShopsModule {
  RS: ShopReader;
  shopFor: (url: string) => ShopReader | null;
  applyShopReading: (product: Collected, reading: Reading | null) => Collected;
  isBotCheck: (page: {title: string; text: string}) => boolean;
  isSiteDown: (page: {text: string}) => boolean;
  siteDownMessage: (url: string) => string;
  decode: (text: string) => string;
}

interface ExtractModule {
  extractFromHarvest: (raw: Record<string, unknown>, url: string) => Collected;
}

interface ShopSizesModule {
  BUNDLED: Record<string, {recipe: unknown; bundled: boolean}>;
  wantsSizes: (product: {dimensions: Record<string, number>; dimensionConfidence: string}) => boolean;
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
  PRESETS: {name: string; url: string}[];
  FIRST_PRESETS: string[];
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
const {RS, shopFor, applyShopReading, isBotCheck, isSiteDown, siteDownMessage, decode} = require('../../electron/scraper/shops.cjs') as ShopsModule;
const {extractFromHarvest} = require('../../electron/scraper/extract.cjs') as ExtractModule;
const {BUNDLED, wantsSizes} = require('../../electron/scraper/shopSizes.cjs') as ShopSizesModule;
const {createVendorStore, PRESETS, FIRST_PRESETS} = require('../../electron/vendors/store.cjs') as StoreModule;
const {findProduct} = require('../../electron/vendors/search.cjs') as SearchModule;

const FIXTURES = path.resolve('test/electron/fixtures/rs');
const page = (name: string) => fs.readFileSync(path.join(FIXTURES, `${name}.html`), 'utf8');

/** A meta tag's content, as the browser gives the attribute: its entities read. */
const metaOf = (html: string, property: string): string | null => {
  const found = new RegExp(`<meta property="${property}" content="([^"]*)"`).exec(html);
  return found ? decode(found[1]) : null;
};

/** An element's text, as the browser's textContent gives it with its spaces made one. */
const textOf = (html: string) => decode(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

/**
 * What the collector's harvest gathers on a saved page, as far as it matters here: no JSON-LD, microdata or price tag
 * (RS Bútor has none), its og tags, its heading and title, and its text. No price candidates: the ladder finds no price.
 */
function harvestOf(html: string): Record<string, unknown> {
  return {
    jsonLd: [],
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

/** RS Bútor's reading of a page, which the test fails by name when there is none. */
function readingOf(html: string): Reading {
  const reading = RS.read(html);
  if (!reading) throw new Error('RS Bútor gave no reading for the page');
  return reading;
}

/** The page with its Méretek block's heading renamed, so only its Méret line is left to give the size. */
const withoutMeretek = (html: string) => {
  const renamed = html.replace('<div>Méretek</div>', '<div>Egyéb</div>');
  expect(renamed).not.toBe(html);
  return renamed;
};

const PAGES = [
  {
    file: 'cross-konyhabutor',
    url: 'https://www.rs.hu/butor/cross_konyhabutor_garnitura_feher_shaker-L14647',
    name: 'Cross konyhabútor garnitúra (fehér shaker) fehér shaker',
    image: /\/18451aa09864570dc84c59b970d0ba31_1200x630\.jpg$/,
    price: 1595952,
    size: {width: 3.2, height: 2.39, depth: 2},
    rows: {width: 'Szélesség: 320 cm', height: 'Magasság: 239 cm', depth: 'Mélység: 200 cm'},
    line: '320 x 239 x 200 cm',
  },
  {
    file: 'luna-kanapeagy',
    url: 'https://www.rs.hu/butor/luna_kanapeagy_szurke-K150302002224',
    name: 'Luna kanapéágy (szürke) rugós hosszában fekvős, nyitható, 186',
    image: /\/01c03ce21ad823c0eea6ecfaa5190f9e_1200x630\.jpg$/,
    price: 256990,
    size: {width: 1.86, height: 0.82, depth: 1.03},
    rows: {width: 'Szélesség: 186 cm', height: 'Magasság: 82 cm', depth: 'Mélység: 103 cm'},
    line: '186 x 82 x 103 cm',
  },
  {
    file: 'riva-kanape',
    url: 'https://www.rs.hu/butor/riva_kanape-K25932222',
    name: 'Riva kanapé rugós ágyneműtartós nem ágyfunkciós, 22/ÁT',
    image: /\/ef7d4e77df8c2fd177ac2a2405bd37da_1200x630\.jpg$/,
    price: 299990,
    size: {width: 2.02, height: 0.98, depth: 1.03},
    rows: {width: 'Szélesség: 202 cm', height: 'Magasság: 98 cm', depth: 'Mélység: 103 cm'},
    line: '202 x 98 x 103 cm',
  },
  {
    // A bed: its Méretek give a "Hosszúság" (length) beside its width, which lies front to back.
    file: 'verona-franciaagy',
    url: 'https://www.rs.hu/butor/verona_franciaagy_160_cm_szurke-K261556111A1S',
    name: 'Verona franciaágy 160 cm (szürke) ágyneműtartós',
    image: /\/85bc497982997dc3e11581b5b650b235_1200x630\.jpg$/,
    price: 139990,
    size: {width: 1.6, height: 0.86, depth: 2.13},
    rows: {width: 'Szélesség: 160 cm', height: 'Magasság: 86 cm', depth: 'Hosszúság: 213 cm'},
    line: '160 x 86 x 213 cm',
  },
];

describe('an RS Bútor product page', () => {
  for (const sample of PAGES) {
    it(`gives its name and photo through its og tags: ${sample.file}`, () => {
      const collected = extractFromHarvest(harvestOf(page(sample.file)), sample.url);
      expect(collected.name).toBe(sample.name);
      expect(collected.sources.name).toBe('og:title');
      expect(collected.imageUrl).toMatch(sample.image);
      expect(collected.sources.image).toBe('og:image');
      // nothing structured gives a price: the shop's reader does
      expect(collected.price).toBeNull();
    });

    it(`gives its sale price, not the struck-through one, and its size in its Méretek rows: ${sample.file}`, () => {
      const reading = readingOf(page(sample.file));
      expect(reading.price).toEqual({amount: sample.price, currency: 'HUF'});
      expect(reading.priceSource).toBe('shop: RS Bútor sale price');
      expect(reading.dimensions).toEqual(sample.size);
      expect(reading.confidence).toBe('high');
      expect(reading.source).toBe('shop: RS Bútor Méretek');
      expect(reading.evidence).toEqual({
        width: `Méretek: ${sample.rows.width}`,
        height: `Méretek: ${sample.rows.height}`,
        depth: `Méretek: ${sample.rows.depth}`,
      });
    });

    it(`puts its price and size on what the ladder collected, so no recipe is asked: ${sample.file}`, () => {
      const collected = extractFromHarvest(harvestOf(page(sample.file)), sample.url);
      const product = applyShopReading(collected, readingOf(page(sample.file)));
      expect(product).toMatchObject({
        name: sample.name,
        price: {amount: sample.price, currency: 'HUF'},
        dimensions: sample.size,
        dimensionConfidence: 'high',
        sources: {name: 'og:title', price: 'shop: RS Bútor sale price', dimensions: 'shop: RS Bútor Méretek'},
      });
      expect(wantsSizes(product)).toBe(false);
    });

    it(`reads its Méret line wide × high × deep where there are no Méretek rows: ${sample.file}`, () => {
      const reading = readingOf(withoutMeretek(page(sample.file)));
      const said = `Méret: ${sample.line}, which RS Bútor writes wide × high × deep`;
      expect(reading.dimensions).toEqual(sample.size);
      expect(reading.evidence).toEqual({width: said, height: said, depth: said});
      expect(reading.confidence).toBe('high');
      expect(reading.source).toBe('shop: RS Bútor Méret line');
      expect(reading.price).toEqual({amount: sample.price, currency: 'HUF'});
    });
  }

  it("reads the piece's own Méretek, never the lying or seating surface's block beside it", () => {
    const html = page('luna-kanapeagy');
    expect(html).toContain('<div>Fekvőfelület</div>');
    const reading = readingOf(html);
    expect(reading.dimensions).toEqual({width: 1.86, height: 0.82, depth: 1.03});
    expect(Object.values(reading.evidence ?? {}).join(' ')).not.toMatch(/153|207|44 cm/);
  });

  it("takes the page's own size of a choice of sizes, wherever it stands in the list", () => {
    const html = withoutMeretek(page('riva-kanape'));
    const own = '<option value="">202 x 98 x 103 cm</option>';
    const other = '<option value="riva_kanape-5">212 x 98 x 103 cm</option>';
    expect(html).toContain(`${own}${other}`);
    const reading = readingOf(html.replace(`${own}${other}`, `${other}${own}`));
    expect(reading.dimensions).toEqual({width: 2.02, height: 0.98, depth: 1.03});
  });

  it('places a lone length along the wall, as the width', () => {
    const html = page('verona-franciaagy').replace('<div class="mb-1">Szélesség: 160 cm</div>', '');
    const reading = readingOf(html);
    expect(reading.dimensions).toEqual({width: 2.13, height: 0.86});
    expect(reading.evidence?.width).toBe('Méretek: Hosszúság: 213 cm');
  });

  it('reads a price spaced with no-break spaces, however the browser writes them', () => {
    const html = page('verona-franciaagy');
    expect(html).toContain('>139 990 Ft</div>');
    for (const space of ['&nbsp;', '&#160;', ' ', ' ']) {
      const reading = readingOf(html.replace('>139 990 Ft</div>', `>139${space}990${space}Ft</div>`));
      expect(reading.price).toEqual({amount: 139990, currency: 'HUF'});
    }
  });

  it('gives its price alone where the page has no size, and nothing where it is no product page', () => {
    expect(RS.read('<div class="mb-2 text-xxl condensed">139 990 Ft</div>')).toEqual({price: {amount: 139990, currency: 'HUF'}, priceSource: 'shop: RS Bútor sale price'});
    expect(RS.read('<html><body><h1>Kanapék</h1><div class="text-s">Méret: 160 cm</div></body></html>')).toBeNull();
  });

  it("puts its price over one the ladder only guessed off the layout, never over a stated one", () => {
    const reading = readingOf(page('verona-franciaagy'));
    const ladder = (price: Collected['price'], source: string): Collected => ({
      name: 'Verona franciaágy',
      price,
      imageUrl: null,
      dimensions: {},
      dimensionEvidence: {},
      dimensionConfidence: 'none',
      sources: {price: source},
    });
    // the struck-through price, which a guess off the layout may take
    const guessed = applyShopReading(ladder({amount: 199990, currency: 'HUF'}, 'page-layout'), reading);
    expect(guessed.price).toEqual({amount: 139990, currency: 'HUF'});
    expect(guessed.sources.price).toBe('shop: RS Bútor sale price');
    const stated = applyShopReading(ladder({amount: 129990, currency: 'HUF'}, 'json-ld'), reading);
    expect(stated.price).toEqual({amount: 129990, currency: 'HUF'});
    expect(stated.sources.price).toBe('json-ld');
  });

  it("puts its size, each measure named, over one the ladder read off the page's text in its own order", () => {
    const reading = readingOf(page('verona-franciaagy'));
    // "160 x 86 x 213 cm" read as width × depth × height, as the general parser reads a triple
    const ladder: Collected = {
      name: 'Verona franciaágy',
      price: null,
      imageUrl: null,
      dimensions: {width: 1.6, depth: 0.86, height: 2.13},
      dimensionEvidence: {width: '160 x 86 x 213 cm', depth: '160 x 86 x 213 cm', height: '160 x 86 x 213 cm'},
      dimensionConfidence: 'high',
      sources: {dimensions: 'high'},
    };
    const product = applyShopReading(ladder, reading);
    expect(product.dimensions).toEqual({width: 1.6, height: 0.86, depth: 2.13});
    expect(product.dimensionEvidence.depth).toBe('Méretek: Hosszúság: 213 cm');
    expect(product.sources.dimensions).toBe('shop: RS Bútor Méretek');
  });

  it('is known by its address, and no other shop is', () => {
    expect(shopFor('https://www.rs.hu/butor/riva_kanape-K25932222')).toBe(RS);
    expect(shopFor('https://rs.hu/x')).toBe(RS);
    expect(shopFor('https://www.cars.hu/x')).toBeNull();
    expect(shopFor('https://rs.hu.example.com/x')).toBeNull();
  });

  it('comes with a size recipe that points at its Méretek rows, so no AI is asked to learn one', () => {
    expect(BUNDLED['rs.hu']).toEqual({recipe: {version: 1, unit: 'cm', sizeSelector: '.grid-2-2 > div:first-child > .heavy + div'}, bundled: true});
    // The selector's shape on every page: the first block of the grid is the Méretek, its rows in the div after its heading.
    for (const sample of PAGES) {
      expect(page(sample.file)).toContain(`<div class="grid-2-2 light"><div class="col-1-3 mobile:col"><div class="mb-1 heavy"><div>Méretek</div></div><div><div class="mb-1">${sample.rows.width}</div>`);
    }
  });
});

describe("a shop's own notice that its site is being updated, in place of a product page", () => {
  // Synthetic, as such notices read: never a saved shop page.
  const NOTICE = 'Kedves Vásárlóink! Weboldalunkon jelenleg rendszerfrissítési munkák folynak. Kérjük, látogasson vissza később!';

  it('is told from a product page, and said plainly', () => {
    expect(isSiteDown({text: NOTICE})).toBe(true);
    expect(isSiteDown({text: 'Oldalunk karbantartás alatt.'})).toBe(true);
    expect(isSiteDown({text: 'Our website is currently down for maintenance.'})).toBe(true);
    // a whole page is long, whatever a line of it says (the saved pages are trimmed, so one is made long here)
    expect(isSiteDown({text: `${NOTICE} ${'Verona franciaágy 160 cm (szürke) ágyneműtartós, 139 990 Ft. '.repeat(20)}`})).toBe(false);
    expect(isSiteDown({text: textOf(page('verona-franciaagy'))})).toBe(false);
    // nor is it a bot check
    expect(isBotCheck({title: 'RS Bútor', text: NOTICE})).toBe(false);
    expect(siteDownMessage('https://www.rs.hu/butor/riva_kanape-K25932222')).toBe(
      'rs.hu said its site is being updated instead of showing the product page, so it could not be read. Try the link again later.',
    );
    expect(siteDownMessage('not a link')).toBe(
      'The shop said its site is being updated instead of showing the product page, so it could not be read. Try the link again later.',
    );
  });
});

const root = path.resolve('.checks', `test-vendors-rs-${process.pid}`);
afterAll(() => fs.rmSync(root, {recursive: true, force: true}));
let made = 0;
const folder = () => path.join(root, `case-${++made}`);
const LINK_ONLY = 'its search and lists are drawn by script, with no address of their own';

describe('RS Bútor among the vendors', () => {
  it('is listed for a home, link only, and its name as the shop writes it', () => {
    const store = createVendorStore(folder());
    const rs = store.list('domestic').find((vendor) => vendor.name === 'RS Bútor');
    expect(rs).toMatchObject({id: 'rs-butor-domestic', url: 'https://www.rs.hu/', search: null, product: null, preset: true, linkOnly: LINK_ONLY});
    expect(store.list('industrial').some((vendor) => vendor.name === 'RS Bútor')).toBe(false);
    // a change made in the dialog keeps it link only
    expect(store.save({id: 'rs-butor-domestic', name: 'RS Bútor', vatRate: 0.27}).linkOnly).toBe(LINK_ONLY);
  });

  it('reaches a vendor list that was offered DIEGO before it, once', () => {
    const dir = folder();
    fs.mkdirSync(dir, {recursive: true});
    const before = [...FIRST_PRESETS, 'DIEGO'];
    const vendors = PRESETS.filter((preset) => before.includes(preset.name)).map((preset) => ({id: `${preset.name.toLowerCase()}-domestic`, name: preset.name, kind: 'website', mode: 'domestic', url: preset.url}));
    fs.writeFileSync(path.join(dir, 'vendors.json'), JSON.stringify({version: 1, offered: before, vendors}));
    // the XXXLutz group, listed after it, reaches the list too (shopXxxl.test.ts)
    expect(createVendorStore(dir).list('domestic').map((vendor) => vendor.name)).toEqual([...before, 'RS Bútor', 'XXXLutz', 'Mömax', 'Möbelix']);
    const kept = JSON.parse(fs.readFileSync(path.join(dir, 'vendors.json'), 'utf8')) as {offered: string[]};
    expect(kept.offered).toEqual(PRESETS.map((preset) => preset.name));
  });

  it('is not added beside a vendor of its own at the same address', () => {
    const dir = folder();
    fs.mkdirSync(dir, {recursive: true});
    const vendors = [{id: 'rs-abc', name: 'RS', kind: 'website', mode: 'domestic', url: 'https://rs.hu/'}];
    fs.writeFileSync(path.join(dir, 'vendors.json'), JSON.stringify({version: 1, offered: [...FIRST_PRESETS, 'DIEGO'], vendors}));
    // the XXXLutz group's shops, at other addresses, are added beside it
    expect(createVendorStore(dir).list('domestic').map((vendor) => vendor.id)).toEqual(['rs-abc', 'xxxlutz-domestic', 'momax-domestic', 'mobelix-domestic']);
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
    const rs = createVendorStore(folder()).get('rs-butor-domestic');
    if (!rs) throw new Error('RS Bútor is not among the vendors');
    const result = await findProduct('Verona franciaágy', [rs], deps, 'gross');
    expect(searched).toEqual([]);
    expect(progress).toEqual(['rs-butor-domestic:link-only']);
    expect(result.vendors[0]).toMatchObject({
      status: 'link-only',
      error: null,
      looked: 0,
      offers: [],
      note: `RS Bútor is not searched: ${LINK_ONLY}. Add its products by pasting their link.`,
    });
  });
});
