/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Switch & check (src/data/compare.ts): two furnishings of one living room
// paired piece by piece, switched, and checked for what would not fit.
import {describe, expect, it} from 'vitest';
import {Item, ItemCategory} from '../types/items';
import {allFrom, clashes, describePush, matchItems, overlapPush, planKey, rekey, shownPieces, switchPair, takeFromB} from './compare';

const piece = (id: string, category: ItemCategory, name: string, x: number, y: number, width: number, depth: number, extra: Partial<Item> = {}): Item => ({
  id, groupId: id, name, category, url: `https://shop.example/${id}`, dimensions: {width, depth, height: 0.8},
  dimensionsEstimated: false, dimensionConfidence: 'high', price: {amount: 100000, currency: 'HUF'},
  placement: {x, y, rotation: 0}, collectedAt: '2026-10-23T00:00:00Z', ...extra,
});

// This project: a 3-seat sofa, a coffee table in front of it, a rug, a lamp, a pot with a plant in it.
const a = [
  piece('sofa', 'sofa', 'KIVIK 3-seat sofa', 2, 1, 2.28, 0.95),
  piece('table', 'coffeeTable', 'LACK coffee table', 2, 2.2, 1.18, 0.78),
  piece('rug', 'rug', 'Rug 200x300', 2, 1.8, 3, 2),
  piece('lamp', 'lamp', 'Floor lamp', 3.6, 0.8, 0.3, 0.3),
  piece('pot', 'potRound', 'Terracotta pot 38 cm', 0.4, 0.4, 0.38, 0.38, {assemblyId: 'set'}),
  piece('fern', 'plant', 'Fern', 0.4, 0.4, 0.3, 0.3, {assemblyId: 'set', attachment: {toId: 'pot', relation: 'inside'}}),
];
// The other: a deeper corner sofa a little to the right that reaches over the coffee table's place, the same rug and
// table, no lamp, an armchair, a square pot with a palm.
const b = rekey([
  piece('corner', 'sofa', 'Corner sofa', 2.2, 1.3, 2.6, 1.6),
  piece('table', 'coffeeTable', 'LACK coffee table', 2, 2.2, 1.18, 0.78),
  piece('rug', 'rug', 'Rug 200x300', 2, 1.8, 3, 2),
  piece('chair', 'armchair', 'Armchair', 3.6, 2.4, 0.8, 0.8),
  piece('pot2', 'potRect', 'Square pot 40 cm', 0.45, 0.4, 0.4, 0.4, {assemblyId: 'set2'}),
  piece('palm', 'plant', 'Palm', 0.45, 0.4, 0.35, 0.35, {assemblyId: 'set2', attachment: {toId: 'pot2', relation: 'inside'}}),
]);

describe('matchItems', () => {
  const comparison = matchItems(a, b);
  it('pairs the pieces that stand in for each other, and tells the same ones apart', () => {
    const pairs = Object.fromEntries(comparison.pairs.map((pair) => [pair.a.id, `${pair.b.id}${pair.same ? ' same' : ''}`]));
    expect(pairs).toEqual({sofa: 'b:corner', table: 'b:table same', rug: 'b:rug same', pot: 'b:pot2', fern: 'b:palm'});
    expect(comparison.onlyA.map((item) => item.id)).toEqual(['lamp']);
    expect(comparison.onlyB.map((item) => item.id)).toEqual(['b:chair']);
  });

  it('does not pair a piece across the room, or of another kind', () => {
    const far = matchItems([piece('s', 'sofa', 'Sofa', 1, 1, 2, 0.9)], [piece('s2', 'sofa', 'Sofa', 6, 4, 2, 0.9), piece('bed', 'bed', 'Bed', 1, 1, 2, 0.9)]);
    expect(far.pairs).toEqual([]);
  });
});

describe('switching', () => {
  const comparison = matchItems(a, b);
  const sofa = comparison.pairs.find((pair) => pair.a.id === 'sofa')!;
  const pot = comparison.pairs.find((pair) => pair.a.id === 'pot')!;

  it('shows this project to begin with, and the other\'s all at once', () => {
    expect(shownPieces(comparison, allFrom(comparison, 'a')).map((p) => p.item.id).sort()).toEqual(['fern', 'lamp', 'pot', 'rug', 'sofa', 'table']);
    expect(shownPieces(comparison, allFrom(comparison, 'b')).map((p) => p.item.id).sort()).toEqual(['b:chair', 'b:corner', 'b:palm', 'b:pot2', 'rug', 'table']);
  });

  it('switches what is in a pot with the pot', () => {
    const choice = switchPair(comparison, allFrom(comparison, 'a'), pot.key, 'b');
    expect(shownPieces(comparison, choice).filter((p) => p.from === 'b').map((p) => p.item.id).sort()).toEqual(['b:palm', 'b:pot2']);
  });

  it('says what would have to move for the other\'s sofa, and not for the rug under it', () => {
    const found = clashes(shownPieces(comparison, switchPair(comparison, allFrom(comparison, 'a'), sofa.key, 'b')));
    // The table, and the lamp by its corner, 5 cm in; the rug lies under it.
    expect(found.map((c) => `${c.shown.item.id} over ${c.other.item.id}`)).toEqual(['b:corner over table', 'b:corner over lamp']);
    // The corner sofa reaches 2.1 m down the plan; the table starts at 1.81 m: 29 cm down clears it.
    expect(describePush(found[0].push)).toBe('about 29 cm down on the plan');
    expect(describePush(found[1].push)).toBe('about 5 cm to the right on the plan');
  });

  it('finds no overlap between pieces that only touch', () => {
    expect(overlapPush(piece('p', 'desk', 'Desk', 0, 0, 1, 1), piece('q', 'desk', 'Desk', 1.005, 0, 1, 1))).toBeNull();
  });
});

describe('takeFromB', () => {
  it('takes the other\'s pot with its palm, in place of this pot and its fern, as pieces of this project', () => {
    const comparison = matchItems(a, b);
    let n = 0;
    const {remove, add} = takeFromB(comparison, b, [b.find((item) => item.id === 'b:pot2')!], () => `new${++n}`);
    expect(remove.sort()).toEqual(['fern', 'pot']);
    expect(add.map((item) => [item.id, item.name, item.attachment?.toId ?? null, item.assemblyId])).toEqual([
      ['new1', 'Square pot 40 cm', null, 'new3'],
      ['new2', 'Palm', 'new1', 'new3'],
    ]);
  });
});

describe('planKey', () => {
  it('is the same for the same rooms to the centimetre, in any order', () => {
    const rooms = [{id: 'r1', polygon: [{x: 0, y: 0}, {x: 4, y: 0}, {x: 4, y: 3}]}, {id: 'r2', polygon: [{x: 4, y: 0}, {x: 6, y: 0}, {x: 6, y: 3}]}];
    expect(planKey([...rooms].reverse())).toBe(planKey(rooms));
    expect(planKey([{...rooms[0], polygon: [{x: 0, y: 0}, {x: 4.1, y: 0}, {x: 4, y: 3}]}, rooms[1]])).not.toBe(planKey(rooms));
  });
});
