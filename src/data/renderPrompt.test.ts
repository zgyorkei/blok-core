/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// No brand names in prompts (docs/rendering.md, Render prompts): a piece is described by
// what it looks like, never by its product name, so no brand or link reaches an
// image model, whatever the shop calls the product.
import {describe, expect, it} from 'vitest';

import {APARTMENT_DATA, DEFAULT_BALUSTRADE, isPointInPolygon} from './floorplanData';
import {DEFAULT_SURROUNDINGS} from './environments';
import {describeFixture} from './fixtures';
import {buildDollhousePrompt, buildRenderPrompts, describeAppearance, referencesToSend} from './renderPrompt';
import {Item, ItemCategory} from '../types/items';
import {RoomFlooring} from '../types/flooring';
import {Point2D, RoomData} from '../types/floorplan';

/** Brand, model and range names in the products below, and the shops' own addresses. */
const BRAND_TOKENS = [
  'ikea', 'kivik', 'hillared', 'hauga', 'kallax', 'billy', 'oxberg', 'skönabäck', 'knisa', 'malm', 'lack',
  'sony', 'playstation', 'dualsense', 'polk', 'magnifi', 'samsung', 'qled', 'philips', 'hue', 'dyson',
  'deroma', 'zylinder', 'bordato', 'grabo', 'domino', 'geberit', 'obi', 'amazon', 'maxparketta', 'pinamar', 'dobar',
];

const PRODUCTS: Array<[string, ItemCategory, [number, number, number], string]> = [
  ['KIVIK 3-seat sofa, Hillared anthracite', 'sofa', [2.28, 0.95, 0.85], 'living'],
  ['SKÖNABÄCK Kanapéágy - Knisa sötétszürke', 'sofa', [1.58, 0.75, 0.66], 'living'],
  ['HAUGA Tálalószekrény - fehér 140x46x84 cm', 'dresser', [1.4, 0.46, 0.84], 'living'],
  ['KALLAX Polcos elem - fehér 112x147 cm', 'shelf', [1.12, 0.39, 1.47], 'living'],
  ['BILLY Könyvespolc, fehér 80x28x202 cm', 'shelf', [0.8, 0.28, 2.02], 'living'],
  ['OXBERG Door, oak effect', 'generic', [0.4, 0.02, 1.92], 'living'],
  ['Samsung 55" QLED Smart TV', 'tv', [1.23, 0.06, 0.71], 'living'],
  ['Polk Magnifi Mini AX Soundbar', 'soundbar', [1.14, 0.07, 0.12], 'living'],
  ['Sony PlayStation 5 Slim', 'gameConsole', [0.36, 0.22, 0.08], 'living'],
  ['DualSense charging station', 'chargingDock', [0.16, 0.11, 0.06], 'living'],
  ['Philips Hue Go asztali lámpa', 'lamp', [0.15, 0.15, 0.15], 'bedroom'],
  ['MALM Ágykeret, fehér 160x200 cm', 'bed', [1.76, 2.09, 0.38], 'bedroom'],
  ['Dyson Purifier Cool TP07', 'airPurifier', [0.22, 0.22, 1.05], 'bedroom'],
  ['LACK Kisasztal, fekete', 'coffeeTable', [0.55, 0.55, 0.45], 'bedroom'],
  ['Deroma Zylinder Bordato virágcserép 38 cm', 'potRound', [0.38, 0.38, 0.29], 'balcony'],
  ['Pinamar függőfotel polirattanból barna-zöld', 'hangingChair', [1.03, 1.03, 2.07], 'balcony'],
  ['dobar 48100FSC Bird Feeder with Stand, Wooden Bird Feeder with Bitumen Shingle Roof, Green, 44 x 44 x 101 cm', 'birdFeeder', [0.44, 0.44, 1.01], 'balcony'],
];

const roomOf = (pattern: string) => APARTMENT_DATA.rooms.find((room) => new RegExp(pattern, 'i').test(room.name))!;

/** Points spread over a room, a step in from its edges, for its pieces to stand on. */
function spots(room: RoomData, count: number): Point2D[] {
  const xs = room.polygon.map((p) => p.x);
  const ys = room.polygon.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs) + 0.6, Math.max(...xs) - 0.6, Math.min(...ys) + 0.6, Math.max(...ys) - 0.6];
  const columns = Math.ceil(Math.sqrt(count));
  return Array.from({length: count}, (_, i) => ({
    x: x0 + ((i % columns) + 0.5) * ((x1 - x0) / columns),
    y: y0 + (Math.floor(i / columns) + 0.5) * ((y1 - y0) / Math.ceil(count / columns)),
  }));
}

function items(): Item[] {
  const byRoom = new Map<string, number>();
  for (const [, , , room] of PRODUCTS) byRoom.set(room, (byRoom.get(room) ?? 0) + 1);
  const free = new Map([...byRoom].map(([room, count]) => [room, spots(roomOf(room), count)]));
  return PRODUCTS.map(([name, category, [width, depth, height], room], i) => ({
    id: `item-${i}`,
    groupId: `item-${i}`,
    url: `https://www.ikea.com/hu/hu/p/product-${i}/`,
    name,
    category,
    dimensions: {width, depth, height},
    dimensionsEstimated: false,
    dimensionConfidence: 'high',
    imageUrl: `https://www.ikea.com/images/product-${i}.jpg`,
    imageFile: `product-${i}.jpg`,
    placement: {...free.get(room)!.shift()!, rotation: 0},
    collectedAt: '2026-10-01T09:00:00.000Z',
  }));
}

function flooring(room: RoomData): RoomFlooring {
  return {
    roomId: room.id,
    url: 'https://maxparketta.hu/grabo-domino-spc',
    name: 'Grabo Domino SPC Acoustic REED kikkes SPC padló',
    imageUrl: 'https://maxparketta.hu/image/cache/catalog/grabo-domino.jpg',
    imageFile: 'grabo-domino.jpg',
    price: {amount: 24273, currency: 'HUF'},
    priceSource: 'json-ld',
    priceCheckedAt: null,
    collectedAt: '2026-10-01T09:00:00.000Z',
  };
}

/** Every brand token found in a text, as a whole word, any case. */
function brandsIn(text: string): string[] {
  const lower = text.toLowerCase();
  return BRAND_TOKENS.filter((token) => new RegExp(`(^|[^\\p{L}])${token}([^\\p{L}]|$)`, 'u').test(lower));
}

describe('render prompts', () => {
  const placed = items();
  const flooringByRoom = Object.fromEntries(APARTMENT_DATA.rooms.map((room) => [room.id, flooring(room)]));

  // All eight views of every room, as the room visualiser makes them.
  const sets = APARTMENT_DATA.rooms.map((room) =>
    buildRenderPrompts(
      room,
      placed.filter((item) => isPointInPolygon(item.placement, room.polygon)),
      flooringByRoom[room.id],
      DEFAULT_BALUSTRADE,
      DEFAULT_SURROUNDINGS,
    ),
  );
  const views = sets.flatMap((set) => set.views);
  // The dollhouse, from four sides.
  const dollhouses = [0, 90, 180, 270].map((azimuth) =>
    buildDollhousePrompt(placed, flooringByRoom, azimuth, 45, DEFAULT_BALUSTRADE, DEFAULT_SURROUNDINGS),
  );

  it('places every product in a room', () => {
    const counted = sets.reduce((sum, set) => sum + placed.filter((item) => isPointInPolygon(item.placement, set.room.polygon)).length, 0);
    expect(counted).toBe(PRODUCTS.length);
    expect(views).toHaveLength(APARTMENT_DATA.rooms.length * 8);
  });

  it('names no brand in any view of any room', () => {
    for (const view of views) expect(brandsIn(view.prompt), `${view.headingLabel}: ${view.prompt.slice(0, 120)}`).toEqual([]);
  });

  it('names no brand in the dollhouse prompt', () => {
    for (const {prompt} of dollhouses) expect(brandsIn(prompt)).toEqual([]);
  });

  it('labels the product pictures sent with a render without their brands', () => {
    const labels = [...views.flatMap((view) => referencesToSend(view.referenceImages)), ...dollhouses.flatMap((d) => referencesToSend(d.referenceImages))]
      .map((reference) => reference.label);
    expect(labels.length).toBeGreaterThan(0);
    for (const label of labels) expect(brandsIn(label), label).toEqual([]);
  });

  it('carries no links, which would name the shop', () => {
    for (const text of [...views.map((view) => view.prompt), ...dollhouses.map((d) => d.prompt)]) {
      expect(text).not.toMatch(/https?:\/\/|www\./i);
    }
  });

  it('asks for every object generic and unbranded', () => {
    for (const view of views) expect(view.prompt).toMatch(/unbranded/i);
  });

  it('starts from the 3D render that goes with it', () => {
    for (const text of [...views.map((view) => view.prompt), ...dollhouses.map((d) => d.prompt)]) expect(text).toMatch(/^Base image: the plain 3D render/);
  });

  it('says the light, then the room, then its largest things, then the rest by them', () => {
    const furnished = views.filter((view) => /Around them:/.test(view.prompt));
    expect(furnished.length).toBeGreaterThan(0);
    for (const {prompt} of furnished) {
      const at = (pattern: RegExp) => prompt.search(pattern);
      expect(at(/^Light: /m)).toBeGreaterThan(0);
      expect(at(/^Light: /m)).toBeLessThan(at(/^The [a-z ]+: about/m));
      expect(at(/^The [a-z ]+: about/m)).toBeLessThan(at(/^The main things/m));
      expect(at(/^The main things/m)).toBeLessThan(at(/^Around them:/m));
    }
  });

  it('gives no measure finer than a centimetre, and none in decimal metres', () => {
    for (const text of [...views.map((view) => view.prompt), ...dollhouses.map((d) => d.prompt)]) {
      expect(text, text.match(/.{0,40}\d+\.\d{2}.{0,20}/)?.[0]).not.toMatch(/\d+\.\d{2}\s*m\b/);
    }
  });

  it('gives every thing in view its exact place: on the floor from the camera, its height, and in the picture', () => {
    for (const view of views.filter((entry) => /The main things/.test(entry.prompt))) {
      const exact = view.prompt.split('\nExact positions')[1];
      expect(exact, view.prompt.slice(0, 200)).toBeDefined();
      const rows = exact.split('\n').filter((row) => row.startsWith('  - The '));
      expect(rows.length).toBeGreaterThan(0);
      for (const row of rows) {
        expect(row).toMatch(/(its footprint|in the wall) \d+ to \d+ cm ahead of the camera, .*cm.*; \d+ to \d+ cm above the floor/);
        expect(row).toMatch(/in the picture (\d+% to \d+% from its left edge|at its (left|right) edge), (\d+% to \d+% from its top|at its (top|bottom) edge)\.$/);
      }
    }
  });

  it('describes what is seen through a door onto the terrace, given the rest of the flat', () => {
    const terrace = APARTMENT_DATA.rooms.find((room) => /balcony|terrace/i.test(room.englishName))!;
    const throughs = APARTMENT_DATA.rooms
      .filter((room) => room.id !== terrace.id)
      .flatMap((room) =>
        buildRenderPrompts(room, placed.filter((item) => isPointInPolygon(item.placement, room.polygon)), flooringByRoom[room.id], DEFAULT_BALUSTRADE, DEFAULT_SURROUNDINGS, undefined, placed).views,
      )
      .filter((view) => /^Seen through the .*, out on the /m.test(view.prompt));
    expect(throughs.length).toBeGreaterThan(0);
    // Each piece seen through it is measured too.
    for (const {prompt} of throughs) {
      const seen = prompt.split(/^Seen through the [^\n]*\n/m)[1].split('\n\n')[0].split('\n').length;
      expect(prompt.split('\nExact positions')[1].split('\n').filter((row) => row.startsWith('  - The ')).length).toBeGreaterThanOrEqual(seen);
    }
  });

  it('builds a description rather than stripping the name', () => {
    const sofa = placed.find((item) => item.name.startsWith('KIVIK'))!;
    expect(describeAppearance(sofa)).toBe('anthracite grey 3-seat sofa');
    // A part with no type of its own still gets a noun, not "an item".
    const door = placed.find((item) => item.name.startsWith('OXBERG'))!;
    expect(describeAppearance(door)).toMatch(/oak.*door/);
  });

  it('tells a hanging chair’s own look, drawn generic as it is in 3D, and sends its photo', () => {
    const chair = placed.find((item) => item.category === 'hangingChair')!;
    const looks = describeAppearance(chair);
    expect(looks).toMatch(/^brown and green poly-rattan \(synthetic wicker\) hanging egg chair/);
    expect(looks).toMatch(/C-shaped steel stand/);
    const sent = views.flatMap((view) => view.referenceImages).filter((reference) => reference.file === chair.imageFile);
    expect(sent.length).toBeGreaterThan(0);
  });

  it("drops a maker's name from a fitting read off the drawing", () => {
    const fixture = {
      id: 'wc', name: 'Wall-hung WC', centre: {x: 0, y: 0}, width: 0.4, depth: 0.55, height: 1,
      rotation: 0, notes: 'Geberit-style carrier with a white ceramic pan.', room: 'bathroom' as const,
    };
    expect(brandsIn(describeFixture(fixture))).toEqual([]);
  });
});
