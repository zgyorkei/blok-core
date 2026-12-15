/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// What a render prompt names is what the camera sees: an L-shaped terrace round
// a flat's corner hides the far end of its other arm behind the building.
import {afterAll, describe, expect, it} from 'vitest';

import {APARTMENT_DATA, DEFAULT_BALUSTRADE, setActivePlan} from './floorplanData';
import {DEFAULT_SURROUNDINGS} from './environments';
import {buildViewPrompt} from './renderPrompt';
import {FloorPlanModel, RoomData} from '../types/floorplan';
import {Item, ItemCategory} from '../types/items';

const original = APARTMENT_DATA;
afterAll(() => setActivePlan(original));

const room = (id: string, code: string, englishName: string, polygon: {x: number; y: number}[]): RoomData => ({
  id, code, name: englishName, englishName, floorFinish: 'tiles', polygon, calculatedArea: 20, perimeter: 20,
  labelPosition: polygon[0], color: '#888', description: '', windows: [], doors: [], features: [],
});

// The flat from (0, 0) to (5, 6); the terrace along its north side and down its west side.
const flat = room('01_living', '01', 'Living room', [{x: 0, y: 0}, {x: 5, y: 0}, {x: 5, y: 6}, {x: 0, y: 6}]);
const terrace = room('e1', 'E1', 'Terrace', [{x: -2, y: -1.5}, {x: 5, y: -1.5}, {x: 5, y: 0}, {x: 0, y: 0}, {x: 0, y: 6}, {x: -2, y: 6}]);
const plan: FloorPlanModel = {
  apartmentCode: 'TEST', unitTitle: 'Test', rooms: [flat, terrace],
  walls: [
    {id: 'north', start: {x: 0, y: 0}, end: {x: 5, y: 0}, thickness: 0.3, type: 'exterior', isLoadBearing: true},
    {id: 'west', start: {x: 0, y: 0}, end: {x: 0, y: 6}, thickness: 0.3, type: 'exterior', isLoadBearing: true},
    {id: 'east', start: {x: 5, y: 0}, end: {x: 5, y: 6}, thickness: 0.3, type: 'exterior', isLoadBearing: true},
    {id: 'south', start: {x: 0, y: 6}, end: {x: 5, y: 6}, thickness: 0.3, type: 'exterior', isLoadBearing: true},
  ],
  openings: [], appliances: [], dimensions: [],
  boundingBox: {minX: -2, maxX: 5, minY: -1.5, maxY: 6, width: 7, height: 7.5},
  ceilingHeight: 2.65, grossArea: 40, netLivingArea: 30, balconyArea: 10,
};

const item = (id: string, name: string, category: ItemCategory, x: number, y: number, size: [number, number, number]): Item => ({
  id, groupId: id, url: '', name, category, dimensions: {width: size[0], depth: size[1], height: size[2]},
  dimensionsEstimated: false, dimensionConfidence: 'high', placement: {x, y, rotation: 0}, collectedAt: '2026-10-25T08:00:00.000Z',
});

describe('what a render prompt sees', () => {
  setActivePlan(plan);
  const chair = item('chair', 'Hanging egg chair', 'hangingChair', -1, -0.75, [1, 1, 2]);
  const kennel = item('kennel', 'Dog house', 'dogHouse', -1, 5.3, [1.2, 0.8, 0.75]);
  const pot = item('pot', 'Plant pot, terracotta', 'potRound', -1, 2, [0.4, 0.4, 0.3]);

  it('leaves out what the building hides, round the terrace corner', () => {
    setActivePlan(plan);
    // At the north arm's east end, looking west past the corner: the chair is in view, the dog house down the other arm is not.
    const {prompt} = buildViewPrompt(terrace, [chair, kennel, pot], null, {x: 4.5, y: -0.75}, 250, {balustrade: DEFAULT_BALUSTRADE, surroundings: DEFAULT_SURROUNDINGS});
    expect(prompt).toMatch(/hanging egg chair/);
    expect(prompt).not.toMatch(/dog house/);
  });

  it('names it from where the camera can see it', () => {
    setActivePlan(plan);
    // Down the west arm, looking south: the dog house is in view.
    const {prompt} = buildViewPrompt(terrace, [chair, kennel, pot], null, {x: -1, y: 0}, 180, {balustrade: DEFAULT_BALUSTRADE, surroundings: DEFAULT_SURROUNDINGS});
    expect(prompt).toMatch(/dog house/);
    expect(prompt).toMatch(/plant pot/);
  });
});
