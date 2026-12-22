/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// BLOK.LAMPS.EXACT-LOOKS: a product page's ceiling light is built as the page's AR view fixes it to a surface, its mount
// at y = 0 and the side its light comes from on top. KABOMBA's white diffuser was drawn on top of its own black mount,
// against the ceiling, in the walkthrough, the axonometric and Blender's stills alike. These tests pin the cause fixed:
// such a model is turned over to hang, in fitModel (the views), and a model built the right way up, a designed piece's
// or one made from a photo, is not. BLOK.AI tests the scene it sends Blender the same way.
import * as THREE from 'three';
import {afterEach, describe, expect, it, vi} from 'vitest';

import {DESIGN_MAKER} from '../data/designModel';
import {Item, ItemDisplay, ModelStyle} from '../types/items';
import {buildItemObject, fitModel, ItemBuildContext, turnsOver} from './itemObject';

/** A ceiling lamp as IKEA builds one: a black mount at y = 0, its white diffuser on top of it. */
function upsideDownLamp(): THREE.Group {
  const lamp = new THREE.Group();
  const mount = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.06, 0.36), new THREE.MeshStandardMaterial({color: 0x111111}));
  mount.name = 'mount';
  mount.position.y = 0.03;
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.05, 0.34), new THREE.MeshStandardMaterial({color: 0xffffff}));
  diffuser.name = 'diffuser';
  diffuser.position.y = 0.085;
  lamp.add(mount, diffuser);
  return lamp;
}

const lamp = (patch: Partial<Item> = {}, style: ModelStyle = 'product'): Item => ({
  id: 'kabomba', groupId: 'kabomba', url: 'https://www.ikea.com/hu/hu/p/kabomba-led-es-mennyezeti-lampa-matt-fekete-60485278/',
  name: 'KABOMBA LED ceiling lamp, matt black, 36 cm', category: 'lamp', dimensions: {width: 0.36, depth: 0.36, height: 0.11},
  dimensionsEstimated: false, dimensionConfidence: 'high', placement: {x: 2, y: 2, rotation: 0}, collectedAt: '2026-12-08T00:00:00Z',
  ceilingMounted: true,
  model: {file: 'kabomba.glb', source: 'kabomba.jpg', turn: 0, use: true, maker: 'IKEA', createdAt: '2026-12-08T00:00:00Z', style},
  ...patch,
});

/** Where a named part of a fitted model is, up and down, in the piece's own frame. */
function heightOf(fitted: THREE.Object3D, name: string): number {
  fitted.updateMatrixWorld(true);
  const part = fitted.getObjectByName(name)!;
  return new THREE.Box3().setFromObject(part).getCenter(new THREE.Vector3()).y;
}

const sizeOf = (fitted: THREE.Object3D) => {
  fitted.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(fitted);
};

describe('a maker’s ceiling light, built upside down', () => {
  it('is turned over to hang: its diffuser below its mount, the side the light comes from facing the room', () => {
    const fitted = fitModel(upsideDownLamp(), lamp());
    expect(heightOf(fitted, 'diffuser')).toBeLessThan(heightOf(fitted, 'mount'));
  });

  it('still takes the piece’s size, standing on y = 0 and centred, as the shape it replaces', () => {
    const bounds = sizeOf(fitModel(upsideDownLamp(), lamp()));
    const size = bounds.getSize(new THREE.Vector3());
    expect(size.x).toBeCloseTo(0.36, 6);
    expect(size.y).toBeCloseTo(0.11, 6);
    expect(size.z).toBeCloseTo(0.36, 6);
    expect(bounds.min.y).toBeCloseTo(0, 6);
    expect(bounds.getCenter(new THREE.Vector3()).x).toBeCloseTo(0, 6);
    expect(bounds.getCenter(new THREE.Vector3()).z).toBeCloseTo(0, 6);
  });

  it('is turned over as well as laid on its side when the piece stands so, its size still the piece’s', () => {
    // A bar modelled standing, 0.1 wide and 0.6 high, for a piece 0.6 wide and 0.1 high.
    const bar = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.6, 0.05));
    body.name = 'body';
    body.position.y = 0.3;
    bar.add(body);
    const fitted = fitModel(bar, lamp({dimensions: {width: 0.6, depth: 0.05, height: 0.1}}));
    const copy = fitted.children[0].children[0].children[0];
    expect(copy.rotation.z).toBeCloseTo((3 * Math.PI) / 2, 6);
    const size = sizeOf(fitted).getSize(new THREE.Vector3());
    expect(size.x).toBeCloseTo(0.6, 6);
    expect(size.y).toBeCloseTo(0.1, 6);
    expect(size.z).toBeCloseTo(0.05, 6);
  });

  it('stands as built when the piece does not hang from the ceiling', () => {
    const fitted = fitModel(upsideDownLamp(), lamp({ceilingMounted: false}));
    expect(heightOf(fitted, 'diffuser')).toBeGreaterThan(heightOf(fitted, 'mount'));
  });
});

describe('a model built the right way up', () => {
  it('a designed piece’s, built in Blender, is not turned over on the ceiling', () => {
    const designed = lamp({design: {id: 'pendant-0001', version: 1}, model: {...lamp().model!, maker: DESIGN_MAKER}});
    expect(turnsOver(designed)).toBe(false);
    const fitted = fitModel(upsideDownLamp(), designed);
    expect(heightOf(fitted, 'diffuser')).toBeGreaterThan(heightOf(fitted, 'mount'));
  });

  it('one made from a photo is not turned over on the ceiling', () => {
    for (const style of ['outline', 'reconstruction'] as const) {
      expect(turnsOver(lamp({}, style))).toBe(false);
      const fitted = fitModel(upsideDownLamp(), lamp({}, style));
      expect(heightOf(fitted, 'diffuser')).toBeGreaterThan(heightOf(fitted, 'mount'));
    }
  });
});

// BLOK.AXO.3D-MODELS: with 3D models selected, the axonometric and the walkthrough drew every piece as its shape,
// because the model files could not be read (the dev page across origins, test/electron/appProtocol.test.ts) and the
// loader's error was swallowed. These pin what a view's piece holds once its model file is there, and that a model
// which cannot be loaded keeps the shape and is said in the console.

/** A model file, a glTF with one triangle named 'the-model' in it, as a data: URL the loader reads in Node. */
function modelFile(): string {
  const positions = Buffer.from(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 1]).buffer);
  const gltf = {
    asset: {version: '2.0'},
    scene: 0,
    scenes: [{nodes: [0]}],
    nodes: [{mesh: 0, name: 'the-model'}],
    meshes: [{primitives: [{attributes: {POSITION: 0}}]}],
    buffers: [{byteLength: positions.length, uri: `data:application/octet-stream;base64,${positions.toString('base64')}`}],
    bufferViews: [{buffer: 0, byteOffset: 0, byteLength: positions.length}],
    accessors: [{bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 1]}],
  };
  return `data:model/gltf+json;base64,${Buffer.from(JSON.stringify(gltf)).toString('base64')}`;
}

const sofa = (file = 'sofa-model-1.glb'): Item =>
  lamp({
    id: 'sofa', groupId: 'sofa', name: 'Three-seat sofa', category: 'sofa', ceilingMounted: false,
    dimensions: {width: 2, depth: 0.9, height: 0.8},
    model: {...lamp().model!, file, source: 'sofa.jpg', style: 'reconstruction'},
  });

const contextFor = (display: ItemDisplay, mediaUrl: (file: string) => string): ItemBuildContext => ({
  track: (thing) => thing,
  mediaUrl,
  display,
});

const meshNames = (object: THREE.Object3D) => {
  const names: string[] = [];
  object.traverse((node) => void ((node as THREE.Mesh).isMesh && names.push(node.name)));
  return names;
};

describe('a piece with 3D models selected and its model file there', () => {
  afterEach(() => vi.restoreAllMocks());

  it('holds its model once loaded, not the shape it stood as while the model loaded', async () => {
    let ready!: () => void;
    const loaded = new Promise<void>((resolve) => (ready = resolve));
    const holder = buildItemObject(sofa(), contextFor('model', () => modelFile()), () => ready());
    const shape = meshNames(holder);
    expect(shape.length).toBeGreaterThan(0);
    expect(shape).not.toContain('the-model');
    await loaded;
    expect(holder.children).toHaveLength(1);
    expect(meshNames(holder)).toEqual(['the-model']);
    // Fitted to the piece's measured size, as the shape it replaces.
    const size = sizeOf(holder).getSize(new THREE.Vector3());
    expect(size.x).toBeCloseTo(2, 6);
    expect(size.y).toBeCloseTo(0.8, 6);
    expect(size.z).toBeCloseTo(0.9, 6);
  });

  it('asks for its model file by name, through the view’s media URL', async () => {
    const asked: string[] = [];
    let ready!: () => void;
    const loaded = new Promise<void>((resolve) => (ready = resolve));
    buildItemObject(sofa('asked-model-1.glb'), contextFor('model', (file) => (asked.push(file), modelFile())), () => ready());
    await loaded;
    expect(asked).toEqual(['asked-model-1.glb']);
  });

  it('with shapes selected, keeps its shape and loads no model', () => {
    const mediaUrl = vi.fn(() => modelFile());
    const holder = buildItemObject(sofa(), contextFor('shape', mediaUrl));
    expect(mediaUrl).not.toHaveBeenCalled();
    expect(meshNames(holder)).not.toContain('the-model');
  });

  it('whose model cannot be loaded keeps its shape, and says so once in the console', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const onReady = vi.fn();
    const broken = () => `data:model/gltf+json;base64,${Buffer.from('not a model').toString('base64')}`;
    const holder = buildItemObject(sofa('broken-model-1.glb'), contextFor('model', broken), onReady);
    const shape = meshNames(holder);
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(1));
    expect(String(warn.mock.calls[0][0])).toContain('broken-model-1.glb');
    expect(meshNames(holder)).toEqual(shape);
    expect(onReady).not.toHaveBeenCalled();
    // The same file again is not said again.
    buildItemObject(sofa('broken-model-1.glb'), contextFor('model', broken), onReady);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
