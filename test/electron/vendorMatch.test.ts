/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Matching a vendor's listing to the exact model asked for, and comparing the
// offers (electron/vendors/match.cjs), on listings as eMAG and Praktiker named
// them in October 2026.
import {createRequire} from 'node:module';
import {describe, expect, it} from 'vitest';

const require = createRequire(import.meta.url);
const match = require('../../electron/vendors/match.cjs') as typeof import('../../electron/vendors/match.cjs');

describe('readQuery', () => {
  it('finds the codes, however they are written, and the words beside them', () => {
    expect(match.readQuery('Makita DHP485Z')).toEqual({codes: ['DHP485Z'], words: ['makita']});
    expect(match.readQuery('Atlas Copco GA 11').codes).toContain('GA11');
    expect(match.readQuery('Bosch GSB 183-Li').codes).toContain('GSB183LI');
  });
});

describe('classify', () => {
  const asked = 'Makita DHP485Z';
  it('takes the code in the name, or the part number once read, as exact', () => {
    expect(match.classify({name: 'Makita DHP485Z Akkumulátoros ütvefúró és csavarozó, 18 V'}, asked).match).toBe('exact');
    expect(match.classify({name: 'Makita ütvefúró-csavarozó 18V', identity: {brand: 'Makita', mpn: 'DHP485Z'}}, asked).match).toBe('exact');
    expect(match.classify({name: 'Makita DHP 485 Z ütvefúró'}, asked).match).toBe('exact');
  });

  it('takes another version of the same model as a variant', () => {
    expect(match.classify({name: 'Makita DHP485RTJ akkus ütvefúró-csavarozó 2x5Ah koffer'}, asked)).toEqual({match: 'variant', why: 'DHP485RTJ, another version of DHP485'});
  });

  it('takes the model in a name sold under another part number as a variant, a set with it', () => {
    const kit = {name: 'Makita DHP485Z ütvefúró-csavarozó 18V 50Nm kompakt fekete 182mm', identity: {brand: 'Makita', mpn: 'KC17UFCBX0G1LH'}};
    expect(match.classify(kit, asked)).toEqual({match: 'variant', why: 'DHP485Z in its name, but sold as part number KC17UFCBX0G1LH'});
    expect(match.classify({name: 'Makita DHP485Z', identity: {brand: 'Makita', mpn: 'DHP485Z01'}}, asked).match).toBe('exact');
  });

  it('takes the brand without the model as similar, and another brand as no match', () => {
    expect(match.classify({name: 'Makita DDF484Z akkus fúró-csavarozó'}, asked).match).toBe('similar');
    expect(match.classify({name: 'Bosch Professional GSB 183-Li ütvefúró-csavarozó'}, asked).match).toBe('none');
    expect(match.classify({name: 'Gisam vezeték nélküli nyomatékkulcs, kompatibilis a Makita 18V-os akkumulátorokkal'}, asked).match).toBe('similar');
  });

  it('does not trust a vendor number given as the part number', () => {
    expect(match.trustedMpn({mpn: '431775', sku: '431775'})).toBeNull();
    expect(match.trustedMpn({mpn: 'DHP485Z', sku: 'DMX4RCMBM'})).toBe('DHP485Z');
  });

  it('does not take the code under another brand', () => {
    expect(match.classify({name: 'DHP485Z kompatibilis akkumulátor', identity: {brand: 'Gisam', mpn: 'GS-1'}}, asked).match).not.toBe('exact');
  });
});

describe('compare', () => {
  const offer = (vendorId: string, extra: object) => ({vendorId, match: 'exact', net: 100, gross: 127, price: {amount: 127, currency: 'HUF'}, gtin: null, mpn: null, brand: null, sku: null, ...extra});

  it('takes a catalogue row with a barcode and a listing without one, of one part number, as one product', () => {
    const products = match.compare(
      [
        offer('list', {name: 'Akkus ütvefúró-csavarozó 18V', brand: 'Makita', mpn: 'DHP485Z', gtin: '0088381842567', net: 31990}),
        offer('emag', {name: 'Makita DHP485Z Akkumulátoros ütvefúró', brand: 'Makita', mpn: 'DHP485Z', net: 33913}),
        offer('shop', {name: 'Makita DHP485Z ütvefúró', net: 35000}),
      ],
      'Makita DHP485Z',
    );
    expect(products).toHaveLength(1);
    expect(products[0]).toMatchObject({vendors: 3, mpn: 'DHP485Z', cheapest: {vendorId: 'list', value: 31990}, spread: {low: 31990, high: 35000}});
  });

  it('keeps the part number under another brand apart, and a set with the model in its name', () => {
    const products = match.compare(
      [
        offer('a', {name: 'Makita DHP485Z', brand: 'Makita', mpn: 'DHP485Z'}),
        offer('b', {name: 'DHP485Z akku', brand: 'Gisam', mpn: 'DHP485Z', match: 'similar'}),
        offer('c', {name: 'Makita DHP485Z szett', brand: 'Makita', mpn: 'KC17UFCBX0G1LH', match: 'variant'}),
      ],
      'Makita DHP485Z',
    );
    expect(products.map((p: {vendors: number; match: string}) => `${p.match}:${p.vendors}`)).toEqual(['exact:1', 'variant:1', 'similar:1']);
  });
});

describe('rankLinks', () => {
  it('reads the exact ones first, then the variants, and leaves out the rest', () => {
    const links = [
      {url: 'a', text: 'Gisam nyomatékkulcs, kompatibilis a Makita 18V-os akkumulátorokkal'},
      {url: 'b', text: 'Makita DHP485RTJ akkus ütvefúró'},
      {url: 'c', text: 'Makita DHP485Z ütvefúró-csavarozó 18V 50Nm'},
      {url: 'd', text: 'Bosch GSB 120-LI'},
    ];
    expect((match.rankLinks(links, 'Makita DHP485Z', 3) as {url: string}[]).map((link) => link.url)).toEqual(['c', 'b', 'a']);
  });
});

describe('prices and the comparison', () => {
  it('gives net and gross from what the vendor shows', () => {
    expect(match.netAndGross({amount: 12700, currency: 'HUF'}, {pricesIncludeVat: true, vatRate: 0.27})).toEqual({net: 10000, gross: 12700});
    expect(match.netAndGross({amount: 10000, currency: 'HUF'}, {pricesIncludeVat: false, vatRate: 0.27})).toEqual({net: 10000, gross: 12700});
  });

  it('groups one product across vendors, cheapest first, and keeps variants apart', () => {
    const offer = (vendorId: string, name: string, net: number, extra = {}) => ({vendorId, url: `${vendorId}/${name}`, name, net, gross: net * 1.27, price: {amount: net * 1.27, currency: 'HUF'}, match: match.classify({name, ...extra}, 'Makita DHP485Z').match, ...extra});
    const groups = match.compare(
      [
        offer('emag', 'Makita DHP485Z ütvefúró', 33900, {brand: 'Makita', mpn: 'DHP485Z'}),
        offer('szerszam', 'Makita DHP485Z akkus ütvefúró-csavarozó', 31500, {brand: 'Makita', mpn: 'DHP485Z'}),
        offer('szerszam', 'Makita DHP485RTJ ütvefúró szett', 98000, {brand: 'Makita', mpn: 'DHP485RTJ'}),
      ],
      'Makita DHP485Z',
      'net',
    );
    expect(groups[0]).toMatchObject({match: 'exact', vendors: 2, cheapest: {vendorId: 'szerszam', value: 31500}, spread: {low: 31500, high: 33900}});
    expect(groups[1]).toMatchObject({match: 'variant', vendors: 1});
  });
});
