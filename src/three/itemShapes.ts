/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The shape a piece is drawn as in 3D when it has no model of its own: a few
 * boxes, cylinders and spheres by its type, sized to its measured width, depth
 * and height. A table is a top on four legs, a sofa a seat with a back and
 * arms, a shelf a frame with its shelves, so a room reads as furnished rather
 * than filled with crates, and an image model given the blockout sees what
 * each block stands for.
 *
 * Pure data, in the piece's own frame: x across its width, y up from its
 * underside, z towards its front, centred over the origin. The walkthrough,
 * the room view and the axonometric all draw from it (itemObject.ts).
 */

import {getCategory} from '../data/itemCategories';
import {plantById} from '../data/plantLookup';
import {Item, ItemCategory} from '../types/items';

/** What a part is made of, which picks its colour and finish. */
export type PartRole =
  /** The piece's own main colour. */
  | 'body'
  /** Its second colour, or the main one deeper. */
  | 'accent'
  /** Legs and frames: its darkest colour, or the main one. */
  | 'leg'
  | 'metal'
  | 'glass'
  /** A screen, a speaker grille: near black. */
  | 'dark'
  /** A lamp's shade, lit from inside. */
  | 'light'
  | 'foliage'
  /** A plant's flowers, in the colour the catalogue gives them. */
  | 'flower'
  | 'soil';

export interface ShapePart {
  kind: 'box' | 'cylinder' | 'sphere' | 'ring' | 'tube' | 'lathe';
  /** The part's centre, in metres; a lathe's foot, on its axis; a tube's own points place it. */
  at: [number, number, number];
  /**
   * Box: width, height, depth. Cylinder: diameter at the top, height,
   * diameter at the bottom. Sphere: width, height, depth of the ellipsoid.
   * Ring, lying flat: its width across, the thickness of its tube, its depth
   * across. Tube: its thickness first. Lathe: its scale across, up and deep.
   */
  size: [number, number, number];
  role: PartRole;
  /** A tube's line, through these points, smoothly, in the piece's frame. */
  path?: [number, number, number][];
  /** A lathe's outline, turned about its upright axis: [radius, height above its foot] from the bottom up. */
  profile?: [number, number][];
  /**
   * The part of the turn a lathe makes, in degrees from its front (+z) round
   * by its left, start and length: [40, 280] leaves its front open.
   */
  arc?: [number, number];
  /** Woven, as rattan is: a lattice of strands drawn over it. */
  weave?: boolean;
  /** Turned about its centre, in radians about x, y and z: a roof's sloping panel. */
  tilt?: [number, number, number];
}

/** The form a type is drawn in: its own for a home's types, its plan symbol's for a workplace's. */
export type Form =
  | 'table'
  | 'desk'
  | 'chair'
  | 'officeChair'
  | 'sofa'
  | 'hangingChair'
  | 'dogHouse'
  | 'birdFeeder'
  | 'bed'
  | 'cabinet'
  | 'wardrobe'
  | 'shelf'
  | 'rack'
  | 'rug'
  | 'tv'
  | 'lamp'
  | 'pot'
  | 'bowl'
  | 'planter'
  | 'plant'
  | 'speaker'
  | 'machine'
  | 'counter'
  | 'conveyor'
  | 'vehicle'
  | 'tank'
  | 'pallet'
  | 'rail'
  | 'bin'
  | 'tree'
  | 'lawn'
  | 'bench'
  | 'seats'
  | 'picnicTable'
  | 'barbecue'
  | 'shed'
  | 'trampoline'
  | 'vehicleLift'
  | 'stand'
  | 'gate'
  | 'board'
  | 'shelter'
  | 'playStructure'
  | 'swing'
  | 'streetLight'
  | 'bikeRack'
  | 'fountain'
  | 'coffeeMachine'
  | 'frother'
  | 'steriliser'
  | 'warmer'
  | 'foodMaker'
  | 'box';

const DOMESTIC_FORMS: Partial<Record<ItemCategory, Form>> = {
  diningTable: 'table',
  coffeeTable: 'table',
  desk: 'desk',
  chair: 'chair',
  sofa: 'sofa',
  armchair: 'sofa',
  hangingChair: 'hangingChair',
  dogHouse: 'dogHouse',
  birdFeeder: 'birdFeeder',
  bed: 'bed',
  wardrobe: 'wardrobe',
  dresser: 'cabinet',
  nightstand: 'cabinet',
  shelf: 'shelf',
  rug: 'rug',
  tv: 'tv',
  lamp: 'lamp',
  potRound: 'pot',
  potBowlRound: 'bowl',
  potRect: 'planter',
  potBowlRect: 'planter',
  potRail: 'planter',
  plant: 'plant',
  soundbar: 'speaker',
  surroundSpeaker: 'speaker',
  subwoofer: 'speaker',
  bluetoothSpeaker: 'speaker',
  tree: 'tree',
  lawn: 'lawn',
  gardenBench: 'bench',
  barbecue: 'barbecue',
  gardenShed: 'shed',
  trampoline: 'trampoline',
  raisedBed: 'planter',
  coffeeMachine: 'coffeeMachine',
  milkFrother: 'frother',
  bottleSteriliser: 'steriliser',
  bottleWarmer: 'warmer',
  babyFoodMaker: 'foodMaker',
};

/**
 * Registered types drawn in a form of their own, rather than their plan
 * symbol's: an app adds them with its list of types (`registerForms`).
 */
const INDUSTRIAL_FORMS: Partial<Record<ItemCategory, Form>> = {};

/** Gives registered types a form of their own, beside `registerCatalogue` (data/itemCategories). */
export function registerForms(forms: Partial<Record<ItemCategory, Form>>): void {
  Object.assign(INDUSTRIAL_FORMS, forms);
}

/** A workplace type's plan symbol, as a form. */
const SYMBOL_FORMS: Record<string, Form> = {
  machine: 'machine',
  bench: 'table',
  counter: 'counter',
  rack: 'rack',
  gondola: 'rack',
  conveyor: 'conveyor',
  vehicle: 'vehicle',
  tank: 'tank',
  cabinet: 'cabinet',
  unit: 'machine',
  round: 'tank',
  pallet: 'pallet',
  sink: 'counter',
  range: 'counter',
  rail: 'rail',
  bin: 'bin',
  bed: 'bed',
  chair: 'officeChair',
  desk: 'desk',
  diningTable: 'table',
  dresser: 'cabinet',
  shelf: 'shelf',
  wardrobe: 'wardrobe',
};

export function formOf(category: ItemCategory): Form {
  const definition = getCategory(category);
  if (definition.mode === 'industrial') {
    if (INDUSTRIAL_FORMS[category]) return INDUSTRIAL_FORMS[category];
    return definition.symbol ? (SYMBOL_FORMS[definition.symbol] ?? DOMESTIC_FORMS[definition.symbol as ItemCategory] ?? 'box') : 'box';
  }
  return DOMESTIC_FORMS[category] ?? 'box';
}

const box = (role: PartRole, x: number, y: number, z: number, w: number, h: number, d: number): ShapePart => ({
  kind: 'box',
  at: [x, y + h / 2, z],
  size: [Math.max(0.005, w), Math.max(0.005, h), Math.max(0.005, d)],
  role,
});

const cylinder = (role: PartRole, x: number, y: number, z: number, top: number, h: number, bottom = top): ShapePart => ({
  kind: 'cylinder',
  at: [x, y + h / 2, z],
  size: [Math.max(0.005, top), Math.max(0.005, h), Math.max(0.005, bottom)],
  role,
});

const sphere = (role: PartRole, x: number, y: number, z: number, w: number, h: number, d: number): ShapePart => ({
  kind: 'sphere',
  at: [x, y + h / 2, z],
  size: [w, h, d],
  role,
});

/** A ring lying flat, its tube's underside at y. */
const ring = (role: PartRole, x: number, y: number, z: number, across: number, thick: number, deep = across): ShapePart => ({
  kind: 'ring',
  at: [x, y + thick / 2, z],
  size: [across, thick, deep],
  role,
});

/** A bent tube of this thickness through these points. */
const tube = (role: PartRole, thick: number, path: [number, number, number][]): ShapePart => ({kind: 'tube', at: [0, 0, 0], size: [thick, thick, thick], role, path});

/** An outline turned about an upright axis standing at x, z with its foot at y, scaled across and deep. */
const lathe = (
  role: PartRole,
  x: number,
  y: number,
  z: number,
  profile: [number, number][],
  options: {deep?: number; arc?: [number, number]; weave?: boolean} = {},
): ShapePart => ({kind: 'lathe', at: [x, y, z], size: [1, 1, options.deep ?? 1], role, profile, arc: options.arc, weave: options.weave});

/**
 * A hanging egg chair's basket from the side, as a share of its width across
 * and its height: round under the seat, widest a third of the way up, and
 * drawn in to where it hangs. From the product photos, the Pinamar's among them.
 */
const EGG: [number, number][] = [
  [0, 0], [0.22, 0.012], [0.36, 0.04], [0.44, 0.1], [0.485, 0.2], [0.5, 0.32], [0.49, 0.45], [0.45, 0.58],
  [0.38, 0.7], [0.29, 0.8], [0.18, 0.89], [0.08, 0.96], [0.02, 1],
];

/** The outline between two heights of it, its ends where they cross. */
function eggBand(from: number, to: number, across: number, tall: number): [number, number][] {
  const at = (share: number): [number, number] => {
    const i = Math.max(1, EGG.findIndex(([, y]) => y >= share));
    const [[r0, y0], [r1, y1]] = [EGG[i - 1], EGG[i]];
    const t = y1 === y0 ? 0 : (share - y0) / (y1 - y0);
    return [(r0 + (r1 - r0) * t) * across, share * tall];
  };
  return [at(from), ...EGG.filter(([, y]) => y > from && y < to).map(([r, y]): [number, number] => [r * across, y * tall]), at(to)];
}

/** Four legs at a footprint's corners, set in a little, of this thickness and height. */
function legs(w: number, d: number, height: number, thick: number, inset = 0.04): ShapePart[] {
  const x = w / 2 - inset - thick / 2;
  const z = d / 2 - inset - thick / 2;
  return [
    [-x, -z],
    [x, -z],
    [-x, z],
    [x, z],
  ].map(([lx, lz]) => box('leg', lx, 0, lz, thick, height, thick));
}

/** Shelves filling a frame's inside, about every 35 cm, and its upright dividers when wide. */
function shelving(w: number, h: number, d: number, side: number, cubes: boolean): ShapePart[] {
  const parts: ShapePart[] = [
    box('body', -w / 2 + side / 2, 0, 0, side, h, d),
    box('body', w / 2 - side / 2, 0, 0, side, h, d),
    box('body', 0, h - side, 0, w - 2 * side, side, d),
    box('body', 0, 0.04, 0, w - 2 * side, side, d),
    box('accent', 0, 0.04, -d / 2 + 0.005, w - 2 * side, h - 0.04 - side, 0.01),
  ];
  const rows = Math.max(1, Math.round((h - 0.08) / 0.36));
  for (let i = 1; i < rows; i++) {
    const y = 0.04 + ((h - 0.04 - side) * i) / rows;
    parts.push(box('body', 0, y, 0, w - 2 * side, side * 0.8, d - 0.01));
  }
  const columns = cubes ? Math.max(1, Math.round((w - 2 * side) / 0.34)) : 1;
  for (let i = 1; i < columns; i++) {
    const x = -w / 2 + side + ((w - 2 * side) * i) / columns;
    parts.push(box('body', x, 0.04, 0, side * 0.8, h - 0.04 - side, d - 0.01));
  }
  return parts;
}

/**
 * The parts of a piece, sized to it. Wall-hung and ceiling-hung pieces keep
 * their footprint but lose what would stand on the floor: a hung TV has no
 * stand, a pendant no pole.
 */
export function shapeOf(item: Item): ShapePart[] {
  const w = item.dimensions.width;
  const d = item.dimensions.depth;
  const h = item.dimensions.height ?? 0.5;
  const small = Math.min(w, d);

  switch (formOf(item.category)) {
    case 'table': {
      const top = Math.min(0.04, h * 0.12);
      const thick = Math.min(0.06, small * 0.08);
      return [box('body', 0, h - top, 0, w, top, d), ...legs(w, d, h - top, thick)];
    }
    case 'desk': {
      const top = Math.min(0.035, h * 0.1);
      const thick = Math.min(0.05, small * 0.08);
      return [
        box('body', 0, h - top, 0, w, top, d),
        ...legs(w, d, h - top, thick, 0.03),
        // The modesty panel at the back, between the legs.
        box('accent', 0, h * 0.4, -d / 2 + 0.05, w - 0.1, h * 0.45, 0.015),
      ];
    }
    case 'chair': {
      const seat = Math.min(0.46, h * 0.5);
      const thick = Math.min(0.035, small * 0.08);
      return [
        box('body', 0, seat - 0.04, 0, w, 0.04, d),
        ...legs(w, d, seat - 0.04, thick, 0.02),
        // The back rising from the rear legs.
        box('body', 0, seat, -d / 2 + thick / 2 + 0.02, w - 0.02, h - seat, thick),
      ];
    }
    case 'officeChair': {
      const seat = Math.min(0.48, h * 0.45);
      return [
        cylinder('metal', 0, 0, 0, small * 0.9, 0.05, small * 0.95),
        cylinder('metal', 0, 0.05, 0, 0.05, seat - 0.13),
        box('body', 0, seat - 0.08, 0, w * 0.75, 0.08, d * 0.75),
        box('body', 0, seat + 0.05, -d * 0.32, w * 0.7, h - seat - 0.05, 0.06),
      ];
    }
    case 'sofa': {
      const arm = Math.min(0.22, w * 0.12);
      const back = Math.min(0.24, d * 0.28);
      const seat = Math.min(0.44, h * 0.55);
      const foot = 0.06;
      return [
        box('leg', 0, 0, 0, w - 0.08, foot, d - 0.08),
        box('body', 0, foot, back / 2, w - 2 * arm, seat - foot, d - back),
        box('accent', 0, seat, back / 2 + 0.01, w - 2 * arm - 0.02, 0.1, d - back - 0.04),
        box('body', 0, foot, -d / 2 + back / 2, w, h - foot, back),
        box('body', -w / 2 + arm / 2, foot, back / 2, arm, Math.min(h, seat + 0.2) - foot, d - back),
        box('body', w / 2 - arm / 2, foot, back / 2, arm, Math.min(h, seat + 0.2) - foot, d - back),
      ];
    }
    case 'bed': {
      const frame = Math.min(0.3, h * 0.45);
      const mattress = Math.min(0.22, Math.max(0.12, h - frame));
      const head = Math.max(h, frame + mattress + 0.35);
      return [
        box('body', 0, 0.08, 0, w, frame - 0.08, d),
        ...legs(w, d, 0.08, 0.06, 0.03),
        box('accent', 0, frame, 0.03, w - 0.06, mattress, d - 0.1),
        box('body', 0, 0, -d / 2 + 0.04, w, head, 0.08),
      ];
    }
    case 'cabinet': {
      const plinth = Math.min(0.08, h * 0.12);
      const doors = Math.max(1, Math.round(w / 0.5));
      const parts: ShapePart[] = [box('leg', 0, 0, -0.02, w - 0.04, plinth, d - 0.04), box('body', 0, plinth, 0, w, h - plinth, d)];
      // The seams between its doors or drawers, drawn as thin dark lines.
      for (let i = 1; i < doors; i++) {
        parts.push(box('accent', -w / 2 + (w * i) / doors, plinth + 0.02, d / 2 + 0.002, 0.006, h - plinth - 0.04, 0.004));
      }
      return parts;
    }
    case 'wardrobe': {
      const plinth = Math.min(0.08, h * 0.05);
      const doors = Math.max(1, Math.round(w / 0.5));
      const parts: ShapePart[] = [box('leg', 0, 0, -0.02, w - 0.04, plinth, d - 0.04), box('body', 0, plinth, 0, w, h - plinth, d)];
      for (let i = 1; i < doors; i++) {
        parts.push(box('accent', -w / 2 + (w * i) / doors, plinth + 0.02, d / 2 + 0.002, 0.006, h - plinth - 0.04, 0.004));
      }
      return parts;
    }
    case 'shelf': {
      // Cube shelving, KALLAX-like, when shallow and not tall; a bookcase otherwise.
      const cubes = d <= 0.45 && h <= 1.6 && w > 0.6;
      return shelving(w, h, d, Math.min(0.03, w * 0.04), cubes);
    }
    case 'rack': {
      const upright = 0.08;
      const levels = Math.max(2, Math.round(h / 1.0));
      const parts: ShapePart[] = [
        box('metal', -w / 2 + upright / 2, 0, -d / 2 + upright / 2, upright, h, upright),
        box('metal', w / 2 - upright / 2, 0, -d / 2 + upright / 2, upright, h, upright),
        box('metal', -w / 2 + upright / 2, 0, d / 2 - upright / 2, upright, h, upright),
        box('metal', w / 2 - upright / 2, 0, d / 2 - upright / 2, upright, h, upright),
      ];
      for (let i = 0; i < levels; i++) {
        const y = 0.1 + ((h - 0.2) * i) / Math.max(1, levels - 1);
        parts.push(box('accent', 0, y, d / 2 - 0.04, w, 0.1, 0.06), box('accent', 0, y, -d / 2 + 0.04, w, 0.1, 0.06));
        parts.push(box('body', 0, y + 0.1, 0, w - 0.04, 0.02, d - 0.04));
      }
      return parts;
    }
    case 'rug':
      return [box('body', 0, 0, 0, w, Math.min(h, 0.015), d)];
    case 'tv': {
      const panel = Math.min(0.06, d);
      const screen: ShapePart[] = [
        box('accent', 0, item.wallMounted ? 0 : h * 0.12, 0, w, item.wallMounted ? h : h * 0.88, panel),
        box('dark', 0, (item.wallMounted ? 0 : h * 0.12) + 0.015, panel / 2 + 0.002, w - 0.03, (item.wallMounted ? h : h * 0.88) - 0.03, 0.004),
      ];
      if (item.wallMounted) return screen;
      return [...screen, box('metal', 0, 0, 0, w * 0.3, 0.02, d), box('metal', 0, 0.02, 0, 0.06, h * 0.12, 0.04)];
    }
    case 'hangingChair': {
      // A woven egg, its front open, hung by a spring from a steel C on a ring at its foot; a ceiling-hung one
      // keeps the egg and its chain. The proportions are the product photos' (the Pinamar's: 207 × 103 × 103 cm).
      const across = w * 0.88;
      const deep = Math.min(1, (d * 0.66) / Math.max(0.01, across));
      const hung = Boolean(item.ceilingMounted);
      const foot = hung ? 0 : h * 0.17;
      const tall = hung ? h * 0.8 : h * 0.6;
      const hook = hung ? h : h * 0.955;
      const basketDeep = across * deep;
      const egg = [
        // The seat, closed all round; the shell above it, open at the front; its top, closed again.
        lathe('body', 0, foot, 0, eggBand(0, 0.3, across, tall), {deep, weave: true}),
        lathe('body', 0, foot, 0, eggBand(0.28, 0.86, across, tall), {deep, arc: [55, 250], weave: true}),
        lathe('body', 0, foot, 0, eggBand(0.84, 1, across, tall), {deep, weave: true}),
        sphere('accent', 0, foot + tall * 0.05, basketDeep * 0.04, across * 0.66, Math.min(0.16, tall * 0.13), basketDeep * 0.72),
        sphere('accent', 0, foot + tall * 0.15, -basketDeep * 0.22, across * 0.56, tall * 0.3, Math.min(0.16, basketDeep * 0.3)),
        sphere('accent', 0, foot + tall * 0.47, -basketDeep * 0.25, across * 0.36, Math.min(0.14, tall * 0.11), Math.min(0.1, basketDeep * 0.2)),
        cylinder('metal', 0, foot + tall * 0.99, 0, 0.025, Math.max(0.02, hook - foot - tall * 0.99)),
      ];
      if (hung) return egg;
      const r = small * 0.48;
      return [
        ring('leg', 0, 0, 0, small * 0.96, 0.03),
        box('leg', 0, 0, 0, small * 0.92, 0.025, 0.04),
        box('leg', 0, 0, 0, 0.04, 0.025, small * 0.92),
        cylinder('leg', 0, 0, 0, 0.12, 0.05),
        tube('leg', 0.05, [
          [0, 0.04, 0],
          [0, h * 0.11, -r * 0.32],
          [0, h * 0.22, -r * 0.72],
          [0, h * 0.45, -r * 0.88],
          [0, h * 0.7, -r * 0.86],
          [0, h * 0.86, -r * 0.68],
          [0, h * 0.95, -r * 0.4],
          [0, h * 0.99, -r * 0.1],
          [0, h * 0.985, r * 0.04],
        ]),
        ...egg,
      ];
    }
    case 'dogHouse': {
      // A box on two runners under a dead-level roof, which overhangs it most at the front: as flat-roofed
      // kennels are made (Trixie's Natura: 6 cm at the front, 3.5 cm at the sides, 2.7 cm behind). The door
      // is cut to one side of the front, leaving the dog a sheltered corner. The size is the outside, roof and all.
      const scale = Math.min(1, small / 0.7);
      const [front, side, back] = [0.06 * scale, 0.035 * scale, 0.027 * scale];
      const roof = Math.min(0.045, h * 0.06);
      const foot = Math.min(0.08, h * 0.1);
      const floor = 0.025;
      const wall = 0.02;
      const bw = Math.max(0.1, w - 2 * side);
      const bd = Math.max(0.1, d - front - back);
      const zc = (back - front) / 2;
      const base = foot + floor;
      const tall = Math.max(0.1, h - roof - base);
      const door = {w: Math.min(0.4, bw * 0.34), h: Math.min(0.6, tall * 0.7)};
      // To the left of the front as one faces it, -x here, unless set to the right.
      const doorX = (item.doorSide === 'right' ? 1 : -1) * (bw / 2 - wall - bw * 0.08 - door.w / 2);
      const zFront = zc + bd / 2 - wall / 2;
      const left = doorX - door.w / 2 - -bw / 2;
      const right = bw / 2 - (doorX + door.w / 2);
      return [
        box('leg', 0, 0, zc - bd / 2 + 0.06, bw - 0.04, foot, 0.05),
        box('leg', 0, 0, zc + bd / 2 - 0.06, bw - 0.04, foot, 0.05),
        box('accent', 0, foot, zc, bw, floor, bd),
        box('body', 0, base, zc - bd / 2 + wall / 2, bw, tall, wall),
        box('body', -bw / 2 + wall / 2, base, zc, wall, tall, bd - 2 * wall),
        box('body', bw / 2 - wall / 2, base, zc, wall, tall, bd - 2 * wall),
        box('body', -bw / 2 + left / 2, base, zFront, left, tall, wall),
        box('body', bw / 2 - right / 2, base, zFront, right, tall, wall),
        box('body', doorX, base + door.h, zFront, door.w, tall - door.h, wall),
        // The inside, dark, seen through the door.
        box('dark', 0, base, zc - bd / 2 + wall + 0.003, bw - 2 * wall, tall, 0.004),
        // The roof: a flat slab of felt over a thin fascia round its edge.
        box('accent', 0, h - roof, 0, w, roof * 0.45, d),
        box('dark', 0, h - roof * 0.55, 0, w - 0.004, roof * 0.55, d - 0.004),
      ];
    }
    case 'birdFeeder': {
      // An open feeding house of round logs under a pitched, shingled roof, on a tall post with a three-legged
      // stand, as dobar's "Bird Villa" is made (house 37 × 28 cm on a 44 × 44 cm stand, 101 cm in all).
      const houseW = w * 0.84;
      const houseD = d * 0.64;
      const houseH = Math.max(0.12, Math.min(0.35, h * 0.21));
      const tray = h - houseH;
      const eave = tray + 0.025 + houseH * 0.5;
      const run = (houseD / 2) * 1.2;
      const rise = Math.max(0.02, h - eave);
      const slope = Math.atan2(rise, run);
      const panel = Math.hypot(run, rise);
      const roof = (side: 1 | -1): ShapePart => ({
        kind: 'box',
        at: [0, (h + eave) / 2 - 0.008, (side * run) / 2],
        size: [houseW * 1.12, 0.016, panel],
        role: 'accent',
        tilt: [side * slope, 0, 0],
      });
      const hub = h * 0.3;
      const reach = small * 0.47;
      const feet = [0, 120, 240].map((degrees) => {
        const a = (degrees * Math.PI) / 180;
        return [Math.sin(a) * reach, 0.02, Math.cos(a) * reach] as [number, number, number];
      });
      return [
        // The stand: three legs from the post down to the ground, braced by a triangle of bars.
        ...feet.map((foot) => tube('body', 0.04, [[0, hub, 0], foot])),
        ...feet.map((foot, i) => tube('body', 0.035, [foot, feet[(i + 1) % 3]])),
        cylinder('body', 0, h * 0.18, 0, 0.065, tray - h * 0.18),
        // The tray with its rim, the four corner posts, and the roof on them.
        box('body', 0, tray, 0, houseW * 0.92, 0.025, houseD * 0.92),
        box('body', 0, tray + 0.025, houseD * 0.44, houseW * 0.96, 0.03, 0.035),
        box('body', 0, tray + 0.025, -houseD * 0.44, houseW * 0.96, 0.03, 0.035),
        box('body', houseW * 0.46, tray + 0.025, 0, 0.035, 0.03, houseD * 0.92),
        box('body', -houseW * 0.46, tray + 0.025, 0, 0.035, 0.03, houseD * 0.92),
        ...[[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([sx, sz]) => box('body', sx * houseW * 0.36, tray + 0.025, sz * houseD * 0.3, 0.03, eave - tray - 0.025, 0.03)),
        roof(1),
        roof(-1),
        box('body', 0, h - 0.025, 0, houseW * 1.14, 0.03, 0.03),
      ];
    }
    case 'lamp': {
      const shade = Math.min(h * 0.3, Math.max(0.2, small));
      if (item.ceilingMounted) {
        return [cylinder('light', 0, 0, 0, small * 0.6, h * 0.8, small), cylinder('metal', 0, h * 0.8, 0, 0.03, h * 0.2)];
      }
      return [
        cylinder('leg', 0, 0, 0, small * 0.8, 0.03),
        cylinder('metal', 0, 0.03, 0, 0.03, h - shade - 0.03),
        cylinder('light', 0, h - shade, 0, small * 0.7, shade, small),
      ];
    }
    case 'pot':
      return [cylinder('body', 0, 0, 0, small, h, small * 0.75), cylinder('soil', 0, h - 0.05, 0, small * 0.92, 0.04)];
    case 'bowl':
      return [cylinder('body', 0, 0, 0, small, h, small * 0.8)];
    case 'planter':
      return [box('body', 0, 0, 0, w, h, d), box('soil', 0, h - 0.04, 0, w - 0.04, 0.03, d - 0.04)];
    case 'plant': {
      // A catalogue plant takes the habit of its kind, and shows its flowers.
      const species = plantById(item.plant?.id);
      const flowers: ShapePart[] = [];
      if (species?.flower) {
        const size = Math.max(0.03, small * 0.16);
        for (let i = 0; i < 7; i++) {
          const angle = (i / 7) * Math.PI * 2;
          const reach = i === 6 ? 0 : 0.36;
          flowers.push(sphere('flower', Math.cos(angle) * w * reach, h * (i === 6 ? 0.88 : 0.62 + (i % 2) * 0.12), Math.sin(angle) * d * reach, size, size * 0.8, size));
        }
      }
      switch (species?.kind) {
        case 'grass':
          // A fountain of blades.
          return [
            ...[0, 1, 2, 3, 4].map((i) => {
              const angle = (i / 5) * Math.PI * 2;
              return sphere('foliage', Math.cos(angle) * w * 0.16, 0, Math.sin(angle) * d * 0.16, w * 0.32, h, d * 0.32);
            }),
            sphere('foliage', 0, 0, 0, w * 0.3, h * 1.02, d * 0.3),
          ];
        case 'climber':
          // Up a cane.
          return [cylinder('leg', 0, 0, 0, 0.012, h), sphere('foliage', 0, h * 0.05, 0, w * 0.75, h * 0.95, d * 0.55), ...flowers];
        case 'succulent':
          // Low rosettes.
          return [sphere('foliage', -w * 0.18, 0, 0, w * 0.6, h, d * 0.6), sphere('foliage', w * 0.2, 0, d * 0.1, w * 0.5, h * 0.8, d * 0.5), ...flowers];
        case 'tree': {
          const trunk = h * 0.45;
          return [cylinder('leg', 0, 0, 0, Math.max(0.02, small * 0.06), trunk + 0.05), sphere('foliage', 0, trunk, 0, w, h - trunk, d), ...flowers];
        }
        default: {
          const stem = species ? h * 0.12 : h * 0.35;
          return [cylinder('soil', 0, 0, 0, 0.03, stem), sphere('foliage', 0, stem * 0.7, 0, w, h - stem * 0.7, d), ...flowers];
        }
      }
    }
    // ---- a home's coffee machine and milk frother (BLOK.MODELS.NESPRESSO) ------------------------
    case 'coffeeMachine': {
      // The clear water tank at the back, the body, the head over the cup at the front with its spout, the drip
      // tray and its cup grid in front at the bottom, and its top.
      return [
        box('glass', 0, h * 0.04, -d * 0.39, w * 0.86, h * 0.8, d * 0.2),
        box('body', 0, 0, -d * 0.04, w, h * 0.92, d * 0.5),
        box('body', 0, h * 0.6, d * 0.26, w * 0.96, h * 0.32, d * 0.46),
        cylinder('dark', 0, h * 0.52, d * 0.3, small * 0.16, h * 0.08),
        box('accent', 0, 0, d * 0.32, w * 0.9, h * 0.05, d * 0.36),
        box('metal', 0, h * 0.05, d * 0.32, w * 0.78, h * 0.01, d * 0.3),
        box('accent', 0, h * 0.92, d * 0.06, w * 0.86, h * 0.08, d * 0.7),
      ];
    }
    case 'frother': {
      // The base, the jug on it, its dark lid on top.
      const jug = small * 0.86;
      return [
        cylinder('accent', 0, 0, 0, small, h * 0.1),
        cylinder('body', 0, h * 0.1, 0, jug * 0.94, h * 0.8, jug),
        cylinder('dark', 0, h * 0.9, 0, jug * 0.6, h * 0.1, jug * 0.92),
      ];
    }
    // ---- a baby's kitchen appliances (BLOK.MODELS.AVENT) -------------------------------------
    case 'steriliser': {
      // A tray, the base with its knob on the front, a seam, the bottles' chamber, and its lid stepping in to the top.
      const knob = Math.min(0.06, small * 0.28);
      return [
        box('accent', 0, 0, 0, w * 0.96, h * 0.03, d * 0.95),
        box('body', 0, h * 0.03, 0, w, h * 0.29, d * 0.94),
        {...cylinder('dark', 0, h * 0.17 - 0.006, d / 2 - 0.006, knob, 0.012), tilt: [Math.PI / 2, 0, 0]},
        box('accent', 0, h * 0.32, 0, w * 0.97, h * 0.02, d * 0.92),
        box('body', 0, h * 0.34, 0, w * 0.97, h * 0.52, d * 0.92),
        box('body', 0, h * 0.86, 0, w * 0.86, h * 0.1, d * 0.8),
        box('body', 0, h * 0.96, 0, w * 0.55, h * 0.04, d * 0.5),
      ];
    }
    case 'warmer': {
      // A round cup, its opening on top inside a rim, and its dial on the front.
      const dial = Math.min(0.05, small * 0.3);
      return [
        cylinder('body', 0, 0, 0, small * 0.98, h * 0.96, small * 0.9),
        ring('accent', 0, h * 0.96, 0, small * 0.7, Math.min(0.008, h * 0.04)),
        cylinder('dark', 0, h * 0.96, 0, small * 0.6, h * 0.04),
        {...cylinder('accent', 0, h * 0.4 - 0.006, small / 2 - 0.006, dial, 0.012), tilt: [Math.PI / 2, 0, 0]},
      ];
    }
    case 'foodMaker': {
      // The base, the clear jug on it with its handle on the right, the steaming basket and the lid.
      const x = -w * 0.09;
      const jug = Math.min(small * 0.8, w * 0.62);
      const edge = x + jug / 2;
      return [
        box('body', x, 0, 0, w * 0.8, h * 0.32, d * 0.94),
        {...cylinder('dark', x, h * 0.15 - 0.006, d / 2 - 0.006, Math.min(0.05, small * 0.24), 0.012), tilt: [Math.PI / 2, 0, 0]},
        cylinder('glass', x, h * 0.32, 0, jug, h * 0.48, jug * 0.94),
        cylinder('dark', x, h * 0.8, 0, jug * 1.02, h * 0.1),
        cylinder('dark', x, h * 0.9, 0, jug * 0.55, h * 0.07, jug * 1.02),
        cylinder('accent', x, h * 0.97, 0, jug * 0.14, h * 0.03),
        tube('dark', Math.min(0.018, w * 0.07), [
          [edge, h * 0.74, 0], [w / 2 - w * 0.08, h * 0.71, 0], [w / 2 - w * 0.04, h * 0.57, 0], [w / 2 - w * 0.08, h * 0.43, 0], [edge, h * 0.41, 0],
        ]),
      ];
    }
    case 'speaker':
      return [box('body', 0, 0, 0, w, h, d), box('dark', 0, h * 0.1, d / 2 + 0.002, w * 0.86, h * 0.8, 0.004)];
    case 'machine': {
      // A body, its control panel, and a smaller housing on top.
      return [
        box('body', 0, 0, 0, w, h * 0.75, d),
        box('accent', w * 0.1, h * 0.75, -d * 0.1, w * 0.6, h * 0.25, d * 0.6),
        box('dark', -w / 2 + w * 0.15, h * 0.45, d / 2 + 0.002, w * 0.2, h * 0.2, 0.004),
      ];
    }
    case 'counter':
      return [box('body', 0, 0, 0, w, h - 0.04, d - 0.04), box('accent', 0, h - 0.04, 0.02, w, 0.04, d)];
    case 'conveyor': {
      const bed = Math.min(0.15, h * 0.2);
      return [box('accent', 0, h - bed, 0, w, bed, d), ...legs(w, d, h - bed, 0.06, 0.1)];
    }
    case 'vehicle': {
      // A forklift or pallet truck: the body behind, the forks in front.
      const body = d * 0.6;
      return [
        box('body', 0, 0.1, -d / 2 + body / 2, w, h * 0.55, body),
        box('metal', 0, 0.1, -d / 2 + body - 0.05, w * 0.6, h * 0.95, 0.06),
        box('metal', -w * 0.2, 0, d / 2 - (d - body) / 2, 0.1, 0.05, d - body),
        box('metal', w * 0.2, 0, d / 2 - (d - body) / 2, 0.1, 0.05, d - body),
        box('dark', 0, h * 0.65, -d / 2 + body * 0.45, w * 0.8, 0.04, body * 0.6),
      ];
    }
    case 'tank':
      return [cylinder('body', 0, 0, 0, small, h, small)];
    case 'pallet': {
      const slats = 5;
      const parts: ShapePart[] = [];
      for (let i = 0; i < slats; i++) {
        parts.push(box('body', -w / 2 + (w * (i + 0.5)) / slats, h - 0.022, 0, w / slats - 0.03, 0.022, d));
      }
      for (const z of [-d / 2 + 0.05, 0, d / 2 - 0.05]) parts.push(box('accent', 0, 0, z, w, h - 0.022, 0.1));
      return parts;
    }
    case 'rail':
      return [
        box('metal', -w / 2 + 0.02, 0, 0, 0.03, h, 0.03),
        box('metal', w / 2 - 0.02, 0, 0, 0.03, h, 0.03),
        box('metal', 0, h - 0.03, 0, w, 0.03, 0.03),
        box('metal', 0, 0, 0, w, 0.03, d),
      ];
    case 'bin':
      return [box('body', 0, 0, 0, w, h - 0.05, d), box('accent', 0, h - 0.05, 0, w + 0.02, 0.05, d + 0.02)];

    // ---- outdoors: gardens, parks, stations --------------------------------------
    case 'tree': {
      // A trunk to the crown's foot, a third of the way up, and the crown in three masses.
      const trunk = h * 0.35;
      return [
        cylinder('leg', 0, 0, 0, Math.max(0.08, small * 0.07), trunk + h * 0.1, Math.max(0.1, small * 0.09)),
        sphere('foliage', 0, trunk, 0, w * 0.9, (h - trunk) * 0.85, d * 0.9),
        sphere('foliage', -w * 0.18, trunk + (h - trunk) * 0.2, d * 0.1, w * 0.6, (h - trunk) * 0.75, d * 0.6),
        sphere('foliage', w * 0.16, trunk + (h - trunk) * 0.28, -d * 0.12, w * 0.55, (h - trunk) * 0.72, d * 0.55),
      ];
    }
    case 'lawn':
      return [box('foliage', 0, 0, 0, w, Math.max(0.01, Math.min(h, 0.03)), d)];
    case 'bench': {
      // Slats to sit on and lean back on, on two end frames.
      const seat = Math.min(0.45, h * 0.55);
      const parts: ShapePart[] = [];
      for (let i = 0; i < 3; i++) parts.push(box('body', 0, seat, -d * 0.3 + i * d * 0.2, w, 0.035, d * 0.15));
      for (let i = 0; i < 2; i++) parts.push(box('body', 0, seat + 0.12 + i * 0.14, -d / 2 + 0.06, w, 0.1, 0.035));
      for (const x of [-w / 2 + 0.12, w / 2 - 0.12]) {
        parts.push(box('metal', x, 0, 0, 0.05, seat, d * 0.75), box('metal', x, seat, -d / 2 + 0.05, 0.05, h - seat, 0.04));
      }
      return parts;
    }
    case 'seats': {
      // Beam seating: a row of seats on a beam on two legs.
      const count = Math.max(2, Math.round(w / 0.6));
      const seat = 0.45;
      const parts: ShapePart[] = [box('metal', 0, seat - 0.08, 0, w, 0.06, 0.08)];
      for (const x of [-w / 2 + 0.25, w / 2 - 0.25]) parts.push(box('metal', x, 0, 0, 0.06, seat - 0.08, d * 0.6));
      for (let i = 0; i < count; i++) {
        const x = -w / 2 + (w * (i + 0.5)) / count;
        parts.push(box('body', x, seat - 0.02, d * 0.05, w / count - 0.05, 0.04, d * 0.75), box('body', x, seat + 0.02, -d / 2 + 0.05, w / count - 0.05, h - seat - 0.02, 0.04));
      }
      return parts;
    }
    case 'picnicTable': {
      const top = Math.min(0.75, h);
      return [
        box('body', 0, top - 0.04, 0, w, 0.04, d * 0.45),
        box('body', 0, 0.42, -d * 0.38, w, 0.04, d * 0.2),
        box('body', 0, 0.42, d * 0.38, w, 0.04, d * 0.2),
        ...[-w / 2 + 0.2, w / 2 - 0.2].flatMap((x) => [box('leg', x, 0, 0, 0.06, top - 0.04, d * 0.9), box('leg', x, 0.38, 0, 0.06, 0.04, d * 0.95)]),
      ];
    }
    case 'barbecue': {
      // A cart: its cook box under a hood, a side shelf, on legs.
      const body = h * 0.55;
      return [
        ...legs(w * 0.7, d, body, 0.04),
        box('body', -w * 0.15, body, 0, w * 0.65, h * 0.22, d),
        sphere('body', -w * 0.15, body + h * 0.12, 0, w * 0.65, h * 0.33, d),
        box('metal', w * 0.35, body + h * 0.18, 0, w * 0.3, 0.03, d * 0.8),
      ];
    }
    case 'shed': {
      // Walls, a door at the front, and a roof falling to the back.
      const eave = h * 0.82;
      return [
        box('body', 0, 0, 0, w, eave, d),
        box('accent', -w * 0.18, 0, d / 2 + 0.005, w * 0.32, eave * 0.85, 0.01),
        {...box('accent', 0, eave + (h - eave) / 2 - 0.02, 0, w + 0.12, 0.05, Math.hypot(d + 0.12, h - eave)), tilt: [Math.atan2(h - eave, d + 0.12), 0, 0]},
      ];
    }
    case 'trampoline': {
      // The mat on its ring, a little above the ground, and its net on poles.
      const mat = Math.min(0.8, h * 0.35);
      const posts: ShapePart[] = [];
      for (let i = 0; i < 8; i++) {
        const angle = (i / 8) * Math.PI * 2;
        posts.push(cylinder('metal', (Math.cos(angle) * w) / 2.05, 0, (Math.sin(angle) * d) / 2.05, 0.04, h));
      }
      return [cylinder('dark', 0, mat, 0, w * 0.94, 0.02, w * 0.94), ring('accent', 0, mat - 0.02, 0, w, 0.06, d), ...posts, ring('metal', 0, h - 0.03, 0, w * 0.98, 0.03, d * 0.98)];
    }
    case 'vehicleLift': {
      // Two posts at the ends, their arms reaching in under where the car stands.
      const post = 0.35;
      return [
        ...[-1, 1].flatMap((side) => [
          box('body', side * (w / 2 - post / 2), 0, 0, post, h, Math.min(d, 0.45)),
          box('metal', side * (w / 2 - post - 0.45), 0.12, -d * 0.25, 0.9, 0.06, 0.08),
          box('metal', side * (w / 2 - post - 0.45), 0.12, d * 0.25, 0.9, 0.06, 0.08),
        ]),
        // The beam across the top, over the car.
        box('accent', 0, h - 0.12, 0, w, 0.08, 0.12),
      ];
    }
    case 'stand':
      // A bicycle repair stand: a tripod foot, a post and its clamp.
      return [cylinder('metal', 0, 0, 0, small * 0.9, 0.05, small * 0.9), cylinder('metal', 0, 0.05, 0, 0.045, h - 0.15), box('body', w * 0.12, h - 0.15, 0, w * 0.3, 0.12, 0.1)];
    case 'gate':
      // A speed gate's cabinet and its glass paddle.
      return [box('body', 0, 0, 0, w, h, d), box('glass', w / 2 + 0.3, h * 0.35, 0, 0.6, h * 0.55, 0.02)];
    case 'board':
      // A screen on two posts, or hung flat on a wall.
      return item.wallMounted
        ? [box('dark', 0, 0, 0, w, h, d)]
        : [box('dark', 0, h * 0.62, 0, w, h * 0.38, d), box('metal', -w * 0.4, 0, 0, 0.08, h * 0.62, 0.08), box('metal', w * 0.4, 0, 0, 0.08, h * 0.62, 0.08)];
    case 'shelter': {
      // A canopy on posts, its back and ends glazed, a bench inside.
      return [
        box('accent', 0, h - 0.08, 0, w, 0.08, d),
        ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => box('metal', sx * (w / 2 - 0.05), 0, sz * (d / 2 - 0.05), 0.08, h - 0.08, 0.08))),
        box('glass', 0, 0.15, -d / 2 + 0.05, w - 0.1, h - 0.3, 0.02),
        box('glass', -w / 2 + 0.05, 0.15, 0, 0.02, h - 0.3, d - 0.1),
        box('glass', w / 2 - 0.05, 0.15, 0, 0.02, h - 0.3, d - 0.1),
        box('body', 0, 0.45, -d / 2 + 0.3, w * 0.6, 0.05, 0.4),
      ];
    }
    case 'playStructure': {
      // A tower with a roof, its deck at a metre and a half, a slide down one side and a ladder up the other.
      const tower = Math.min(1.4, w * 0.35);
      const deck = Math.min(1.5, h * 0.48);
      return [
        ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => box('leg', sx * (tower / 2 - 0.05), 0, sz * (Math.min(d, tower) / 2 - 0.05), 0.09, h * 0.9, 0.09))),
        box('body', 0, deck, 0, tower, 0.06, Math.min(d, tower)),
        {...box('accent', 0, h * 0.88, 0, tower + 0.2, 0.05, Math.min(d, tower) + 0.2), tilt: [0.25, 0, 0]},
        {...box('accent', tower / 2 + (w / 2 - tower / 2) / 2, deck / 2, 0, Math.hypot(w / 2 - tower / 2, deck), 0.05, 0.5), tilt: [0, 0, -Math.atan2(deck, w / 2 - tower / 2)]},
        {...box('metal', -tower / 2 - 0.35, deck / 2, 0, 0.06, Math.hypot(deck, 0.7), 0.5), tilt: [0, 0, Math.atan2(0.7, deck)]},
      ];
    }
    case 'swing': {
      // An A-frame at each end, the beam across, and two seats on their chains.
      const parts: ShapePart[] = [box('metal', 0, h - 0.1, 0, w, 0.1, 0.1)];
      for (const x of [-w / 2 + 0.06, w / 2 - 0.06]) {
        for (const sz of [-1, 1]) parts.push({...box('metal', x, 0, (sz * d) / 4, 0.08, Math.hypot(h, d / 2), 0.08), tilt: [(sz * Math.atan2(d / 2, h)), 0, 0]});
      }
      for (const x of [-w * 0.2, w * 0.2]) {
        parts.push(box('dark', x, 0.4, 0, 0.45, 0.04, 0.2), box('metal', x - 0.2, 0.44, 0, 0.015, h - 0.54, 0.015), box('metal', x + 0.2, 0.44, 0, 0.015, h - 0.54, 0.015));
      }
      return parts;
    }
    case 'streetLight':
      return [cylinder('dark', 0, 0, 0, 0.12, h - 0.4, 0.16), cylinder('light', 0, h - 0.4, 0, small * 0.9, 0.3, small * 0.6), cylinder('dark', 0, h - 0.1, 0, small, 0.1, small * 0.9)];
    case 'bikeRack': {
      // Hoops along a rail, a bicycle's length apart sideways.
      const count = Math.max(1, Math.round(w / 0.8));
      const parts: ShapePart[] = [];
      for (let i = 0; i < count; i++) {
        const x = -w / 2 + (w * (i + 0.5)) / count;
        parts.push(
          tube('metal', 0.05, [[x, 0, -d * 0.35], [x, h * 0.85, -d * 0.35], [x, h, -d * 0.1], [x, h, d * 0.1], [x, h * 0.85, d * 0.35], [x, 0, d * 0.35]]),
        );
      }
      return parts;
    }
    case 'fountain':
      return [cylinder('body', 0, 0, 0, small * 0.55, h * 0.85, small * 0.7), cylinder('metal', 0, h * 0.85, 0, small, h * 0.15, small * 0.6)];
    default:
      return [box('body', 0, 0, 0, w, h, d)];
  }
}
