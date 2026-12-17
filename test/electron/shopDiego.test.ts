/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// DIEGO (diego.hu) in the collector and the vendors (BLOK.STORES.HU-FURNITURE.MAKE), on three of its product pages
// saved and trimmed (test/electron/fixtures/diego/, each saying where it came from), never the live shop: the name, price
// and photo its JSON-LD gives, the size of its Tulajdonságok row said to be maybe the box's, the bundled size recipe,
// no search (robots.txt), the preset reaching a vendor list made before it, and a bot check said plainly.
import fs from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {afterAll, describe, expect, it} from 'vitest';

// The .cjs modules carry no types, so each is cast to the members this test uses (a require gives any).

/** A size reading of a product page: metres per axis, the row each came from, and whether the row is per box. */
interface Reading {
  dimensions: Record<string, number>;
  evidence: Record<string, string>;
  confidence: string;
  source: string;
  perBox: boolean;
}

/** What the collector keeps of a product's size, as the shop reading is put on it. */
interface Sized {
  dimensions: Record<string, number>;
  dimensionEvidence: Record<string, string>;
  dimensionConfidence: string;
  sources: Record<string, string>;
}

interface ShopReader {
  read: (html: string) => Reading | null;
}

interface ShopsModule {
  DIEGO: ShopReader;
  shopFor: (url: string) => ShopReader | null;
  applyShopReading: (product: Sized, reading: Reading | null) => Sized;
  attributeRows: (html: string) => {label: string; value: string}[];
  isBotCheck: (page: {title: string; text: string}) => boolean;
  botCheckMessage: (url: string) => string;
  decode: (text: string) => string;
}

/** A product as the JSON-LD gives it on these pages: a name, a photo address and its offers. */
interface Product {
  name: string;
  image: string;
  offers: unknown;
}

interface ExtractModule {
  collectProducts: (node: unknown) => Product[];
  readOffer: (product: Product) => {amount: number; currency: string | null} | null;
}

interface ShopSizesModule {
  BUNDLED: Record<string, {recipe: unknown; bundled: boolean}>;
  wantsSizes: (product: {dimensions: Record<string, number>; dimensionConfidence: string}) => boolean;
}

interface Vendor {
  id: string;
  name: string;
  kind: string;
  mode: string;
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
  remove: (id: string) => void;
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
const {DIEGO, shopFor, applyShopReading, attributeRows, isBotCheck, botCheckMessage, decode} = require('../../electron/scraper/shops.cjs') as ShopsModule;
const {collectProducts, readOffer} = require('../../electron/scraper/extract.cjs') as ExtractModule;
const {BUNDLED, wantsSizes} = require('../../electron/scraper/shopSizes.cjs') as ShopSizesModule;
const {createVendorStore, PRESETS, FIRST_PRESETS} = require('../../electron/vendors/store.cjs') as StoreModule;
const {findProduct} = require('../../electron/vendors/search.cjs') as SearchModule;

const FIXTURES = path.resolve('test/electron/fixtures/diego');
const page = (name: string) => fs.readFileSync(path.join(FIXTURES, `${name}.html`), 'utf8');

/** The page's JSON-LD blocks, as the collector's harvest reads them in the browser. */
const jsonLd = (html: string): unknown[] =>
  [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map((block): unknown => JSON.parse(block[1]));

/** DIEGO's reading of a page, which the test fails by name when there is none (a null would fail it anyway on its first read). */
function readingOf(html: string): Reading {
  const reading = DIEGO.read(html);
  if (!reading) throw new Error('DIEGO gave no size reading for the page');
  return reading;
}

const PAGES = [
  {
    file: 'california-polyrattan-kerti-asztal',
    name: 'California polyrattan kerti asztal cappuccino',
    price: 41399,
    image: /5996285373906-kerti-butor-california-rattan-asztal-cappuccino/,
    size: {width: 0.68, depth: 0.35},
    row: 'Méret / Kiszerelés: 68 x 35 cm/doboz',
  },
  {
    file: 'nova-polyrattan-kanape',
    name: 'Nova 2 személyes polyrattan kanapé grafitszürke',
    price: 49999,
    image: /5996285367110-kerti-butor-nova/,
    size: {width: 1.378, depth: 0.682, height: 0.706},
    row: 'Méret / Kiszerelés: 137,8 x 68,2 x 70,6 cm/doboz',
  },
  {
    file: 'volga-kerti-szek',
    name: 'Volga műanyag kerti szék grafitszürke',
    price: 6999,
    image: /5996285359726-240515-kerti-butor-volga/,
    size: {width: 0.54, depth: 0.46, height: 0.8},
    row: 'Méret / Kiszerelés: 54 x 46 x 80 cm/doboz',
  },
];

describe('a DIEGO product page', () => {
  for (const sample of PAGES) {
    it(`gives its name, price and photo through its JSON-LD: ${sample.file}`, () => {
      const product = collectProducts(jsonLd(page(sample.file)))[0];
      expect(product.name).toBe(sample.name);
      // the sale price, which the JSON-LD gives, not the struck-through one beside it
      expect(readOffer(product)).toMatchObject({amount: sample.price, currency: 'HUF'});
      expect(product.image).toMatch(sample.image);
    });

    it(`gives its size in its Tulajdonságok row, said to be maybe the box's: ${sample.file}`, () => {
      const reading = readingOf(page(sample.file));
      expect(reading.dimensions).toEqual(sample.size);
      expect(reading.perBox).toBe(true);
      expect(reading.confidence).toBe('medium');
      expect(reading.source).toBe('shop: DIEGO Méret / Kiszerelés, per box');
      for (const axis of Object.keys(sample.size)) {
        expect(reading.evidence[axis]).toBe(`${sample.row}; DIEGO gives it per box, so it may be the packed size: check it against the piece`);
      }
    });
  }

  it('reads the whole Tulajdonságok table, its entities as text', () => {
    expect(attributeRows(page('volga-kerti-szek'))).toEqual([
      {label: 'Származási ország', value: 'ITA'},
      {label: 'Méret / Kiszerelés', value: '54 x 46 x 80 cm/doboz'},
      {label: 'Alapanyag', value: '100% Polipropilén'},
      {label: 'Szín', value: 'Grafit'},
    ]);
    expect(decode('M&#xE9;ret&#x20;&#x2F;&#x20;Kiszerel&#xE9;s &amp; &#233;')).toBe('Méret / Kiszerelés & é');
  });

  it('gives no size where the row is missing or names one measure only', () => {
    expect(DIEGO.read('<html><body><h1>Szőnyeg</h1></body></html>')).toBeNull();
    const one = page('volga-kerti-szek').replace('54 x 46 x 80 cm/doboz', '80 cm');
    expect(DIEGO.read(one)).toBeNull();
    const plain = readingOf(page('volga-kerti-szek').replace('54 x 46 x 80 cm/doboz', '54 x 46 x 80 cm'));
    expect(plain.perBox).toBe(false);
    expect(plain.evidence.height).toBe('Méret / Kiszerelés: 54 x 46 x 80 cm');
  });

  it("puts its size over one the general ladder only parsed, never over a stated one, so no recipe is asked", () => {
    const reading = readingOf(page('nova-polyrattan-kanape'));
    const parsed = applyShopReading({dimensions: {width: 0.7}, dimensionEvidence: {}, dimensionConfidence: 'low', sources: {name: 'json-ld'}}, reading);
    expect(parsed).toMatchObject({dimensions: reading.dimensions, dimensionConfidence: 'medium', sources: {name: 'json-ld', dimensions: 'shop: DIEGO Méret / Kiszerelés, per box'}});
    expect(wantsSizes(parsed)).toBe(false);
    const stated = {dimensions: {width: 1.4, depth: 0.7, height: 0.8}, dimensionEvidence: {}, dimensionConfidence: 'high', sources: {}};
    expect(applyShopReading({...stated}, reading).dimensions).toEqual(stated.dimensions);
  });

  it('is known by its address, and no other shop is', () => {
    expect(shopFor('https://www.diego.hu/kiarusitas/volga-muanyag-kerti-szek-grafitszurke')).toBe(DIEGO);
    expect(shopFor('https://diego.hu/x')).toBe(DIEGO);
    expect(shopFor('https://diego.hu.example.com/x')).toBeNull();
    expect(shopFor('https://www.ikea.com/hu/hu/p/x')).toBeNull();
    expect(shopFor('not a link')).toBeNull();
  });

  it('comes with a size recipe that points at the same row, so no AI is asked to learn one', () => {
    const {recipe} = BUNDLED['diego.hu'];
    expect(recipe).toEqual({version: 1, unit: 'cm', sizeSelector: '#product-attribute-specs-table td[data-th="Méret / Kiszerelés"]'});
    // The selector's attribute, as the browser reads the page's entities.
    for (const sample of PAGES) expect(decode(page(sample.file))).toContain('<td class="col data" data-th="Méret / Kiszerelés">');
  });
});

describe('a bot check in place of a product page', () => {
  // Synthetic, as Cloudflare's challenge pages read: never a saved shop page.
  it("is told from a product page, and said plainly", () => {
    expect(isBotCheck({title: 'Just a moment...', text: ''})).toBe(true);
    expect(isBotCheck({title: 'Egy pillanat…', text: ''})).toBe(true);
    expect(isBotCheck({title: 'www.xxxlutz.hu', text: 'Verify you are human by completing the action below.'})).toBe(true);
    expect(isBotCheck({title: 'Volga műanyag kerti szék grafitszürke', text: 'Tulajdonságok Méret / Kiszerelés 54 x 46 x 80 cm/doboz'})).toBe(false);
    expect(botCheckMessage('https://www.xxxlutz.hu/p/x')).toBe(
      'xxxlutz.hu showed a bot check instead of the product page, so it could not be read automatically. Open the link in your browser and type its name, price and size into the item by hand.',
    );
  });
});

const root = path.resolve('.checks', `test-vendors-${process.pid}`);
afterAll(() => fs.rmSync(root, {recursive: true, force: true}));
let made = 0;
const folder = () => path.join(root, `case-${++made}`);

describe('DIEGO among the vendors', () => {
  it('is listed for a home, link only, and its name as the shop writes it', () => {
    const store = createVendorStore(folder());
    const diego = store.list('domestic').find((vendor: {name: string}) => vendor.name === 'DIEGO');
    expect(diego).toMatchObject({id: 'diego-domestic', url: 'https://www.diego.hu/', search: null, product: null, preset: true, linkOnly: 'its robots.txt forbids its search pages to every robot'});
    expect(store.list('industrial').some((vendor: {name: string}) => vendor.name === 'DIEGO')).toBe(false);
    // a change made in the dialog keeps it link only
    expect(store.save({id: 'diego-domestic', name: 'DIEGO', vatRate: 0.27}).linkOnly).toBe('its robots.txt forbids its search pages to every robot');
  });

  it('reaches a vendor list made before it, once: one removed by hand stays removed', () => {
    const dir = folder();
    fs.mkdirSync(dir, {recursive: true});
    const old = PRESETS.filter((preset: {name: string}) => FIRST_PRESETS.includes(preset.name)).map((preset: {name: string; url: string}) => ({id: `${preset.name.toLowerCase()}-domestic`, name: preset.name, kind: 'website', mode: 'domestic', url: preset.url}));
    fs.writeFileSync(path.join(dir, 'vendors.json'), JSON.stringify({version: 1, vendors: old}));
    const store = createVendorStore(dir);
    // RS Bútor and the XXXLutz group, listed after it, reach the list too (shopRs.test.ts, shopXxxl.test.ts)
    expect(store.list('domestic').map((vendor: {name: string}) => vendor.name)).toEqual([...FIRST_PRESETS, 'DIEGO', 'RS Bútor', 'XXXLutz', 'Mömax', 'Möbelix']);
    store.remove('diego-domestic');
    expect(createVendorStore(dir).list('domestic').map((vendor: {name: string}) => vendor.name)).toEqual([...FIRST_PRESETS, 'RS Bútor', 'XXXLutz', 'Mömax', 'Möbelix']);
    const kept = JSON.parse(fs.readFileSync(path.join(dir, 'vendors.json'), 'utf8')) as {offered: string[]};
    expect(kept.offered).toEqual(PRESETS.map((preset: {name: string}) => preset.name));
  });

  it('is not added beside a vendor of its own at the same address', () => {
    const dir = folder();
    fs.mkdirSync(dir, {recursive: true});
    fs.writeFileSync(path.join(dir, 'vendors.json'), JSON.stringify({version: 1, vendors: [{id: 'diego-abc', name: 'Diego', kind: 'website', mode: 'domestic', url: 'https://diego.hu/'}]}));
    // RS Bútor and the XXXLutz group's shops, at other addresses, are added beside it
    expect(createVendorStore(dir).list('domestic').map((vendor: {id: string}) => vendor.id)).toEqual(['diego-abc', 'rs-butor-domestic', 'xxxlutz-domestic', 'momax-domestic', 'mobelix-domestic']);
  });

  it('is never searched: the finder says to add its products by their link', async () => {
    const searched: string[] = [];
    const progress: string[] = [];
    const deps = {
      searchResults: (url: string) => {
        searched.push(url);
        return Promise.resolve<unknown[]>([]);
      },
      learnSearch: (url: string) => {
        searched.push(`learn ${url}`);
        return Promise.resolve({search: null, product: null, links: []});
      },
      fetchItem: () => Promise.resolve(null),
      learnt: () => undefined,
      catalogueRows: () => [],
      onProgress: (p: {vendorId: string; state: string}) => progress.push(`${p.vendorId}:${p.state}`),
    };
    const diego = createVendorStore(folder()).get('diego-domestic');
    if (!diego) throw new Error('DIEGO is not among the vendors');
    const result = await findProduct('Volga kerti szék', [diego], deps, 'gross');
    expect(searched).toEqual([]);
    expect(progress).toEqual(['diego-domestic:link-only']);
    expect(result.vendors[0]).toMatchObject({
      status: 'link-only',
      error: null,
      looked: 0,
      offers: [],
      note: 'DIEGO is not searched: its robots.txt forbids its search pages to every robot. Add its products by pasting their link.',
    });
  });
});
