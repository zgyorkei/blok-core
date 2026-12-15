/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Typing a price (itemGrouping.ts): as people write them and shops show them,
// with a currency, thousands grouped by spaces, dots or commas, 0 for
// something already owned; and what a typed price changes.
import {describe, expect, it} from 'vitest';

import {parsePrice, typedPrice} from './itemGrouping';

describe('parsePrice', () => {
  it.each([
    ['150000', 150000],
    ['150 000', 150000],
    ['150 000 Ft', 150000],
    ['150 000 HUF', 150000],
    ['HUF 24990', 24990],
    ['149.990', 149990],
    ['149.990 Ft', 149990],
    ['1.299.990', 1299990],
    ['150 000,-', 150000],
    ['12,50', 12.5],
    ['12.50', 12.5],
    ['€12.50', 12.5],
    ['24,5 EUR', 24.5],
    ['1.299,50', 1299.5],
    ['1,299.50', 1299.5],
    ['0', 0],
    ['0 Ft', 0],
  ])('reads "%s" as %s', (text, amount) => {
    expect(parsePrice(text)).toBe(amount);
  });

  it('reads an empty field as no price, and what is no price at all as nothing', () => {
    expect(parsePrice('')).toBeNull();
    expect(parsePrice('  ')).toBeNull();
    for (const text of ['abc', '-5', '12,50,30', '1.2.3', 'Ft']) expect(parsePrice(text), text).toBeUndefined();
  });
});

describe('typedPrice', () => {
  const stored = {amount: 189900, currency: 'HUF'};
  it('sets a new price in the stored currency, 0 included, and clears it when empty', () => {
    expect(typedPrice(stored, '150 000 Ft', 'HUF')).toEqual({amount: 150000, currency: 'HUF'});
    expect(typedPrice(stored, '0', 'HUF')).toEqual({amount: 0, currency: 'HUF'});
    expect(typedPrice(stored, '', 'HUF')).toBeNull();
    expect(typedPrice(null, '12 990', 'HUF')).toEqual({amount: 12990, currency: 'HUF'});
  });

  it('changes nothing for the same figure or for text that is no price', () => {
    expect(typedPrice(stored, '189 900', 'HUF')).toBeUndefined();
    expect(typedPrice(stored, 'cheap', 'HUF')).toBeUndefined();
  });
});
