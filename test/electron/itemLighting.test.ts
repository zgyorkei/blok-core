/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// BLOK.LIGHTS.SPECS: the lighting data a lamp keeps from its product page. What the page said is read by
// electron/scraper/lighting.cjs (tested in lightingSpecs.test.ts); here it is checked and shaped for the item,
// kept for a lamp only, stored and read back with the same checks, shown as rows (a figure the page did not
// give is "not given", never a guess), and read again without touching anything else on the item.
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {describe, expect, it} from 'vitest';
import {itemFromCollected, reviveItems} from '../../src/ui/hooks/useItems';
import type {CollectedProduct, Item, ItemLighting} from '../../src/types/items';
import {isLight, registerCatalogue} from '../../src/data/itemCategories';
import {
  hasLightingValues,
  lightingFromCollected,
  lightingRows,
  MANUAL_SOURCE,
  nextUnreadLightUrl,
  parseLighting,
  rereadLighting,
  withLighting,
} from '../../src/data/itemLighting';

const require = createRequire(import.meta.url);
const {extractFromHarvest} = require('../../electron/scraper/extract.cjs') as typeof import('../../electron/scraper/extract.cjs');

const READ_AT = '2026-12-08T10:00:00.000Z';
const LATER = '2026-12-09T09:30:00.000Z';

const lumen = (value: number, source = 'row: Luminous flux') => ({value, source});

function collectedPage(name: string, url: string, lighting?: CollectedProduct['lighting'], dimensions: CollectedProduct['dimensions'] = {width: 0.36, depth: 0.36, height: 0.1}): CollectedProduct {
  return {
    url,
    finalUrl: url,
    name,
    price: {amount: 4990, currency: 'HUF'},
    dimensions,
    dimensionEvidence: {},
    dimensionConfidence: 'high',
    imageUrl: null,
    imageFile: null,
    description: null,
    ...(lighting ? {lighting} : {}),
    sources: {},
    collectedAt: READ_AT,
    browserChannel: null,
  } as unknown as CollectedProduct;
}

describe('parseLighting', () => {
  it('is undefined for what is not an object: nothing was ever read', () => {
    for (const raw of [undefined, null, 'light', 5, true, []]) expect(parseLighting(raw)).toBeUndefined();
  });

  it('is an object with no fields for a page that was read and gave nothing', () => {
    expect(parseLighting({})).toEqual({});
    expect(parseLighting({readAt: READ_AT})).toEqual({readAt: READ_AT});
  });

  it('keeps every well formed field, with its source', () => {
    const raw = {
      lumen: {value: 1600, source: 'row: fényáram'},
      kelvin: {value: 2700, source: 'row: színhőmérséklet'},
      watt: {value: 16.5, source: 'row: Power'},
      dimmable: {value: true, source: 'feature: "dimming"'},
      smart: {value: false, source: 'row: Smart'},
      lightSources: {value: 3, source: 'row: Number of light sources'},
      distribution: {value: 'up-down', source: 'description: "up and down"'},
      beamAngle: {value: 36, source: 'row: Beam angle'},
      readAt: READ_AT,
    };
    expect(parseLighting(raw)).toEqual(raw);
  });

  it('drops a field with no source, an empty source, or a value of the wrong kind, and keeps the rest', () => {
    const parsed = parseLighting({
      lumen: {value: 1600},
      kelvin: {value: 2700, source: '   '},
      watt: {value: '16 W', source: 'row: Power'},
      dimmable: {value: 'yes', source: 'row: Dimmable'},
      smart: {value: true, source: 'row: Smart'},
      distribution: {value: 'sideways', source: 'description'},
      beamAngle: 'wide',
    });
    expect(parsed).toEqual({smart: {value: true, source: 'row: Smart'}});
  });

  it('drops a figure out of the span a real one has (a typo of the page is not kept)', () => {
    const parsed = parseLighting({
      lumen: {value: 0, source: 'a'},
      kelvin: {value: 500, source: 'a'},
      watt: {value: 0, source: 'a'},
      lightSources: {value: 5000, source: 'a'},
      beamAngle: {value: 400, source: 'a'},
    });
    expect(parsed).toEqual({});
    expect(parseLighting({lumen: {value: Number.NaN, source: 'a'}, watt: {value: Infinity, source: 'a'}})).toEqual({});
  });

  it('keeps a high end only when it is above the value and in range', () => {
    expect(parseLighting({lumen: {value: 800, max: 1000, source: 'a'}})?.lumen).toEqual({value: 800, max: 1000, source: 'a'});
    expect(parseLighting({lumen: {value: 800, max: 500, source: 'a'}})?.lumen).toEqual({value: 800, source: 'a'});
    expect(parseLighting({lumen: {value: 800, max: 5_000_000, source: 'a'}})?.lumen).toEqual({value: 800, source: 'a'});
  });

  it('trims a source and cuts a very long one; cuts a read time', () => {
    const parsed = parseLighting({lumen: {value: 100, source: `  ${'x'.repeat(300)}  `}, readAt: 'y'.repeat(100)});
    expect(parsed?.lumen?.source).toHaveLength(200);
    expect(parsed?.readAt).toHaveLength(40);
  });

  it('ignores a field it does not know', () => {
    expect(parseLighting({colour: {value: 'red', source: 'a'}, lumen: {value: 100, source: 'a'}})).toEqual({lumen: {value: 100, source: 'a'}});
  });
});

describe('lightingFromCollected', () => {
  it('stamps the reading with when it was read', () => {
    expect(lightingFromCollected({lumen: lumen(1600), kelvin: null}, READ_AT)).toEqual({lumen: lumen(1600), readAt: READ_AT});
  });

  it('is an empty reading, still stamped, for a page that gave nothing', () => {
    expect(lightingFromCollected({lumen: null, kelvin: null, watt: null}, READ_AT)).toEqual({readAt: READ_AT});
  });

  it('is undefined when the reader gave no lighting at all, so the lamp is read again later', () => {
    expect(lightingFromCollected(undefined, READ_AT)).toBeUndefined();
    expect(lightingFromCollected(null, READ_AT)).toBeUndefined();
  });
});

describe('rereadLighting', () => {
  it('is the fresh reading for a lamp that had none', () => {
    expect(rereadLighting(undefined, {lumen: lumen(900)}, LATER)).toEqual({lumen: lumen(900), readAt: LATER});
  });

  it('is undefined when the new reading carries no lighting, so what is there stays', () => {
    expect(rereadLighting({lumen: lumen(900), readAt: READ_AT}, undefined, LATER)).toBeUndefined();
  });

  it('replaces what the page gave before, and drops a value the page no longer gives', () => {
    const before: ItemLighting = {lumen: lumen(900), kelvin: {value: 2700, source: 'row: x'}, readAt: READ_AT};
    expect(rereadLighting(before, {lumen: lumen(1100), watt: {value: 9, source: 'row: Power'}}, LATER)).toEqual({
      lumen: lumen(1100),
      watt: {value: 9, source: 'row: Power'},
      readAt: LATER,
    });
  });

  it('keeps a value the user typed in, whatever the page now says', () => {
    const typed = {value: 950, source: MANUAL_SOURCE};
    const before: ItemLighting = {lumen: typed, dimmable: {value: true, source: MANUAL_SOURCE}, kelvin: {value: 2700, source: 'row: x'}, readAt: READ_AT};
    const after = rereadLighting(before, {lumen: lumen(1100), dimmable: {value: false, source: 'row: Dimmable'}}, LATER);
    expect(after?.lumen).toEqual(typed);
    expect(after?.dimmable).toEqual({value: true, source: MANUAL_SOURCE});
    expect(after?.kelvin).toBeUndefined();
    expect(after?.readAt).toBe(LATER);
  });
});

describe('withLighting: a page read again changes the lighting and nothing else', () => {
  const URL_A = 'https://shop.example/p/kabomba';
  const URL_B = 'https://shop.example/p/other';
  interface Piece {
    id: string;
    url: string;
    category: Item['category'];
    name: string;
    price?: {amount: number; currency: string};
    placement?: {x: number; y: number; rotation: number};
    notes?: string;
    lighting?: ItemLighting;
  }
  const lampA: Piece = {id: 'a', url: URL_A, category: 'lamp', name: 'KABOMBA', price: {amount: 4990, currency: 'HUF'}, placement: {x: 1, y: 2, rotation: 90}, notes: 'over the table'};
  const lampB: Piece = {id: 'b', url: URL_B, category: 'lamp', name: 'Other', lighting: {lumen: lumen(500), readAt: READ_AT}};
  const shelfA: Piece = {id: 'c', url: URL_A, category: 'generic', name: 'Not a light'};

  it('sets the lighting of the lamp with that page, and leaves every other item the very same object', () => {
    const items = [lampA, lampB, shelfA];
    const result = withLighting(items, URL_A, {lumen: lumen(1600), watt: {value: 21, source: 'row: Power'}}, LATER);
    expect(result[0]).toEqual({...lampA, lighting: {lumen: lumen(1600), watt: {value: 21, source: 'row: Power'}, readAt: LATER}});
    expect(result[1]).toBe(lampB);
    expect(result[2]).toBe(shelfA);
  });

  it('keeps the size, price, place, notes and name of the lamp as they were', () => {
    const [after] = withLighting([lampA], URL_A, {lumen: lumen(1600)}, LATER);
    const {lighting, ...rest} = after;
    expect(lighting).toBeDefined();
    expect(rest).toEqual(lampA);
  });

  it('sets it on every lamp that points at the page (copies of one lamp)', () => {
    const copy = {...lampA, id: 'a2'};
    const result = withLighting([lampA, copy], URL_A, {lumen: lumen(1600)}, LATER);
    expect(result.map((item) => item.lighting?.lumen?.value)).toEqual([1600, 1600]);
  });

  it('changes nothing when the reading carries no lighting', () => {
    const items = [lampA, lampB];
    const result = withLighting(items, URL_A, undefined, LATER);
    expect(result[0]).toBe(lampA);
    expect(result[1]).toBe(lampB);
  });

  it('marks a lamp as read, with no values, when its page gave nothing', () => {
    const [after] = withLighting([lampA], URL_A, {lumen: null, kelvin: null}, LATER);
    expect(after.lighting).toEqual({readAt: LATER});
  });
});

describe('nextUnreadLightUrl', () => {
  const lamp = (url: string, lighting?: ItemLighting) => ({url, category: 'lamp' as const, ...(lighting ? {lighting} : {})});

  it('is the page of the first lamp never read', () => {
    expect(nextUnreadLightUrl([lamp('https://a.example/1', {readAt: READ_AT}), lamp('https://a.example/2')], new Set())).toBe('https://a.example/2');
  });

  it('is null when every lamp was read, even one whose page gave nothing', () => {
    expect(nextUnreadLightUrl([lamp('https://a.example/1', {}), lamp('https://a.example/2', {lumen: lumen(1)})], new Set())).toBeNull();
  });

  it('skips what is not a lamp, a lamp with no web page, and a page already tried', () => {
    const items = [
      {url: 'https://a.example/shelf', category: 'generic' as const},
      lamp(''),
      lamp('file:///c:/lamp.html'),
      lamp('https://a.example/tried'),
      lamp('https://a.example/next'),
    ];
    expect(nextUnreadLightUrl(items, new Set(['https://a.example/tried']))).toBe('https://a.example/next');
    expect(nextUnreadLightUrl(items, new Set(['https://a.example/tried', 'https://a.example/next']))).toBeNull();
  });

  it('counts a light type an app registers (here a high bay light) as a lamp', () => {
    // The app registers its own light types (BLOK.AI: its industrial catalogue); here a sample one, as the app would.
    registerCatalogue({
      mode: 'industrial',
      categories: [{id: 'highBayLight', label: 'High-bay light', mode: 'industrial', group: 'Sample workshop', fallback: {width: 0.4, depth: 0.4, height: 0.3}, oriented: false, keywords: ['high bay']}],
      lights: ['highBayLight'],
    });
    expect(nextUnreadLightUrl([{url: 'https://a.example/hb', category: 'highBayLight'}], new Set())).toBe('https://a.example/hb');
  });
});

describe('hasLightingValues', () => {
  it('is true only when a value is there', () => {
    expect(hasLightingValues(undefined)).toBe(false);
    expect(hasLightingValues({})).toBe(false);
    expect(hasLightingValues({readAt: READ_AT})).toBe(false);
    expect(hasLightingValues({smart: {value: false, source: 'row: Smart'}})).toBe(true);
  });
});

describe('lightingRows: what the item panel shows', () => {
  it('lists all eight fields, in a fixed order, each "not given" (text null) when nothing was read', () => {
    const rows = lightingRows(undefined);
    expect(rows.map((row) => row.key)).toEqual(['lumen', 'kelvin', 'watt', 'dimmable', 'smart', 'lightSources', 'distribution', 'beamAngle']);
    expect(rows.map((row) => row.label)).toEqual(['Luminous flux', 'Colour temperature', 'Power', 'Dimmable', 'Smart', 'Light sources', 'Light thrown', 'Beam angle']);
    for (const row of rows) {
      expect(row.text).toBeNull();
      expect(row.source).toBeNull();
    }
  });

  it('shows each value with its unit and where it was read from', () => {
    const rows = lightingRows({
      lumen: {value: 1600, source: 'row: fényáram'},
      kelvin: {value: 2700, source: 'row: színhőmérséklet'},
      watt: {value: 16.5, source: 'row: Teljesítmény'},
      dimmable: {value: true, source: 'feature: "dimming"'},
      smart: {value: false, source: 'row: Smart'},
      lightSources: {value: 3, source: 'row: Number of light sources'},
      distribution: {value: 'up-down', source: 'description: "up and down"'},
      beamAngle: {value: 36, source: 'row: Beam angle'},
    });
    expect(rows.map((row) => row.text)).toEqual(['1,600 lm', '2,700 K', '16.5 W', 'Yes', 'No', '3', 'Up and down', '36°']);
    expect(rows[0].source).toBe('row: fényáram');
    expect(rows[3].source).toBe('feature: "dimming"');
  });

  it('shows a range as from and to, and a throw by its name', () => {
    const rows = lightingRows({lumen: {value: 800, max: 1000, source: 'a'}, distribution: {value: 'diffuse', source: 'b'}});
    expect(rows[0].text).toBe('800 to 1,000 lm');
    expect(rows[6].text).toBe('Diffused');
  });

  it('shows only the fields the page gave, the others "not given"', () => {
    const rows = lightingRows({lumen: lumen(1100), watt: {value: 16.5, source: 'row: Power'}, readAt: READ_AT});
    expect(rows.filter((row) => row.text === null).map((row) => row.key)).toEqual(['kelvin', 'dimmable', 'smart', 'lightSources', 'distribution', 'beamAngle']);
  });
});

describe('a lamp added from a page keeps its light', () => {
  it('keeps the lighting of a lamp, stamped with when the page was collected', () => {
    const item = itemFromCollected(collectedPage('KABOMBA LED ceiling lamp', 'https://shop.example/p/kabomba', {lumen: lumen(1600), kelvin: null}), 'domestic', []);
    expect(isLight(item.category)).toBe(true);
    expect(item.lighting).toEqual({lumen: lumen(1600), readAt: READ_AT});
  });

  it('keeps no lighting on a piece that is not a light, whatever the reader gave', () => {
    const item = itemFromCollected(
      collectedPage('KALLAX shelving unit', 'https://shop.example/p/kallax', {lumen: lumen(1600)}, {width: 0.77, depth: 0.39, height: 1.47}),
      'domestic',
      [],
    );
    expect(isLight(item.category)).toBe(false);
    expect(item.lighting).toBeUndefined();
    expect('lighting' in item).toBe(false);
  });

  it('leaves a lamp from an older reader with no lighting at all, so its page is read again', () => {
    const item = itemFromCollected(collectedPage('KABOMBA LED ceiling lamp', 'https://shop.example/p/kabomba'), 'domestic', []);
    expect(item.lighting).toBeUndefined();
  });

  it('carries what the reader gave for the saved KABOMBA page onto the item, source included', () => {
    const {url, harvest} = JSON.parse(readFileSync(new URL('./fixtures/lighting/kabomba-en.json', import.meta.url), 'utf8')) as {url: string; harvest: object};
    const found = extractFromHarvest(harvest, url) as {name: string; lighting: CollectedProduct['lighting']};
    const item = itemFromCollected(collectedPage(found.name, url, found.lighting), 'domestic', []);
    expect(item.lighting?.lumen).toEqual({value: 1600, source: 'row: Luminous flux'});
    expect(item.lighting?.kelvin).toEqual({value: 2700, source: 'row: Colour Temperature'});
    expect(item.lighting?.watt).toEqual({value: 21, source: 'row: Power'});
    expect(item.lighting?.dimmable).toBeUndefined();
    expect(item.lighting?.smart).toBeUndefined();
    expect(item.lighting?.readAt).toBe(READ_AT);
  });
});

describe('a stored lamp', () => {
  const stored = (lighting: unknown) => ({
    id: 'lamp-1',
    url: 'https://shop.example/p/kabomba',
    name: 'KABOMBA',
    category: 'lamp',
    dimensions: {width: 0.36, depth: 0.36, height: 0.1},
    placement: {x: 1, y: 1, rotation: 0},
    ...(lighting === undefined ? {} : {lighting}),
  });

  it('comes back from a file with its lighting as it was written', () => {
    const lighting: ItemLighting = {lumen: lumen(1600), smart: {value: true, source: 'feature: "Smart"'}, readAt: READ_AT};
    const [item] = reviveItems(JSON.parse(JSON.stringify([stored(lighting)])));
    expect(item.lighting).toEqual(lighting);
  });

  it('keeps the well formed fields of a half written or hand edited entry, and the item', () => {
    const [item] = reviveItems([stored({lumen: {value: 'lots', source: 'row'}, kelvin: {value: 2700, source: 'row: Colour temperature'}})]);
    expect(item.name).toBe('KABOMBA');
    expect(item.lighting).toEqual({kelvin: {value: 2700, source: 'row: Colour temperature'}});
  });

  it('has no lighting key when the file has none (it is read by itself, once), or has something that is not an object', () => {
    const [none, junk] = reviveItems([stored(undefined), stored('bright')]);
    expect('lighting' in none).toBe(false);
    expect('lighting' in junk).toBe(false);
  });

  it('keeps a read page that gave nothing as read (an empty object), not as never read', () => {
    const [item] = reviveItems([stored({readAt: READ_AT})]);
    expect(item.lighting).toEqual({readAt: READ_AT});
  });
});
