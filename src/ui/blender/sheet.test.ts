/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// A Blender still's prompt points to each piece by its number on the reference
// sheet, the numbers the scene gives Blender's index picture; the sheet finds
// each piece's pixels by them. The dollhouse's camera looks as the axonometric does.
import {afterAll, describe, expect, it} from 'vitest';

import {APARTMENT_DATA, DEFAULT_BALUSTRADE, setActivePlan} from '../../data/floorplanData';
import {DEFAULT_SURROUNDINGS} from '../../data/environments';
import {buildViewPrompt} from '../../data/renderPrompt';
import {FloorPlanModel, RoomData} from '../../types/floorplan';
import {Item, ItemCategory} from '../../types/items';
import {dollhouseCamera} from './camera';
import {piecesIn} from './sheet';
import {registerPlants} from '../../data/plantLookup';

const original = APARTMENT_DATA;
afterAll(() => setActivePlan(original));

const room = (id: string, polygon: {x: number; y: number}[]): RoomData => ({
  id, code: '01', name: 'Living room', englishName: 'Living room', floorFinish: 'tiles', polygon, calculatedArea: 20, perimeter: 20,
  labelPosition: polygon[0], color: '#888', description: '', windows: [], doors: [], features: [],
});
const living = room('01_living', [{x: 0, y: 0}, {x: 5, y: 0}, {x: 5, y: 4}, {x: 0, y: 4}]);
const plan: FloorPlanModel = {
  apartmentCode: 'TEST', unitTitle: 'Test', rooms: [living],
  walls: [
    {id: 'north', start: {x: 0, y: 0}, end: {x: 5, y: 0}, thickness: 0.2, type: 'exterior', isLoadBearing: true},
    {id: 'west', start: {x: 0, y: 0}, end: {x: 0, y: 4}, thickness: 0.2, type: 'exterior', isLoadBearing: true},
    {id: 'east', start: {x: 5, y: 0}, end: {x: 5, y: 4}, thickness: 0.2, type: 'exterior', isLoadBearing: true},
    {id: 'south', start: {x: 0, y: 4}, end: {x: 5, y: 4}, thickness: 0.2, type: 'exterior', isLoadBearing: true},
  ],
  openings: [], appliances: [], dimensions: [],
  boundingBox: {minX: 0, maxX: 5, minY: 0, maxY: 4, width: 5, height: 4},
  ceilingHeight: 2.65, grossArea: 20, netLivingArea: 20, balconyArea: 0,
};

const item = (id: string, name: string, category: ItemCategory, x: number, y: number, size: [number, number, number]): Item => ({
  id, groupId: id, url: '', name, category, dimensions: {width: size[0], depth: size[1], height: size[2]},
  dimensionsEstimated: false, dimensionConfidence: 'high', placement: {x, y, rotation: 0}, collectedAt: '2026-10-26T08:00:00.000Z',
  imageUrl: `https://shop.example/${id}.jpg`, imageFile: `${id}.jpg`,
});

describe('the reference sheet', () => {
  const sofa = item('sofa', 'Three-seat sofa, grey', 'sofa', 2.5, 0.6, [2.2, 0.9, 0.8]);
  const lamp = item('lamp', 'Floor lamp, black', 'lamp', 4.4, 0.4, [0.3, 0.3, 1.6]);
  const options = {balustrade: DEFAULT_BALUSTRADE, surroundings: DEFAULT_SURROUNDINGS};

  it('numbers every piece in the picture, the biggest first', () => {
    setActivePlan(plan);
    const view = buildViewPrompt(living, [sofa, lamp], null, {x: 2.5, y: 3.4}, 0, options);
    expect(view.sheet.map((entry) => [entry.id, entry.number])).toEqual([['sofa', 1], ['lamp', 2]]);
    // No maker's model: each has its photo beside its cut-out.
    expect(view.sheet.every((entry) => entry.photo?.file)).toBe(true);
    // Without a still, the prompt points to the product photographs.
    expect(view.prompt).toMatch(/product photograph 1/);
    expect(view.prompt).not.toMatch(/reference sheet/);
  });

  it('points to the sheet, and the Blender render as the base, for a still', () => {
    setActivePlan(plan);
    const view = buildViewPrompt(living, [sofa, lamp], null, {x: 2.5, y: 3.4}, 0, {...options, sheet: true});
    expect(view.prompt).toMatch(/piece 1 on the reference sheet/);
    expect(view.prompt).toMatch(/piece 2 on the reference sheet/);
    expect(view.prompt).toMatch(/rendered in Blender/);
    expect(view.prompt).not.toMatch(/product photograph \d/);
  });

  it('names a catalogue plant by its name and shows its own picture', () => {
    // The app's catalogue, as its registrations give it.
    registerPlants((id) => (id === 'ocimum-basilicum' ? {id, en: 'Basil', kind: 'herb', flower: null, photo: {file: 'plants/ocimum-basilicum.jpg'}} : null));
    setActivePlan(plan);
    const basil = {...item('basil', 'Bazsalikom / Basil (Ocimum basilicum)', 'plant', 1.2, 0.5, [0.3, 0.3, 0.4]), imageUrl: null, imageFile: null,
      plant: {id: 'ocimum-basilicum', hu: 'Bazsalikom', en: 'Basil', latin: 'Ocimum basilicum'}};
    const view = buildViewPrompt(living, [sofa, basil], null, {x: 2.5, y: 3.4}, 0, options);
    const entry = view.sheet.find((each) => each.id === 'basil')!;
    expect(entry.label).toBe('Basil');
    expect(entry.photoUrl).toBe('plants/ocimum-basilicum.jpg');
  });

  it('leaves the photo off a piece drawn by its maker\'s model', () => {
    setActivePlan(plan);
    const modelled = {...sofa, model: {file: 'sofa.glb', source: 'sofa.jpg', turn: 0, use: true, maker: 'shop.example', createdAt: '', style: 'product' as const}};
    const view = buildViewPrompt(living, [modelled, lamp], null, {x: 2.5, y: 3.4}, 0, options);
    expect(view.sheet.find((entry) => entry.id === 'sofa')?.photo).toBeNull();
  });

  it('finds each piece by its grey level in the index picture', () => {
    const width = 4;
    const height = 3;
    const data = new Uint8ClampedArray(width * height * 4);
    const paint = (x: number, y: number, n: number) => data.set([n, n, n, 255], (y * width + x) * 4);
    paint(1, 0, 1);
    paint(2, 1, 1);
    paint(3, 2, 2);
    const found = piecesIn({width, height, data, colorSpace: 'srgb'} as ImageData, [1, 2, 3]);
    expect(found.get(1)).toMatchObject({x0: 1, y0: 0, x1: 2, y1: 1, count: 2});
    expect(found.get(2)).toMatchObject({x0: 3, y0: 2, count: 1});
    expect(found.has(3)).toBe(false);
  });
});

describe('the dollhouse camera', () => {
  it('stands back from the flat on the axonometric\'s side and looks down at it', () => {
    setActivePlan(plan);
    // Azimuth 0 looks from the plan's south (+y) towards the north: heading 0, the camera beyond the south wall.
    const camera = dollhouseCamera(0, 45, 1.4);
    expect(camera.heading).toBe(0);
    expect(camera.pitch).toBe(45);
    expect(camera.y).toBeGreaterThan(4);
    expect(camera.x).toBeCloseTo(2.5);
    expect(camera.eye).toBeGreaterThan(10);
    expect(camera.ortho).toBeGreaterThan(5);
    // Turned a quarter, it looks from the east (+x), heading west.
    const turned = dollhouseCamera(90, 45, 1.4);
    expect(turned.heading).toBe(270);
    expect(turned.x).toBeGreaterThan(5);
  });
});
