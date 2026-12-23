/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// BLOK's built-in models (BLOK.MODELS.AVENT): every entry's GLB is there, small, loads, and measures the size
// its maker states; a piece that is one is drawn by it in the views, fitted to its own measured size, and a
// baby appliance's type has a shape of its own for the Shapes display.
import {readFileSync, statSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {describe, expect, it, vi} from 'vitest';

import {BRAND_MODELS} from '../data/brandModels';
import {Item} from '../types/items';
import {brandModelUrl, finishTag, withFinish} from './brandModels';
import {buildItemObject, builtInModelUrl} from './itemObject';
import {formOf, shapeOf} from './itemShapes';

/** The views' loader reads the file the address names, as the page would fetch it. */
vi.stubGlobal('fetch', async (input: string | Request) => new Response(readFileSync(fileURLToPath(typeof input === 'string' ? input : input.url))));
/** Node has no ProgressEvent, which three's FileLoader raises as the body streams in. */
vi.stubGlobal('ProgressEvent', class extends Event {});

const fileOf = (id: string) => fileURLToPath(brandModelUrl({id})!);

async function parse(path: string): Promise<THREE.Object3D> {
  const bytes = readFileSync(path);
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const gltf = await new GLTFLoader().parseAsync(buffer, '');
  return gltf.scene;
}

const sizeOf = (object: THREE.Object3D) => new THREE.Box3().setFromObject(object).getSize(new THREE.Vector3());

const piece = (patch: Partial<Item>): Item => ({
  id: 'p', groupId: 'p', url: '', name: '', category: 'generic', dimensions: {width: 0.3, depth: 0.2, height: 0.4},
  dimensionsEstimated: false, dimensionConfidence: 'high', placement: {x: 0, y: 0, rotation: 0}, collectedAt: '2026-12-23T00:00:00Z',
  ...patch,
});

describe('the built-in models’ files', () => {
  it.each(BRAND_MODELS.map((model) => [model.id, model] as const))('%s is there, well under 1 MB, loads, and is the size its maker states', async (id, model) => {
    expect(brandModelUrl(model)).toBeTruthy();
    const path = fileOf(id);
    expect(statSync(path).size).toBeLessThan(300_000);
    const scene = await parse(path);
    let meshes = 0;
    scene.traverse((node) => {
      if ((node as THREE.Mesh).isMesh) meshes++;
    });
    expect(meshes).toBeGreaterThan(3);
    // glTF's x, y, z: its width, its height, its depth; standing on the ground, centred.
    const bounds = new THREE.Box3().setFromObject(scene);
    const size = bounds.getSize(new THREE.Vector3());
    expect(size.x).toBeCloseTo(model.size.width, 3);
    expect(size.y).toBeCloseTo(model.size.height, 3);
    expect(size.z).toBeCloseTo(model.size.depth, 3);
    expect(bounds.min.y).toBeCloseTo(0, 3);
    expect((bounds.min.x + bounds.max.x) / 2).toBeCloseTo(0, 3);
  });
});

describe('a piece BLOK has a built-in model of', () => {
  it('is drawn by it in the 3D views, fitted to its own measured size, with no media folder and no model of its own', async () => {
    const steriliser = piece({name: 'Philips Avent SCF293/01 Premium steriliser and dryer', category: 'bottleSteriliser', dimensions: {width: 0.32, depth: 0.2, height: 0.4}});
    expect(builtInModelUrl(steriliser)).toBe(brandModelUrl({id: 'avent-scf293'}));
    const drawn = await new Promise<THREE.Group>((resolve) => {
      const built: THREE.Group = buildItemObject(steriliser, {track: (thing) => thing}, () => resolve(built));
    });
    const size = sizeOf(drawn);
    expect(size.x).toBeCloseTo(0.32, 3);
    expect(size.y).toBeCloseTo(0.4, 3);
    expect(size.z).toBeCloseTo(0.2, 3);
    // Drawn as BLOK draws a model: flat colours and a fine dark line where its faces meet.
    let lines = 0;
    drawn.traverse((node) => {
      if ((node as THREE.LineSegments).isLineSegments) lines++;
    });
    expect(lines).toBeGreaterThan(3);
  });

  it('is drawn by its shape when the built-in model is switched off, in the Shapes display, or for an unknown product', () => {
    expect(builtInModelUrl(piece({name: 'Philips Avent SCF293/01', builtInModelOff: true}))).toBeNull();
    expect(builtInModelUrl(piece({name: 'Tommee Tippee steriliser'}))).toBeNull();
  });
});

describe('the baby appliances’ shapes', () => {
  const inside = (item: Item) =>
    shapeOf(item).every((part) => {
      if (part.kind === 'tube') return part.path!.every(([x, y, z]) => Math.abs(x) <= item.dimensions.width / 2 + 0.01 && y <= item.dimensions.height! && Math.abs(z) <= item.dimensions.depth / 2 + 0.01);
      const [w, h] = part.size;
      return part.at[1] + h / 2 <= item.dimensions.height! + 1e-6 && Math.abs(part.at[0]) + w / 2 <= item.dimensions.width / 2 + 1e-6;
    });

  it('draws each in a form of its own, inside its measured size', () => {
    for (const [category, form] of [['bottleSteriliser', 'steriliser'], ['bottleWarmer', 'warmer'], ['babyFoodMaker', 'foodMaker']] as const) {
      expect(formOf(category)).toBe(form);
      const item = piece({category, dimensions: {width: 0.25, depth: 0.19, height: 0.37}});
      expect(shapeOf(item).length).toBeGreaterThan(3);
      expect(inside(item)).toBe(true);
    }
  });

  it('gives a steriliser and a food maker a knob on the front, a warmer its opening on top, a food maker its clear jug', () => {
    const knobAtFront = (category: Item['category']) => shapeOf(piece({category})).some((part) => part.tilt && part.at[2] > 0.08);
    expect(knobAtFront('bottleSteriliser')).toBe(true);
    expect(knobAtFront('babyFoodMaker')).toBe(true);
    const warmer = piece({category: 'bottleWarmer', dimensions: {width: 0.16, depth: 0.15, height: 0.14}});
    const top = Math.max(...shapeOf(warmer).map((part) => part.at[1] + part.size[1] / 2));
    expect(shapeOf(warmer).some((part) => part.role === 'dark' && part.at[1] + part.size[1] / 2 >= top - 1e-6)).toBe(true);
    expect(shapeOf(piece({category: 'babyFoodMaker'})).some((part) => part.role === 'glass')).toBe(true);
  });
});

// A Nespresso body sold in several colours (BLOK.MODELS.NESPRESSO): its file's material named "body" is drawn in the
// colour the piece names, on its own copy, in the views and in the file a Blender job carries.
describe('a built-in model in the colour its piece is sold in', () => {
  const drawnOf = (item: Item) =>
    new Promise<THREE.Group>((resolve) => {
      const built: THREE.Group = buildItemObject(item, {track: (thing) => thing}, () => resolve(built));
    });
  const bodyColours = (object: THREE.Object3D) => {
    const colours = new Set<string>();
    object.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (!mesh.isMesh || (node as THREE.LineSegments).isLineSegments) return;
      for (const material of [mesh.material].flat() as THREE.MeshStandardMaterial[]) if (material.name === 'body') colours.add(`#${material.color.getHexString(THREE.SRGBColorSpace)}`);
    });
    return [...colours];
  };

  it('draws its body in that colour, and another piece of the same model in its own', async () => {
    const pink = await drawnOf(piece({name: 'Nespresso Vertuo Pop, Candy Pink', dimensions: {width: 0.136, depth: 0.426, height: 0.25}}));
    const plain = await drawnOf(piece({name: 'Nespresso Vertuo Pop', dimensions: {width: 0.136, depth: 0.426, height: 0.25}}));
    expect(bodyColours(pink)).toEqual(['#e7abb7']);
    expect(bodyColours(plain)).toEqual(['#0e0e10']);
  });

  it('writes the colour into the file a Blender job carries, the rest of it as it was', async () => {
    const bytes = new Uint8Array(readFileSync(fileOf('nespresso-vertuo-next')));
    const painted = withFinish(bytes, {body: '#ffffff'});
    expect(new DataView(painted.buffer).getUint32(8, true)).toBe(painted.length);
    const scene = (await new GLTFLoader().parseAsync(painted.buffer.slice(0) as ArrayBuffer, '')).scene;
    expect(bodyColours(scene)).toEqual(['#ffffff']);
    expect(sizeOf(scene).y).toBeCloseTo(0.314, 3);
    expect(withFinish(new Uint8Array(readFileSync(fileOf('avent-scf293'))), {body: '#ffffff'}).length).toBe(readFileSync(fileOf('avent-scf293')).length);
    expect(finishTag({name: 'Brushed Stainless Steel'})).toBe('brushed-stainless-steel');
  });
});

describe('the coffee machine’s and the milk frother’s shapes', () => {
  it('draws each in a form of its own, inside its measured size', () => {
    for (const [category, form] of [['coffeeMachine', 'coffeeMachine'], ['milkFrother', 'frother']] as const) {
      expect(formOf(category)).toBe(form);
      const item = piece({category, dimensions: {width: 0.15, depth: 0.4, height: 0.3}});
      expect(shapeOf(item).length).toBeGreaterThan(2);
      for (const part of shapeOf(item)) {
        const [w, h, d] = part.size;
        expect(part.at[1] + h / 2).toBeLessThanOrEqual(0.3 + 1e-6);
        expect(Math.abs(part.at[0]) + w / 2).toBeLessThanOrEqual(0.075 + 1e-6);
        expect(Math.abs(part.at[2]) + d / 2).toBeLessThanOrEqual(0.2 + 1e-6);
      }
    }
  });

  it('gives a coffee machine its clear water tank at the back and its drip tray in front', () => {
    const parts = shapeOf(piece({category: 'coffeeMachine', dimensions: {width: 0.15, depth: 0.4, height: 0.3}}));
    expect(parts.some((part) => part.role === 'glass' && part.at[2] < -0.1)).toBe(true);
    expect(parts.some((part) => part.role === 'accent' && part.at[2] > 0.1 && part.at[1] < 0.03)).toBe(true);
  });
});
