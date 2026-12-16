/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// One model looked for at several vendors (electron/vendors/search.cjs), the
// collector faked: a website with its search known, one whose search is learnt
// from its home page, one that fails, and a catalogue.
import {createRequire} from 'node:module';
import {describe, expect, it} from 'vitest';

const require = createRequire(import.meta.url);
const search = require('../../electron/vendors/search.cjs') as typeof import('../../electron/vendors/search.cjs');
const {searchCatalogue} = search;

// What the spec reads of a comparison: the collector's result is built from untyped values, so it is described here.
type Offer = {match: string; url: string; mpn: string; vendorId: string; net: number; gross: number};
type Comparison = {
  vendors: {id: string; status: string; error: string | null; offers: Offer[]}[];
  products: {match: string; mpn: string; vendors: number; offers: Offer[]; cheapest: object}[];
};
const findProduct = search.findProduct as (query: string, vendors: object[], deps: object, basis?: string) => Promise<Comparison>;

const shop = (id: string, extra = {}) => ({id, name: id, kind: 'website', mode: 'industrial', url: `https://${id}.example/`, search: `https://${id}.example/search/{words}`, product: '^/p/\\d+$', currency: 'HUF', pricesIncludeVat: true, vatRate: 0.27, ...extra});

const pages: Record<string, object> = {
  'https://alpha.example/p/1': {name: 'Makita DHP485Z akkus ütvefúró-csavarozó', price: {amount: 43070, currency: 'HUF'}, identity: {brand: 'Makita', mpn: 'DHP485Z', availability: 'in_stock'}},
  'https://alpha.example/p/2': {name: 'Makita DHP485RTJ akkus ütvefúró-csavarozó koffer', price: {amount: 129900, currency: 'HUF'}, identity: {brand: 'Makita', mpn: 'DHP485RTJ'}},
  'https://beta.example/p/7': {name: 'Makita DHP485Z ütvefúró', price: {amount: 41990, currency: 'HUF'}, identity: {brand: 'Makita', mpn: 'DHP485Z'}},
};

function deps(overrides = {}) {
  const searched: string[] = [];
  const kept: Array<[string, object]> = [];
  const progress: string[] = [];
  return {
    searched,
    kept,
    progress,
    searchResults: (url: string) =>
      new Promise<{url: string; text: string}[]>((resolve) => {
        searched.push(url);
        if (url.startsWith('https://alpha.example/')) {
          resolve([
            {url: 'https://alpha.example/p/1', text: 'Makita DHP485Z akkus ütvefúró-csavarozó'},
            {url: 'https://alpha.example/p/3', text: 'Bosch GSR 18V-55 fúró-csavarozó'},
            {url: 'https://alpha.example/p/2', text: 'Makita DHP485RTJ koffer'},
          ]);
          return;
        }
        if (url.startsWith('https://gamma.example/')) throw new Error('net::ERR_NAME_NOT_RESOLVED at https://gamma.example/\nmore');
        resolve([]);
      }),
    learnSearch: () => Promise.resolve({search: 'https://beta.example/kereses?q={words}', product: '^/p/\\d+$', links: [{url: 'https://beta.example/p/7', text: 'Makita DHP485Z ütvefúró'}]}),
    fetchItem: (url: string) => Promise.resolve({url, finalUrl: url, ...pages[url]}),
    learnt: (id: string, patch: object) => kept.push([id, patch]),
    catalogueRows: () => [
      {name: 'Akkus ütvefúró-csavarozó 18V', mpn: 'DHP485Z', brand: 'Makita', price: 33900, currency: 'HUF', includesVat: false},
      {name: 'Sarokcsiszoló 125 mm', mpn: 'GA5030', brand: 'Makita', price: 18490, currency: 'HUF', includesVat: false},
    ],
    onProgress: (p: {vendorId: string; state: string}) => progress.push(`${p.vendorId}:${p.state}`),
    ...overrides,
  };
}

describe('findProduct', () => {
  it('collects each vendor’s offers and compares them on the net price', async () => {
    const d = deps();
    const vendors = [shop('alpha'), shop('beta', {search: null, product: null}), shop('gamma'), {id: 'list', name: 'Nagyker', kind: 'catalogue', currency: 'HUF', pricesIncludeVat: false, vatRate: 0.27}];
    const result = await findProduct('Makita DHP485Z', vendors, d, 'net');

    expect(result.vendors.map((v: {id: string; status: string}) => `${v.id}:${v.status}`)).toEqual(['alpha:done', 'beta:done', 'gamma:failed', 'list:done']);
    expect(result.vendors[2].error).toBe('net::ERR_NAME_NOT_RESOLVED at https://gamma.example/');
    // The Bosch link is not read; the kit is read and kept as a variant.
    expect(result.vendors[0].offers.map((o: {match: string; url: string}) => `${o.match} ${o.url}`)).toEqual(['exact https://alpha.example/p/1', 'variant https://alpha.example/p/2']);
    // Beta's search, learnt from its home page, is kept for next time.
    expect(d.kept).toEqual([['beta', {search: 'https://beta.example/kereses?q={words}', product: '^/p/\\d+$'}]]);
    // The catalogue's other Makita is offered too, as the brand without the model.
    expect(result.vendors[3].offers.map((o: {match: string; mpn: string}) => `${o.match} ${o.mpn}`)).toEqual(['exact DHP485Z', 'similar GA5030']);

    const [best] = result.products;
    expect(best).toMatchObject({match: 'exact', mpn: 'DHP485Z', vendors: 3});
    expect(best.offers.map((o: {vendorId: string; net: number; gross: number}) => [o.vendorId, o.net, o.gross])).toEqual([
      ['beta', 33062.99, 41990],
      ['list', 33900, 43053],
      ['alpha', 33913.39, 43070],
    ]);
    expect(best.cheapest).toMatchObject({vendorId: 'beta', value: 33062.99, currency: 'HUF'});
    expect(d.progress).toContain('gamma:failed');
  });

  it('ranks on the gross price when asked', async () => {
    const result = await findProduct('Makita DHP485Z', [shop('alpha'), {id: 'list', name: 'Nagyker', kind: 'catalogue', currency: 'HUF', pricesIncludeVat: false, vatRate: 0.27}], deps(), 'gross');
    expect(result.products[0].cheapest).toMatchObject({vendorId: 'list', value: 43053});
  });

  it('looks for the part number alone when the words found nothing', async () => {
    const d = deps();
    await findProduct('Makita DHP485Z', [shop('delta')], d);
    expect(d.searched).toEqual(['https://delta.example/search/Makita%20DHP485Z', 'https://delta.example/search/DHP485Z']);
  });

  it('wants a model to look for', async () => {
    await expect(findProduct('  ', [], deps())).rejects.toThrow(/model/);
  });
});

describe('searchCatalogue', () => {
  it('keeps a row’s own net or gross over the vendor’s setting', () => {
    const vendor = {id: 'v', name: 'V', kind: 'catalogue', currency: 'EUR', pricesIncludeVat: true, vatRate: 0.2};
    const [offer] = searchCatalogue(vendor, [{name: 'Valve', mpn: 'X1-200', price: 100, includesVat: false}], 'X1-200') as object[];
    expect(offer).toMatchObject({match: 'exact', net: 100, gross: 120, price: {amount: 100, currency: 'EUR'}, source: 'catalogue'});
  });
});
