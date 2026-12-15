/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// The item list as a spreadsheet, as Hungarian Excel reads one.
import {describe, expect, it} from 'vitest';

import {APARTMENT_DATA} from './floorplanData';
import {itemListCsv, itemListFileName} from './itemListCsv';
import {Item} from '../types/items';
import {ItemSourcing} from '../types/vendors';

const room = APARTMENT_DATA.rooms[0];
const item = (id: string, groupId: string, name: string, price: number | null, extra: Partial<Item> = {}): Item => ({
  id, groupId, url: `https://shop.example/${groupId}`, name, category: 'chair',
  dimensions: {width: 0.45, depth: 0.52, height: 0.81}, dimensionsEstimated: false, dimensionConfidence: 'high',
  placement: {...room.labelPosition, rotation: 0}, price: price === null ? null : {amount: price, currency: 'HUF'},
  collectedAt: '2026-10-24T08:00:00.000Z', ...extra,
});

describe('the item list as CSV', () => {
  const items = [
    item('a', 'chair', 'Szék "Nordic"; tölgy', 12990.5),
    item('b', 'chair', 'Szék "Nordic"; tölgy', 12990.5),
    item('c', 'lamp', 'Lamp we have', 0),
    item('d', 'rug', 'Rug', null),
  ];
  const lines = itemListCsv(items).split('\r\n');

  it('has a header, a row per product in a room, and a total', () => {
    expect(lines[0]).toBe('Room code;Room;Product;Type;Quantity;Unit price;Total;Currency;Width (cm);Depth (cm);Height (cm);Link;Vendor;Part number;Net;Gross;Note');
    expect(lines).toHaveLength(1 + 3 + 1 + 1); // header, three products, the HUF total, and the final line end
    expect(lines[4]).toBe(';;Total;;4;;25981;HUF;;;;;;;;;1 without a price');
  });

  it('counts copies, totals them, and writes numbers with a decimal comma', () => {
    const chairs = lines[1].split(';');
    expect(chairs[0]).toBe(room.code);
    expect(lines[1]).toContain(';2;12990,5;25981;HUF;45;52;81;https://shop.example/chair;');
  });

  it('quotes a field holding a separator or a quote', () => {
    expect(lines[1]).toContain(';"Szék ""Nordic""; tölgy";');
  });

  it('says what is already owned, and leaves an unpriced one blank', () => {
    expect(lines[2]).toMatch(/;Lamp we have;.*;1;0;0;HUF;.*;already owned$/);
    expect(lines[3]).toMatch(/;Rug;[^;]*;1;;;;/);
  });

  it('names the file after the project, safely', () => {
    expect(itemListFileName('Harbour flat')).toBe('Harbour flat - item list.csv');
    expect(itemListFileName('Bistro: option B/2')).toBe('Bistro option B 2 - item list.csv');
    expect(itemListFileName(undefined)).toBe('Project - item list.csv');
  });
});

describe('text a spreadsheet would run as a formula (CWE-1236)', () => {
  const PRODUCT = 2;
  const UNIT_PRICE = 5;
  const TOTAL = 6;
  const LINK = 11;
  const VENDOR = 12;
  const fields = (one: Item) => itemListCsv([one]).split('\r\n')[1].split(';');
  const sourcing = (vendor: string): ItemSourcing => ({
    query: 'chair', searchedAt: '2026-10-24T08:00:00.000Z', basis: 'gross', others: [],
    chosen: {
      vendorId: 'shop', vendor, url: null, name: 'Chair', brand: null, mpn: null, gtin: null,
      availability: null, net: null, gross: null, match: 'exact', currency: 'HUF',
    },
  });

  it.each([
    ['=', '=1+1', "'=1+1"],
    ['+', '+1+1', "'+1+1"],
    ['-', '-1+1', "'-1+1"],
    ['@', '@SUM(A1)', "'@SUM(A1)"],
    ['a tab', '\t=1+1', "'\t=1+1"],
    ['a CR', '\r=1+1', `"'\r=1+1"`],
  ])('puts a single quote before a name starting with %s', (_start, name, written) => {
    expect(fields(item('x', 'x', name, 100))[PRODUCT]).toBe(written);
  });

  it('does the same for a link and a vendor', () => {
    const row = fields(item('x', 'x', 'Chair', 100, {url: '=1+1', sourcing: sourcing('@SUM(A1)')}));
    expect(row[LINK]).toBe("'=1+1");
    expect(row[VENDOR]).toBe("'@SUM(A1)");
  });

  it('leaves an ordinary value as it is', () => {
    const row = fields(item('x', 'x', 'Oak chair - set of 2 = 2+1 @ home', 100, {sourcing: sourcing('Shop Ltd')}));
    expect(row[PRODUCT]).toBe('Oak chair - set of 2 = 2+1 @ home');
    expect(row[LINK]).toBe('https://shop.example/x');
    expect(row[VENDOR]).toBe('Shop Ltd');
  });

  it('keeps a negative amount a number', () => {
    const row = fields(item('x', 'x', 'Discount', -500));
    expect(row[UNIT_PRICE]).toBe('-500');
    expect(row[TOTAL]).toBe('-500');
  });
});
