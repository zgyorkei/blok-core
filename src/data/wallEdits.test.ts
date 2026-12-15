/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Changing a plan's walls once it is in use (wallEdits.ts): a piece of the
// drawing's gives up its outline when one of its segments changes, ends land
// on other walls, and the changes are counted against the drawing's walls.
import {describe, expect, it} from 'vitest';

import {WallSegment} from '../types/floorplan';
import {addWall, changeWall, movedWall, newWall, removeWall, retypeWall, snapEnd, wallChanges, withWalls} from './wallEdits';

const outline = [
  {x: 0, y: -0.1},
  {x: 3, y: -0.1},
  {x: 3, y: 2},
  {x: 0, y: 2},
];
const WALLS: WallSegment[] = [
  {id: 'w01a', start: {x: 0, y: 0}, end: {x: 3, y: 0}, thickness: 0.2, type: 'party_wall', isLoadBearing: true, material: 'masonry', piece: 'p01', outline},
  {id: 'w01b', start: {x: 3, y: 0}, end: {x: 3, y: 2}, thickness: 0.2, type: 'party_wall', isLoadBearing: true, material: 'masonry', piece: 'p01'},
  {id: 'w02', start: {x: 1, y: 0}, end: {x: 1, y: 1.5}, thickness: 0.1, type: 'interior_partition', isLoadBearing: false, material: 'partition', piece: 'p02', outline},
  {id: 'w03', start: {x: 5, y: -0.2}, end: {x: 5, y: -0.34}, thickness: 0.14, type: 'interior_partition', isLoadBearing: false},
];

describe('changing a wall', () => {
  it('gives up the outline of its whole piece, so every segment is drawn from its line', () => {
    const next = changeWall(WALLS, 'w01b', {thickness: 0.3});
    expect(next.find((w) => w.id === 'w01b')?.thickness).toBe(0.3);
    expect(next.find((w) => w.id === 'w01a')).not.toHaveProperty('outline');
    expect(next.find((w) => w.id === 'w01a')).not.toHaveProperty('piece');
    // Another piece keeps its own.
    expect(next.find((w) => w.id === 'w02')?.outline).toEqual(outline);
  });

  it('keeps a thickness between 3 cm and a metre', () => {
    expect(changeWall(WALLS, 'w02', {thickness: 0}).find((w) => w.id === 'w02')?.thickness).toBe(0.03);
    expect(changeWall(WALLS, 'w02', {thickness: 4}).find((w) => w.id === 'w02')?.thickness).toBe(1);
  });

  it('turned into another kind, takes that kind’s material and bearing', () => {
    const exterior = retypeWall(WALLS, 'w02', 'exterior').find((w) => w.id === 'w02')!;
    expect([exterior.type, exterior.material, exterior.isLoadBearing, exterior.thickness]).toEqual(['exterior', 'masonry', true, 0.1]);
    const edge = retypeWall(WALLS, 'w02', 'balcony_parapet').find((w) => w.id === 'w02')!;
    expect(edge).not.toHaveProperty('material');
  });

  it('taken out, leaves the rest of its piece drawn from lines', () => {
    const next = removeWall(WALLS, 'w01a');
    expect(next.map((w) => w.id)).toEqual(['w01b', 'w02', 'w03']);
    expect(next.find((w) => w.id === 'w01b')).not.toHaveProperty('piece');
  });

  it('added, gets an id of its own and its kind’s thickness', () => {
    const wall = newWall(WALLS, {x: 0, y: 1}, {x: 2, y: 1});
    expect([wall.id, wall.thickness, wall.type, wall.isLoadBearing]).toEqual(['e1', 0.1, 'interior_partition', false]);
    const more = addWall(WALLS, wall);
    expect(newWall(more, {x: 0, y: 0}, {x: 1, y: 0}, 'exterior').id).toBe('e2');
  });

  it('moved whole, keeps its length and lands on the grid', () => {
    expect(movedWall(WALLS[2], 0.123, 0.456, 0.01)).toEqual({start: {x: 1.12, y: 0.46}, end: {x: 1.12, y: 1.96}});
  });
});

describe('snapEnd', () => {
  const reach = 0.1;
  it('lands on another wall’s end within reach, else on its line, else on the grid', () => {
    expect(snapEnd({x: 2.95, y: 0.04}, WALLS, {exclude: 'w02', reach, grid: 0.01})).toEqual({point: {x: 3, y: 0}, snapped: 'end'});
    expect(snapEnd({x: 2, y: 0.06}, WALLS, {exclude: 'w02', reach, grid: 0.01})).toEqual({point: {x: 2, y: 0}, snapped: 'line'});
    expect(snapEnd({x: 2.004, y: 0.8}, WALLS, {exclude: 'w02', reach, grid: 0.01})).toEqual({point: {x: 2, y: 0.8}, snapped: 'grid'});
  });

  it('with Shift, keeps to 15° steps from the other end', () => {
    const {point} = snapEnd({x: 2.0, y: 0.1}, [], {reach, grid: 0.01, from: {x: 0, y: 0}, along: true});
    expect(point.y).toBeCloseTo(0, 3);
  });
});

describe('wallChanges and withWalls', () => {
  it('counts what differs from the drawing’s walls', () => {
    let walls = removeWall(WALLS, 'w03');
    walls = changeWall(walls, 'w02', {end: {x: 1, y: 2}});
    walls = addWall(walls, newWall(walls, {x: 0, y: 1}, {x: 1, y: 1}));
    expect(wallChanges(WALLS, walls)).toEqual({changed: 1, added: 1, removed: 1});
    expect(wallChanges(WALLS, null)).toEqual({changed: 0, added: 0, removed: 0});
  });

  it('puts the changed walls in a new plan, or keeps the plan as it is', () => {
    const plan = {walls: WALLS} as Parameters<typeof withWalls>[0];
    expect(withWalls(plan, null)).toBe(plan);
    const next = withWalls(plan, WALLS.slice(1));
    expect(next).not.toBe(plan);
    expect(next.walls).toHaveLength(3);
  });
});
