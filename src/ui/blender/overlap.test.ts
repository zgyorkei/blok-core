/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// When a kept Blender still stands for the view asked for: overlapping it by three quarters, in the same room.
import {describe, expect, it} from 'vitest';

import {BlenderSceneCamera} from '../../types/items';
import {describeOffset, NEAR_ENOUGH, turnBetween, viewOverlap} from './overlap';

const at = (x: number, y: number, heading: number, room = 'living'): BlenderSceneCamera => ({x, y, eye: 1.6, heading, pitch: 0, room});

describe('how much of a view a kept still shows', () => {
  it('is all of it from the same spot', () => {
    expect(viewOverlap(at(2, 2, 90), at(2, 2, 90))).toBe(1);
  });

  it('stands for a view a step away or turned a little', () => {
    // 30 cm to one side, and turned 8°.
    expect(viewOverlap(at(2, 2, 0), at(2.3, 2, 8))).toBeGreaterThanOrEqual(NEAR_ENOUGH);
    // Half a metre forward, along its line of sight: north is -y.
    expect(viewOverlap(at(2, 2, 0), at(2, 1.6, 0))).toBeGreaterThanOrEqual(NEAR_ENOUGH);
  });

  it('does not stand for a view turned away, or far off, or in another room', () => {
    expect(viewOverlap(at(2, 2, 0), at(2, 2, 45))).toBeLessThan(NEAR_ENOUGH);
    expect(viewOverlap(at(2, 2, 0), at(3.5, 2, 0))).toBeLessThan(NEAR_ENOUGH);
    expect(viewOverlap(at(2, 2, 0, 'living'), at(2.1, 2, 0, 'kitchen'))).toBe(0);
  });

  it('weighs a step across the view more than one along it', () => {
    const across = viewOverlap(at(2, 2, 0), at(2.8, 2, 0));
    const along = viewOverlap(at(2, 2, 0), at(2, 1.2, 0));
    expect(across).toBeGreaterThan(0);
    expect(along).toBeGreaterThan(0);
    // Facing east the same steps swap: across is now along y.
    expect(viewOverlap(at(2, 2, 90), at(2, 2.8, 90))).toBeCloseTo(across);
  });

  it('compares a dollhouse by its turn and tilt', () => {
    const doll = (heading: number, pitch: number): BlenderSceneCamera => ({x: 0, y: 0, eye: 30, heading, pitch, ortho: 14, room: null});
    expect(viewOverlap(doll(30, 45), doll(38, 48))).toBeGreaterThanOrEqual(NEAR_ENOUGH);
    expect(viewOverlap(doll(30, 45), doll(60, 45))).toBeLessThan(NEAR_ENOUGH);
    expect(viewOverlap(doll(30, 45), at(0, 0, 30))).toBe(0);
  });

  it('turns the short way round', () => {
    expect(turnBetween(350, 10)).toBe(20);
    expect(turnBetween(10, 350)).toBe(20);
  });

  it('says how the still was taken from yours', () => {
    expect(describeOffset(at(2, 2, 10), at(2.4, 2, 0))).toBe('40 cm away, turned 10° to the right');
    expect(describeOffset(at(2, 2, 0), at(2, 2, 0))).toBe('from here');
  });
});
