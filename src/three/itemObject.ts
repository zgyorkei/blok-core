/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * A piece as a three.js object, the same in every 3D view: its 3D model when
 * it has one in use, its product page's own or one made from its photo, else
 * the shape of its type (itemShapes.ts), in the colours its photo shows.
 *
 * The object stands in the piece's own frame, underside on y = 0, centred
 * over the origin, front towards +z; the caller places and turns it. A model
 * loads in the background: the shape stands in until it arrives, and the
 * model is then fitted to the piece's measured size.
 */

import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {BrandFinish, brandFinishOf, builtInModelOf} from '../data/brandModels';
import {isDesignModel} from '../data/designModel';
import {DRAWN_TYPES} from '../data/modelQueue';
import {plantById} from '../data/plantLookup';
import {extractColour} from '../data/renderPrompt';
import {Item, ItemDisplay} from '../types/items';
import {brandModelUrl} from './brandModels';
import {PartRole, shapeOf} from './itemShapes';

/** The name of a lamp's glowing material, for an app's lights to find it and turn it on or off. */
export const LAMP_GLOW = 'lamp-glow';

const FALLBACK = 0x9aa3af;

/** Colour words from a product name, as something renderable, for a piece whose photo is unread. */
export const COLOUR_HEX: Record<string, number> = {
  white: 0xf2f2f2,
  black: 0x24262b,
  grey: 0x8b9099,
  'anthracite grey': 0x3c4048,
  charcoal: 0x36393f,
  beige: 0xd9c9ae,
  cream: 0xeee3cb,
  brown: 0x7a5236,
  oak: 0xc09055,
  walnut: 0x6b432a,
  pine: 0xd7b489,
  birch: 0xe0cba4,
  green: 0x4f7a52,
  blue: 0x3f5f92,
  red: 0xa33b36,
  yellow: 0xd8b64a,
  pink: 0xd9819a,
  'natural wood': 0xc2a173,
  silver: 0xb9bdc3,
  terracotta: 0xb1603f,
  sand: 0xd8c7a3,
};

export interface ItemPalette {
  main: THREE.Color;
  accent: THREE.Color;
  leg: THREE.Color;
  /** A plant's flowers. */
  flower?: THREE.Color;
}

/** Flower colours as the catalogue names them. */
const FLOWER_HEX: Record<string, number> = {
  white: 0xf5f5f0, cream: 0xf3ead2, yellow: 0xf2cd2e, orange: 0xf08a24, red: 0xd2232f, scarlet: 0xd8262a, crimson: 0xa8183a,
  pink: 0xee8fb5, magenta: 0xc2287f, purple: 0x7b3fa8, violet: 0x7f5bc4, lilac: 0xb79ad8, lavender: 0x9f8fd6, blue: 0x4a74d1,
  green: 0x8fbf4a, salmon: 0xf2937a, coral: 0xf27a6a, apricot: 0xf5b67a, burgundy: 0x7c1c2c, bicolour: 0xe25b8a,
};

/** The first of a catalogue plant's flower colours that has a hue here. */
export function flowerColour(colours: string[] | undefined): THREE.Color | undefined {
  for (const colour of colours ?? []) {
    const word = Object.keys(FLOWER_HEX).find((name) => colour.toLowerCase().includes(name));
    if (word) return new THREE.Color(FLOWER_HEX[word]);
  }
  return undefined;
}

const lightness = (colour: THREE.Color) => colour.getHSL({h: 0, s: 0, l: 0}).l;

/**
 * A piece's colours: from its photo when read as a product shot, the main
 * colour, a second for its accents, and its darkest for legs and frames;
 * else the colour its name gives; else grey.
 */
export function paletteOf(item: Item): ItemPalette {
  const read = item.appearance?.source === item.imageFile && item.appearance?.kind === 'cutout' ? item.appearance.colours : [];
  if (read.length > 0) {
    const main = new THREE.Color(read[0].hex);
    const second = read[1] ? new THREE.Color(read[1].hex) : main.clone().offsetHSL(0, 0, lightness(main) > 0.5 ? -0.08 : 0.08);
    const darkest = read.reduce((best, colour) => {
      const candidate = new THREE.Color(colour.hex);
      return colour.share >= 0.06 && lightness(candidate) < lightness(best) ? candidate : best;
    }, main.clone());
    const leg = lightness(main) - lightness(darkest) > 0.15 ? darkest : main.clone().offsetHSL(0, 0, -0.1);
    return {main, accent: second, leg};
  }
  const named = extractColour(item.name);
  const main = new THREE.Color((named && COLOUR_HEX[named]) || FALLBACK);
  return {main, accent: main.clone().offsetHSL(0, 0, lightness(main) > 0.5 ? -0.08 : 0.08), leg: main.clone().offsetHSL(0, 0, -0.12)};
}

/** What the objects are made of; created once per scene, and disposed with it. */
export interface ItemBuildContext {
  track: <T extends THREE.BufferGeometry | THREE.Material | THREE.Texture>(thing: T) => T;
  /** A media file name as a URL the page can load; absent in the browser build. */
  mediaUrl?: (file: string) => string;
  /** How pieces are drawn: photo blocks, the shapes of their types, or their models. Models by default. */
  display?: ItemDisplay;
}

/** Shared within a scene: one unit box and sphere, scaled per part, and the outline's look. */
const unitGeometries = new WeakMap<
  ItemBuildContext,
  {box: THREE.BoxGeometry; boxEdges: THREE.EdgesGeometry; sphere: THREE.SphereGeometry; line: THREE.LineBasicMaterial}
>();

function geometriesFor(context: ItemBuildContext) {
  let shared = unitGeometries.get(context);
  if (!shared) {
    const box = context.track(new THREE.BoxGeometry(1, 1, 1));
    shared = {
      box,
      boxEdges: context.track(new THREE.EdgesGeometry(box)),
      sphere: context.track(new THREE.SphereGeometry(0.5, 18, 12)),
      line: context.track(OUTLINE.clone()),
    };
    unitGeometries.set(context, shared);
  }
  return shared;
}

/** The dark line round every edge of a shape or a model, as a drawing has. */
const OUTLINE = new THREE.LineBasicMaterial({color: 0x1b1e23, transparent: true, opacity: 0.6});
/** A woven surface's strands, fainter than an edge. */
const WEAVE = new THREE.LineBasicMaterial({color: 0x1b1e23, transparent: true, opacity: 0.28});
/** Where two faces meet at more than this, a line is drawn. */
const EDGE_ANGLE = 20;

function materialFor(role: PartRole, palette: ItemPalette, context: ItemBuildContext): THREE.Material {
  const standard = (colour: THREE.ColorRepresentation, extra: THREE.MeshStandardMaterialParameters = {}) =>
    context.track(new THREE.MeshStandardMaterial({color: colour, roughness: 0.8, metalness: 0.05, ...extra}));
  switch (role) {
    case 'body':
      return standard(palette.main);
    case 'accent':
      return standard(palette.accent);
    case 'leg':
      return standard(palette.leg, {roughness: 0.6});
    case 'metal':
      return standard(0xa3a8b0, {roughness: 0.35, metalness: 0.6});
    case 'glass':
      return standard(0xcfe8ff, {transparent: true, opacity: 0.35, roughness: 0.05});
    case 'dark':
      return standard(0x14161a, {roughness: 0.3});
    case 'light':
      // Named so the walkthrough's lamps find it and make it glow as the lamp is switched (src/three/lamps.ts).
      return standard(0xfff4dc, {emissive: 0xffe6b0, emissiveIntensity: 0.6, name: LAMP_GLOW});
    case 'foliage':
      return standard(0x4f7a3a, {roughness: 0.9});
    case 'flower':
      return standard(palette.flower ?? 0xf5f5f0, {roughness: 0.7});
    case 'soil':
      return standard(0x4a3426, {roughness: 1});
  }
}

/**
 * A woven surface's strands, as rattan reads from a step back: rings round it
 * at every other point of its outline, and ribs up it, one every 30°, over
 * the part of the turn it makes. Just off the surface, so they are not lost in it.
 */
function weaveOf(outline: THREE.Vector2[], start: number, length: number): THREE.BufferGeometry {
  const lift = 1.004;
  const at = (r: number, y: number, phi: number) => [Math.sin(phi) * r * lift, y, Math.cos(phi) * r * lift];
  const points: number[] = [];
  const steps = 48;
  for (let i = 1; i < outline.length - 1; i += 2) {
    const {x: r, y} = outline[i];
    for (let s = 0; s < steps; s++) {
      points.push(...at(r, y, start + (length * s) / steps), ...at(r, y, start + (length * (s + 1)) / steps));
    }
  }
  const ribs = Math.max(2, Math.round(length / (Math.PI / 6)));
  for (let k = 0; k <= ribs; k++) {
    const phi = start + (length * k) / ribs;
    for (let i = 0; i < outline.length - 1; i++) {
      points.push(...at(outline[i].x, outline[i].y, phi), ...at(outline[i + 1].x, outline[i + 1].y, phi));
    }
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
}

/** The shape of a piece's type, coloured, in its own frame. */
export function buildShape(item: Item, context: ItemBuildContext): THREE.Group {
  const group = new THREE.Group();
  const palette = {...paletteOf(item), flower: flowerColour(plantById(item.plant?.id)?.flower?.colours)};
  const shared = geometriesFor(context);
  const materials = new Map<PartRole, THREE.Material>();
  for (const part of shapeOf(item)) {
    let material = materials.get(part.role);
    if (!material) {
      material = materialFor(part.role, palette, context);
      materials.set(part.role, material);
    }
    let mesh: THREE.Mesh;
    if (part.kind === 'box') {
      mesh = new THREE.Mesh(shared.box, material);
      mesh.scale.set(...part.size);
      mesh.add(new THREE.LineSegments(shared.boxEdges, shared.line));
    } else if (part.kind === 'sphere') {
      mesh = new THREE.Mesh(shared.sphere, material);
      mesh.scale.set(...part.size);
    } else if (part.kind === 'ring') {
      const [across, thick, deep] = part.size;
      const geometry = context.track(new THREE.TorusGeometry(Math.max(0.01, (across - thick) / 2), thick / 2, 10, 48).rotateX(-Math.PI / 2));
      mesh = new THREE.Mesh(geometry, material);
      mesh.scale.set(1, 1, deep / across);
    } else if (part.kind === 'tube' && part.path && part.path.length > 1) {
      const curve = new THREE.CatmullRomCurve3(part.path.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
      mesh = new THREE.Mesh(context.track(new THREE.TubeGeometry(curve, 64, part.size[0] / 2, 10, false)), material);
    } else if (part.kind === 'lathe' && part.profile) {
      // An open shell is seen from inside too.
      if (material instanceof THREE.MeshStandardMaterial) material.side = THREE.DoubleSide;
      const outline = part.profile.map(([r, y]) => new THREE.Vector2(Math.max(0.0005, r), y));
      const [start, length] = (part.arc ?? [0, 360]).map((degrees) => (degrees * Math.PI) / 180);
      const geometry = context.track(new THREE.LatheGeometry(outline, 40, start, length));
      mesh = new THREE.Mesh(geometry, material);
      mesh.scale.set(...part.size);
      mesh.add(new THREE.LineSegments(context.track(new THREE.EdgesGeometry(geometry, EDGE_ANGLE)), shared.line));
      if (part.weave) mesh.add(new THREE.LineSegments(context.track(weaveOf(outline, start, length)), WEAVE));
    } else {
      const [top, height, bottom] = part.size;
      const geometry = context.track(new THREE.CylinderGeometry(top / 2, bottom / 2, height, 24));
      mesh = new THREE.Mesh(geometry, material);
      mesh.add(new THREE.LineSegments(context.track(new THREE.EdgesGeometry(geometry, EDGE_ANGLE)), shared.line));
    }
    mesh.position.set(...part.at);
    if (part.tilt) mesh.rotation.set(...part.tilt);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

// ---- 3D models -------------------------------------------------------------------------

const loader = new GLTFLoader();
/** Each model file loaded once for the session; every piece showing it gets a copy. */
const models = new Map<string, Promise<THREE.Object3D>>();

/** How a model is drawn: in straight lines and flat colours, TripoSR's own surface, or as its maker made it. */
type ModelLook = 'outline' | 'surface' | 'product';

function lookOf(item: Item): ModelLook {
  const style = item.model?.style;
  return style === 'outline' ? 'outline' : style === 'product' ? 'product' : 'surface';
}

/**
 * A model file, loaded once for the session. One in straight lines and flat
 * colours is drawn as such, flat-shaded, a line where its faces meet; one in
 * TripoSR's own surface is smooth-shaded, as it was made; a product page's
 * keeps its maker's own materials and textures. A file made again under the
 * same name (a designed piece's, rebuilt in Blender) is told by when its model
 * was made, `made`, and loaded afresh.
 */
function loadModel(url: string, look: ModelLook, made = ''): Promise<THREE.Object3D> {
  const key = `${look}:${url}:${made}`;
  const outlined = look === 'outline';
  let pending = models.get(key);
  if (!pending) {
    pending = loader.loadAsync(url).then((gltf) => {
      const meshes: THREE.Mesh[] = [];
      gltf.scene.traverse((node) => {
        const mesh = node as THREE.Mesh;
        if (mesh.isMesh) meshes.push(mesh);
      });
      for (const mesh of meshes) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        if (look === 'product') continue;
        // Its colours are on its vertices; matte, as the photo's surfaces mostly are.
        for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
          const standard = material as THREE.MeshStandardMaterial;
          if (standard.isMeshStandardMaterial) {
            standard.roughness = 0.85;
            standard.metalness = 0.02;
            standard.flatShading = outlined;
            standard.needsUpdate = true;
          }
        }
        if (outlined) mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry, EDGE_ANGLE), OUTLINE));
      }
      return gltf.scene;
    });
    pending.catch(() => models.delete(key));
    models.set(key, pending);
  }
  return pending;
}

/**
 * Whether a maker's model, which stands as the product is sold, is to lie on
 * its side to take the piece's measured shape: a shelf unit stood on its long
 * side, its width and height the other way round from its model's. Only for
 * a clear difference; a squarish model stays standing. `size` is the model's,
 * as turned.
 */
export function liesOnItsSide(size: THREE.Vector3, item: Item): boolean {
  const height = item.dimensions.height;
  if (!height || !(item.dimensions.width > 0) || !(size.x > 0) || !(size.y > 0)) return false;
  const piece = Math.log(item.dimensions.width / height);
  const standing = Math.log(size.x / size.y);
  return Math.abs(standing) > Math.log(1.15) && Math.abs(piece + standing) < 0.5 * Math.abs(piece - standing);
}

/**
 * Whether a maker's model is to be turned over to hang from the ceiling. A
 * product page's model is built as its page's AR view fixes it to a surface,
 * the side that meets the surface at y = 0, so a ceiling light or pendant is
 * built upside down: its mount or canopy at the bottom, the side its light
 * comes from on top (IKEA's are; KABOMBA's white diffuser was hidden on top
 * of its own black mount). A designed piece's model is built the right way
 * up, and so is every model made from a photo.
 */
export function turnsOver(item: Item): boolean {
  return Boolean(item.ceilingMounted && item.model?.style === 'product' && !isDesignModel(item));
}

/**
 * How a model is fitted: whether it stands as the product is sold, a maker's or a built-in one, and so may lie
 * on its side; its quarter turns; and whether it is turned over to hang. A piece's own model's, unless told.
 */
export interface ModelFit {
  asSold: boolean;
  turn: number;
  turnOver: boolean;
}

const ownFit = (item: Item): ModelFit => ({asSold: item.model?.style === 'product', turn: item.model?.turn ?? 0, turnOver: turnsOver(item)});

/** A built-in model (src/data/brandModels.ts): built standing as sold, its front to the front, the right way up. */
export const BUILT_IN_FIT: ModelFit = {asSold: true, turn: 0, turnOver: false};

/**
 * A model fitted to a piece: turned by its quarter turns, a maker's laid on
 * its side if the piece stands so and turned over if it hangs from the
 * ceiling (turnsOver), then scaled on each axis to the piece's width, height
 * and depth, standing on y = 0 and centred, as the shape it replaces.
 */
export function fitModel(template: THREE.Object3D, item: Item, fit: ModelFit = ownFit(item)): THREE.Group {
  const turned = new THREE.Group();
  const copy = template.clone(true);
  if (fit.asSold) {
    const size = new THREE.Box3().setFromObject(copy).getSize(new THREE.Vector3());
    // A quarter turn about the upright swaps its width and depth.
    if (fit.turn % 2 === 1) [size.x, size.z] = [size.z, size.x];
    // Both about its depth axis: a half turn there keeps its size, and so whether it lies on its side.
    copy.rotation.z = (liesOnItsSide(size, item) ? Math.PI / 2 : 0) + (fit.turnOver ? Math.PI : 0);
  }
  turned.add(copy);
  turned.rotation.y = (fit.turn * Math.PI) / 2;
  const fitted = new THREE.Group();
  fitted.add(turned);
  fitted.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(fitted);
  const size = bounds.getSize(new THREE.Vector3());
  const centre = bounds.getCenter(new THREE.Vector3());
  const height = item.dimensions.height ?? size.y;
  const scale = new THREE.Vector3(
    item.dimensions.width / Math.max(size.x, 1e-6),
    height / Math.max(size.y, 1e-6),
    item.dimensions.depth / Math.max(size.z, 1e-6),
  );
  const holder = new THREE.Group();
  fitted.position.set(-centre.x, -bounds.min.y, -centre.z);
  holder.add(fitted);
  holder.scale.copy(scale);
  return holder;
}

/**
 * Whether a piece is drawn from its model rather than its shape. A type
 * whose own shape stands for it better than any model (DRAWN_TYPES: a
 * hanging chair) is drawn as that shape, sized to it, whatever model it has;
 * its photo and name still tell the renders what it looks like. A designed
 * piece's own model, built in Blender from its parts, is no photo's blob: it
 * is drawn whatever type the piece's name is taken for.
 */
export function usesModel(item: Item): boolean {
  return Boolean(item.model?.use && item.model.file) && (isDesignModel(item) || !DRAWN_TYPES.has(item.category));
}

/**
 * The address of the built-in model the views draw a piece by (src/data/brandModels.ts builtInModelOf), in
 * place of one made from its photo; null when it has none, or a designed piece's or its maker's own comes first.
 */
export function builtInModelUrl(item: Item): string | null {
  const model = builtInModelOf(item);
  return (model && brandModelUrl(model)) ?? null;
}

/**
 * A built-in model's body in a finish's colour (src/data/brandModels.ts): its material named "body", recoloured
 * on this copy only, as the loaded file is shared by every piece of that model.
 */
export function paintFinish<T extends THREE.Object3D>(object: T, finish: Pick<BrandFinish, 'body'> | null): T {
  if (!finish) return object;
  const painted = new Map<THREE.Material, THREE.Material>();
  const paint = (material: THREE.Material) => {
    if (material.name !== 'body' || !(material as THREE.MeshStandardMaterial).isMeshStandardMaterial) return material;
    let copy = painted.get(material);
    if (!copy) {
      copy = material.clone();
      (copy as THREE.MeshStandardMaterial).color.set(finish.body);
      painted.set(material, copy);
    }
    return copy;
  };
  object.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (mesh.isMesh && !(node as THREE.LineSegments).isLineSegments) mesh.material = Array.isArray(mesh.material) ? mesh.material.map(paint) : paint(mesh.material);
  });
  return object;
}

/** A piece's model, loaded once for the session and fitted to its measured size, as the views draw it; null when it has none in use. */
export async function loadFittedModel(item: Item, mediaUrl: (file: string) => string): Promise<THREE.Group | null> {
  if (!usesModel(item)) return null;
  return fitModel(await loadModel(mediaUrl(item.model!.file), lookOf(item), item.model!.createdAt), item);
}

// ---- photo blocks, as pieces were first drawn ------------------------------------------

const textureLoader = new THREE.TextureLoader();

/**
 * A piece as a block its size, with its product photo on its front and top
 * and its colour on its sides, as the 3D views first drew pieces. Without a
 * photo, a plain block. `onReady` is called when the photo is on.
 */
export function buildPhotoBlock(item: Item, context: ItemBuildContext, onReady?: () => void): THREE.Group {
  const {width, depth} = item.dimensions;
  const height = item.dimensions.height ?? 0.5;
  const colour = paletteOf(item).main;
  const side = context.track(new THREE.MeshStandardMaterial({color: colour, roughness: 0.8, metalness: 0.05}));
  const face = context.track(new THREE.MeshStandardMaterial({color: colour, roughness: 0.8, metalness: 0.05}));
  const geometry = geometriesFor(context).box;
  // Faces in BoxGeometry's order: +x, -x, +y (top), -y, +z (front), -z.
  const mesh = new THREE.Mesh(geometry, [side, side, face, side, face, side]);
  mesh.scale.set(width, height, depth);
  mesh.position.y = height / 2;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  const group = new THREE.Group();
  group.add(mesh);
  if (item.imageFile && context.mediaUrl) {
    textureLoader.load(
      context.mediaUrl(item.imageFile),
      (texture) => {
        texture.colorSpace = THREE.SRGBColorSpace;
        context.track(texture);
        // Onto the front and top as they are now: a view may have given the block copies of
        // its materials, clipped say, since it was made; a faint ghost's is left plain.
        const materials = mesh.material as THREE.Material[];
        for (const material of [face, materials[2], materials[4]]) {
          const standard = material as THREE.MeshStandardMaterial;
          if (!standard.isMeshStandardMaterial) continue;
          standard.map = texture;
          standard.color.set(0xffffff);
          standard.needsUpdate = true;
        }
        onReady?.();
      },
      undefined,
      () => {
        // The plain block stays.
      },
    );
  }
  return group;
}

/**
 * A piece's object, as the view draws pieces: a photo block; the shape of its
 * type; or its shape now, swapped for its model once that has loaded, if it
 * has one in use. `onReady` is called when a photo or a model is in, so a view
 * that draws on demand can draw again.
 */
export function buildItemObject(item: Item, context: ItemBuildContext, onReady?: () => void): THREE.Group {
  const display = context.display ?? 'model';
  if (display === 'photo') return buildPhotoBlock(item, context, onReady);
  const holder = new THREE.Group();
  holder.add(buildShape(item, context));
  const builtIn = display === 'model' ? builtInModelUrl(item) : null;
  if (builtIn) {
    // BLOK's own model of the product, shipped with the page: no media folder, so the browser build has it too;
    // its body in the colour the piece is sold in, when it names one.
    const finish = brandFinishOf(item, builtInModelOf(item)!);
    loadModel(builtIn, 'outline')
      .then((template) => {
        holder.clear();
        holder.add(paintFinish(fitModel(template, item, BUILT_IN_FIT), finish));
        onReady?.();
      })
      .catch((error: unknown) => warnUnloaded(builtIn, error));
  } else if (display === 'model' && usesModel(item) && context.mediaUrl) {
    loadModel(context.mediaUrl(item.model!.file), lookOf(item), item.model!.createdAt)
      .then((template) => {
        holder.clear();
        holder.add(fitModel(template, item));
        onReady?.();
      })
      .catch((error: unknown) => {
        // The shape stays: a missing model file is not worth a broken view. It is said once in
        // the console, though, so a model that never shows is no silent mystery (BLOK.AXO.3D-MODELS).
        warnUnloaded(item.model!.file, error);
      });
  }
  return holder;
}

/** The model files a view could not load and drew the shape for, each told once in the console. */
const unloaded = new Set<string>();

function warnUnloaded(file: string, error: unknown): void {
  if (unloaded.has(file)) return;
  unloaded.add(file);
  console.warn(`The 3D model ${file} could not be loaded, so its shape is drawn: ${error instanceof Error ? error.message : String(error)}`);
}
