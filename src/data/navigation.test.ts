/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// The walkthrough's movement rules, on the plan the app ships (the sample
// flat): every room can be reached on foot, and walls still stop you. See
// docs/views.md, Walkthrough.
import {describe, expect, it} from 'vitest';

import {APARTMENT_DATA} from './floorplanData';
import {canMove, inDoorway, isInsideApartment, isPassable, isStandable, reachableRooms} from './navigation';
import {Opening, Point2D, RoomData} from '../types/floorplan';

function centre(room: RoomData): Point2D {
  const xs = room.polygon.map((p) => p.x);
  const ys = room.polygon.map((p) => p.y);
  return {x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2};
}

function middle(a: Point2D, b: Point2D): Point2D {
  return {x: (a.x + b.x) / 2, y: (a.y + b.y) / 2};
}

/** Two points either side of a segment's middle, `offset` metres off it. */
function across(a: Point2D, b: Point2D, offset: number): [Point2D, Point2D] {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const nx = -(b.y - a.y) / length;
  const ny = (b.x - a.x) / length;
  const m = middle(a, b);
  return [
    {x: m.x + nx * offset, y: m.y + ny * offset},
    {x: m.x - nx * offset, y: m.y - ny * offset},
  ];
}

function distanceToOpening(point: Point2D, opening: Opening): number {
  return Math.hypot(point.x - middle(opening.start, opening.end).x, point.y - middle(opening.start, opening.end).y);
}

const living = APARTMENT_DATA.rooms.find((room) => /living/i.test(room.name));

describe('walking through the flat', () => {
  it('ships a plan with a living room to start in', () => {
    expect(living).toBeDefined();
    expect(isInsideApartment(centre(living!))).toBe(true);
  });

  it('reaches every room on foot from the living room', () => {
    const reached = reachableRooms(centre(living!));
    const all = APARTMENT_DATA.rooms.map((room) => room.id).sort();
    expect([...reached].sort()).toEqual(all);
    // The sample flat's seven: hall, two bedrooms, bathroom, kitchen, living room and balcony.
    expect(all).toHaveLength(7);
  });

  it('does not let you walk through a wall', () => {
    const passable = APARTMENT_DATA.openings.filter(isPassable);
    // Walls with a room on both sides, nowhere near anything to walk through.
    const solid = APARTMENT_DATA.walls
      .map((wall) => across(wall.start, wall.end, 0.3))
      .filter(([a, b]) => isInsideApartment(a) && isInsideApartment(b))
      .filter(([a]) => passable.every((opening) => distanceToOpening(a, opening) > 1.2));
    expect(solid.length).toBeGreaterThan(0);
    for (const [a, b] of solid) expect(canMove(a, b)).toBe(false);
  });

  it('lets you through every door and terrace door', () => {
    const passable = APARTMENT_DATA.openings.filter(isPassable);
    expect(passable.some((opening) => opening.type === 'window')).toBe(true);
    for (const opening of passable) {
      const [a, b] = across(opening.start, opening.end, 0.3);
      if (!isStandable(a) || !isStandable(b)) continue;
      expect(canMove(a, b)).toBe(true);
    }
  });

  it('lets you stand in a doorway, whose wall is in neither room', () => {
    const door = APARTMENT_DATA.openings.find((opening) => opening.type === 'door')!;
    const threshold = middle(door.start, door.end);
    expect(inDoorway(threshold)).toBe(true);
    expect(isStandable(threshold)).toBe(true);
  });

  it('takes full-height glazing as a terrace door, and a window with a sill as a window', () => {
    const glazing = {type: 'window', sillHeight: 0, height: 2.25} as Opening;
    const window = {type: 'window', sillHeight: 0.9, height: 1.5} as Opening;
    expect(isPassable(glazing)).toBe(true);
    expect(isPassable(window)).toBe(false);
  });
});
