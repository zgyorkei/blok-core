/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// A dog house's door (itemShapes.ts), on the side of its front it is set to,
// as one faces it: left unless set, -x in the piece's own frame, where +z is
// its front; and the render prompts say the same side.
import {describe, expect, it} from 'vitest';

import {describeAppearance} from '../data/renderPrompt';
import {Item} from '../types/items';
import {shapeOf} from './itemShapes';

const house = (doorSide?: 'left' | 'right'): Item => ({
  id: 'dog', groupId: 'dog', url: '', name: 'Kutyaház', category: 'dogHouse', dimensions: {width: 1, depth: 0.75, height: 0.8},
  dimensionsEstimated: false, dimensionConfidence: 'high', placement: {x: 0, y: 0, rotation: 0}, collectedAt: '2026-10-22T00:00:00Z',
  ...(doorSide ? {doorSide} : {}),
});

/** Where the opening is across the front: the middle of the gap between the front wall's two pieces beside it. */
function opening(item: Item): number {
  const front = shapeOf(item).filter((part) => part.kind === 'box' && part.role === 'body' && part.at[2] > 0.2);
  // The lintel over the door is the one front piece that does not start at the floor.
  const lintel = front.reduce((a, b) => (b.at[1] > a.at[1] ? b : a));
  return lintel.at[0];
}

describe('a dog house’s door', () => {
  it('is on the left of the front unless set, and on the right when it is', () => {
    expect(opening(house())).toBeLessThan(0);
    expect(opening(house('left'))).toBeLessThan(0);
    expect(opening(house('right'))).toBeGreaterThan(0);
    expect(opening(house('right'))).toBeCloseTo(-opening(house('left')), 6);
  });

  it('is on that side in the render prompts too', () => {
    expect(describeAppearance(house())).toMatch(/towards its left side as one faces it/);
    expect(describeAppearance(house('right'))).toMatch(/towards its right side as one faces it/);
  });
});
