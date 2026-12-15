/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Reads a piece's form off its 3D model (src/data/itemForm.ts says it in
 * words): the model as the views draw it, fitted to the piece's measured
 * size, is drawn once from straight in front, offscreen, on the GPU, each
 * pixel recording how far behind the front the first surface is, and whether
 * that surface is glass. From that picture:
 *
 *   - a case's open compartments: pockets deeper than half the piece, shut in
 *     by its frame (one reaching the edge is the outside, or the space under
 *     a table), counted, lined up into a grid, and measured;
 *   - glass, and where on the front it is;
 *   - slender legs: the bottom of the picture nearly empty under a full body.
 *
 * Done as soon as a model is made or fetched, and stored with it
 * (src/hooks/useModelAnatomy.ts), in a few milliseconds where casting rays
 * through twenty thousand triangles would take seconds.
 */

import * as THREE from 'three';
import {GlassPlace, Item, ModelAnatomy} from '../types/items';
import {Form, formOf} from './itemShapes';
import {loadFittedModel, usesModel} from './itemObject';

/** Pixels across the picture: a shelf board 1.5 cm thick stays a pixel or two at 1.5 m. */
const SIZE = 256;
/** A surface further behind the front than this share of the piece's depth leaves it open there. */
const OPEN = 0.5;
/** A compartment covers at least this share of the front, and fills this much of its own box. */
const MIN_COMPARTMENT = 0.008;
const MIN_FILL = 0.45;
/** Glass worth naming covers at least this share of the front. */
const MIN_GLASS = 0.025;
/** Legs: under this share of the bottom band filled, under a body at least twice as full, clear by this much. */
const LEG_BAND = 0.08;
const LEG_FILL = 0.3;
const MIN_CLEARANCE = 0.06;

const CASES = new Set<Form>(['wardrobe', 'cabinet', 'shelf', 'rack', 'counter']);
const LEGGED = new Set<Form>(['table', 'desk', 'chair', 'sofa', 'bed']);

// Red: how far behind the front plane, of the range. Green: glass. A surface
// is glass where it is see-through, by its opacity or its texture's alpha, as
// a maker's glass pane often is only in its texture; a cut-out's clear part,
// below its alpha test, is not there at all.
const VERTEX = `
uniform mat3 uvTransform;
varying float vDepth;
varying vec2 vUv;
void main() {
  vUv = (uvTransform * vec3(uv, 1.0)).xy;
  vec4 viewed = modelViewMatrix * vec4(position, 1.0);
  vDepth = -viewed.z;
  gl_Position = projectionMatrix * viewed;
}`;
const FRAGMENT = `
uniform float front;
uniform float range;
uniform float seeThrough;
uniform float opacity;
uniform float alphaTest;
uniform float transmission;
uniform bool hasMap;
uniform sampler2D map;
varying float vDepth;
varying vec2 vUv;
void main() {
  float alpha = opacity * (hasMap ? texture2D(map, vUv).a : 1.0);
  if (alphaTest > 0.0 && alpha < alphaTest) discard;
  float glass = transmission > 0.1 || (seeThrough > 0.5 && alpha < 0.6) ? 1.0 : 0.0;
  gl_FragColor = vec4(clamp((vDepth - front) / range, 0.0, 1.0), glass, 0.0, 1.0);
}`;

let gpu: {renderer: THREE.WebGLRenderer; target: THREE.WebGLRenderTarget} | null = null;

/** The renderer the readings are drawn with, made once, never shown. */
function context() {
  if (!gpu) {
    const canvas = document.createElement('canvas');
    const renderer = new THREE.WebGLRenderer({canvas, antialias: false, alpha: true});
    renderer.setSize(SIZE, SIZE, false);
    gpu = {renderer, target: new THREE.WebGLRenderTarget(SIZE, SIZE)};
  }
  return gpu;
}

interface FrontView {
  width: number;
  height: number;
  /** Metres per pixel. */
  pixel: number;
  hit: Uint8Array;
  /** Metres behind the front plane of the first surface, where there is one. */
  depth: Float32Array;
  glass: Uint8Array;
}

/** The fitted model drawn from straight in front, cropped to its own box; rows run upwards. */
function frontView(model: THREE.Object3D): FrontView | null {
  const scene = new THREE.Scene();
  const copy = model.clone(true);
  scene.add(copy);
  copy.updateMatrixWorld(true);
  const box = new THREE.Box3();
  copy.traverse((node) => {
    if ((node as THREE.Mesh).isMesh) box.expandByObject(node);
  });
  if (box.isEmpty()) return null;
  const size = box.getSize(new THREE.Vector3());
  const half = (Math.max(size.x, size.y) / 2) * 1.04;
  const cx = (box.min.x + box.max.x) / 2;
  const cy = (box.min.y + box.max.y) / 2;
  const range = Math.max(size.z, 0.01) * 1.05;

  const made: THREE.Material[] = [];
  const reading = (source: THREE.Material) => {
    const standard = source as THREE.MeshPhysicalMaterial;
    const map = standard.map ?? null;
    map?.updateMatrix();
    const material = new THREE.ShaderMaterial({
      uniforms: {
        front: {value: 1},
        range: {value: range},
        seeThrough: {value: source.transparent ? 1 : 0},
        opacity: {value: source.opacity},
        alphaTest: {value: source.alphaTest},
        transmission: {value: standard.isMeshPhysicalMaterial ? standard.transmission : 0},
        hasMap: {value: Boolean(map)},
        map: {value: map},
        uvTransform: {value: map ? map.matrix : new THREE.Matrix3()},
      },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      side: THREE.DoubleSide,
    });
    made.push(material);
    return material;
  };
  copy.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if ((node as THREE.LineSegments).isLineSegments) node.visible = false;
    if (!mesh.isMesh) return;
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(reading) : reading(mesh.material);
  });

  const camera = new THREE.OrthographicCamera(-half, half, half, -half, 0.01, 2 + range);
  camera.position.set(cx, cy, box.max.z + 1);
  camera.lookAt(cx, cy, box.max.z);
  camera.updateMatrixWorld(true);

  const {renderer, target} = context();
  const pixels = new Uint8Array(SIZE * SIZE * 4);
  try {
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.readRenderTargetPixels(target, 0, 0, SIZE, SIZE, pixels);
  } finally {
    renderer.setRenderTarget(null);
    made.forEach((material) => material.dispose());
  }

  const pixel = (2 * half) / SIZE;
  const c0 = Math.max(0, Math.floor((box.min.x - (cx - half)) / pixel));
  const c1 = Math.min(SIZE, Math.ceil((box.max.x - (cx - half)) / pixel));
  const r0 = Math.max(0, Math.floor((box.min.y - (cy - half)) / pixel));
  const r1 = Math.min(SIZE, Math.ceil((box.max.y - (cy - half)) / pixel));
  const width = c1 - c0;
  const height = r1 - r0;
  const hit = new Uint8Array(width * height);
  const depth = new Float32Array(width * height);
  const glass = new Uint8Array(width * height);
  for (let r = 0; r < height; r++) {
    for (let c = 0; c < width; c++) {
      const at = ((r0 + r) * SIZE + (c0 + c)) * 4;
      const i = r * width + c;
      hit[i] = pixels[at + 3] > 0 ? 1 : 0;
      depth[i] = (pixels[at] / 255) * range;
      glass[i] = pixels[at + 1] > 127 ? 1 : 0;
    }
  }
  return {width, height, pixel, hit, depth, glass};
}

interface Region {
  area: number;
  c0: number;
  c1: number;
  r0: number;
  r1: number;
  /** Reaches the edge of the picture. */
  edge: boolean;
}

/** The 4-connected regions of the cells `inside` takes in. */
function regions(view: FrontView, inside: (i: number) => boolean): Region[] {
  const {width, height} = view;
  const seen = new Uint8Array(width * height);
  const found: Region[] = [];
  const queue: number[] = [];
  for (let start = 0; start < width * height; start++) {
    if (seen[start] || !inside(start)) continue;
    const region: Region = {area: 0, c0: width, c1: -1, r0: height, r1: -1, edge: false};
    seen[start] = 1;
    queue.length = 0;
    queue.push(start);
    for (let head = 0; head < queue.length; head++) {
      const i = queue[head];
      const c = i % width;
      const r = (i - c) / width;
      region.area++;
      region.c0 = Math.min(region.c0, c);
      region.c1 = Math.max(region.c1, c);
      region.r0 = Math.min(region.r0, r);
      region.r1 = Math.max(region.r1, r);
      if (c === 0 || r === 0 || c === width - 1 || r === height - 1) region.edge = true;
      for (const next of [c > 0 ? i - 1 : -1, c < width - 1 ? i + 1 : -1, r > 0 ? i - width : -1, r < height - 1 ? i + width : -1]) {
        if (next >= 0 && !seen[next] && inside(next)) {
          seen[next] = 1;
          queue.push(next);
        }
      }
    }
    found.push(region);
  }
  return found;
}

/** Values grouped where they run on within `gap` of each other: how many groups. */
function clusters(values: number[], gap: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.reduce((groups, value, index) => (index > 0 && value - sorted[index - 1] > gap ? groups + 1 : groups), sorted.length ? 1 : 0);
}

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

function compartmentsOf(view: FrontView, depthOfPiece: number): ModelAnatomy['compartments'] {
  const {width, height, pixel} = view;
  const open = (i: number) => !view.hit[i] || view.depth[i] > OPEN * depthOfPiece;
  const pockets = regions(view, open).filter((region) => {
    const w = region.c1 - region.c0 + 1;
    const h = region.r1 - region.r0 + 1;
    return !region.edge && w >= 2 && h >= 2 && region.area >= MIN_COMPARTMENT * width * height && region.area / (w * h) >= MIN_FILL;
  });
  if (!pockets.length) return undefined;
  const widths = pockets.map((p) => p.c1 - p.c0 + 1);
  const heights = pockets.map((p) => p.r1 - p.r0 + 1);
  const across = clusters(pockets.map((p) => (p.c0 + p.c1) / 2), 0.5 * median(widths));
  const high = clusters(pockets.map((p) => (p.r0 + p.r1) / 2), 0.5 * median(heights));
  const left = Math.min(...pockets.map((p) => p.c0));
  const right = Math.max(...pockets.map((p) => p.c1));
  const middle = (left + right) / 2 / width;
  const span = right - left + 1 >= 0.7 * width ? 'whole' : middle < 1 / 3 ? 'left' : middle > 2 / 3 ? 'right' : 'middle';
  return {count: pockets.length, across, high, width: median(widths) * pixel, height: median(heights) * pixel, span};
}

function glassOf(view: FrontView): GlassPlace[] | undefined {
  const {width, height} = view;
  const panes = regions(view, (i) => view.hit[i] === 1 && view.glass[i] === 1).filter((region) => region.area >= MIN_GLASS * width * height);
  if (!panes.length) return undefined;
  const places = new Set<GlassPlace>();
  for (const pane of panes) {
    const w = pane.c1 - pane.c0 + 1;
    const h = pane.r1 - pane.r0 + 1;
    const x = (pane.c0 + pane.c1) / 2 / width;
    const y = (pane.r0 + pane.r1) / 2 / height;
    if (h < 0.6 * height && w >= 0.5 * width) places.add(y > 0.5 ? 'upper' : 'lower');
    else if (w >= 0.7 * width) places.add('across');
    else places.add(x < 1 / 3 ? 'left' : x > 2 / 3 ? 'right' : 'middle');
  }
  return [...places];
}

function legsOf(view: FrontView): ModelAnatomy['legs'] {
  const {width, height, pixel} = view;
  const filled = (from: number, to: number) => {
    let columns = 0;
    for (let c = 0; c < width; c++) {
      for (let r = from; r < to; r++) {
        if (view.hit[r * width + c]) {
          columns++;
          break;
        }
      }
    }
    return columns / width;
  };
  const band = Math.max(1, Math.round(LEG_BAND * height));
  const low = filled(0, band);
  const body = filled(Math.round(0.25 * height), Math.round(0.6 * height));
  if (low >= LEG_FILL || body < 2 * low) return undefined;
  // How high the body starts, over the columns no leg comes down in.
  const starts: number[] = [];
  for (let c = 0; c < width; c++) {
    let lowest = -1;
    for (let r = 0; r < height && lowest < 0; r++) if (view.hit[r * width + c]) lowest = r;
    if (lowest > 0) starts.push(lowest);
  }
  const clearance = starts.length ? median(starts) * pixel : 0;
  return clearance >= MIN_CLEARANCE ? {clearance} : undefined;
}

/** What one model at one size shows, read once for the session. */
const readings = new Map<string, Promise<ModelAnatomy | null>>();

/** What a reading is kept under: the model file, the size it is fitted to, its turn and its kind. */
export function anatomyKey(item: Item): string | null {
  if (!usesModel(item)) return null;
  const {width, depth, height} = item.dimensions;
  return [item.model!.file, width, depth, height ?? '', item.model!.turn ?? 0, formOf(item.category)].join('|');
}

/** What a piece's model shows, read off it; null when it has no model in use, or it cannot be read here. */
export function modelAnatomy(item: Item, mediaUrl: (file: string) => string): Promise<ModelAnatomy | null> {
  const key = anatomyKey(item);
  if (!key) return Promise.resolve(null);
  let pending = readings.get(key);
  if (!pending) {
    pending = loadFittedModel(item, mediaUrl)
      .then((model) => {
        const view = model ? frontView(model) : null;
        if (!view) return null;
        const form = formOf(item.category);
        const anatomy: ModelAnatomy = {
          ...(CASES.has(form) ? {compartments: compartmentsOf(view, item.dimensions.depth)} : {}),
          glass: glassOf(view),
          ...(LEGGED.has(form) ? {legs: legsOf(view)} : {}),
        };
        for (const name of Object.keys(anatomy) as (keyof ModelAnatomy)[]) if (anatomy[name] === undefined) delete anatomy[name];
        return anatomy;
      })
      .catch(() => null);
    readings.set(key, pending);
  }
  return pending;
}
