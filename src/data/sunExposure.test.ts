/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Which way a pot looks out (sunExposure.ts openTo): the nearest side of an
// L-shaped terrace round the corner of a flat, to sixteen points, its short
// end pieces against the building left out. The plan's top faces 289°, as a
// drawing's north arrow can have it.
import {describe, expect, it} from 'vitest';

import {compassOf, openSides, openTo} from './sunExposure';
import {ParapetSegment} from './terrace';

function segment(id: string, start: [number, number], end: [number, number], inward: [number, number]): ParapetSegment {
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  const length = Math.hypot(dx, dy);
  return {id, start: {x: start[0], y: start[1]}, end: {x: end[0], y: end[1]}, thickness: 0.15, length, direction: {x: dx / length, y: dy / length}, inward: {x: inward[0], y: inward[1]}};
}

// The flat stands at x ≥ 0, y ≥ 0; the terrace runs along its top and down its left side.
const TERRACE = [
  segment('top', [4.6, -1.1], [-1.7, -1.1], [0, 1]),
  segment('left', [-1.7, -1.1], [-1.4, 7.1], [1, 0]),
  segment('bottom end', [-1.2, 7.1], [-0.15, 7.05], [0, -1]),
  segment('right end', [4.6, 0], [4.6, -1.1], [-1, 0]),
];
const NORTH = 289;

describe('openTo', () => {
  it('looks out over the side a pot stands along, to sixteen points', () => {
    expect(openTo({x: 2, y: -0.9}, TERRACE, NORTH)).toBe('west-north-west');
    expect(openTo({x: -1.55, y: 3}, TERRACE, NORTH)).toBe('south-south-west');
  });

  it('is not turned by the short end pieces against the building', () => {
    // 34 cm from the end piece, 56 cm from the side: still the side.
    expect(openTo({x: 4.26, y: -0.54}, TERRACE, NORTH)).toBe('west-north-west');
    expect(openTo({x: -1.0, y: 6.8}, TERRACE, NORTH)).toBe('south-south-west');
  });

  it('keeps a lone short stretch, the only edge there is', () => {
    expect(openSides([TERRACE[3]]).map((entry) => entry.id)).toEqual(['right end']);
  });
});

describe('compassOf', () => {
  it('names eight points, or sixteen', () => {
    expect(compassOf({x: 0, y: -1}, NORTH)).toBe('west');
    expect(compassOf({x: 0, y: -1}, NORTH, 16)).toBe('west-north-west');
    expect(compassOf({x: 0, y: -1}, 0, 16)).toBe('north');
  });
});
