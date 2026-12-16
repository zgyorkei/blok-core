/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Builds a walk-in 3D model of one room straight from the plan.
 *
 * Coordinates: plan (x, y) maps to world (x, _, y), with world +y up. So the
 * plan's north (-y) is world -z, which keeps the headings used by the render
 * prompts valid here too.
 *
 * The result is deliberately a blockout, not a beauty render: true wall
 * heights, the real flooring texture, and each piece at its true size, as the
 * 3D model made from its photo or the shape of its type in its photo's
 * colours. Its job is to be dimensionally right, so it can act as the
 * structural reference an image model conditions on.
 */

import * as THREE from 'three';
import {ceilingFor, tallestCeiling} from '../data/ceilings';
import {APARTMENT_DATA, BALCONY_ROOM_ID} from '../data/floorplanData';
import {fixturesForRoom} from '../data/fixtures';
import {addBalustrade, railingMaterial} from './balustrade';
import {addCeiling, ceilingMaterial} from './ceilings';
import {buildItemObject} from './itemObject';
import {ScenePart, addSceneParts, uncoveredFixtures} from './sceneParts';
import {hangingCord, mountingHeight} from './mounting';
import {addSurroundings, StreetViewImage} from './surroundings';
import {CeilingHeights} from '../types/ceilings';
import {Opening, Point2D, RoomData, WallSegment} from '../types/floorplan';
import {Item, ItemDisplay} from '../types/items';
import {Surroundings} from '../types/surroundings';
import {Balustrade} from '../types/terrace';

const WALL_THICKNESS = 0.02;
const WALL_COLOUR = 0xf4f4f5;

export interface RoomSceneTextures {
  /** Flooring tile, already resolved to a loadable URL. */
  floor?: string | null;
  /** A media file name as a URL, for the photos and 3D models of the products. */
  mediaUrl?: (file: string) => string;
  /** How the pieces are drawn: photo blocks, the shapes of their types, or their models. */
  display?: ItemDisplay;
  /**
   * What the app draws in besides (a fitted kitchen in place of its plain footprints, where it is in
   * this room): each part is asked with scene 'room' and the room's id. See sceneParts.
   */
  parts?: readonly ScenePart[];
}

export interface RoomSceneResult {
  group: THREE.Group;
  dispose(): void;
}

function planToWorld(point: Point2D): THREE.Vector2 {
  return new THREE.Vector2(point.x, point.y);
}

function openingsFor(room: RoomData): Opening[] {
  return APARTMENT_DATA.openings.filter(
    (opening) =>
      opening.roomId === room.id || room.windows?.includes(opening.id) || room.doors?.includes(opening.id),
  );
}

/** How far a room edge may sit from a parapet line and still be that parapet. */
const PARAPET_MATCH = 0.3;

/**
 * The terrace balustrade segment a room-outline edge belongs to, rather than
 * the building facade behind it; null for a facade edge. Matched against the
 * parapet segments in the plan by midpoint, so the two kinds of edge do not
 * have to be listed twice.
 */
function parapetFor(a: Point2D, b: Point2D): WallSegment | null {
  const midpoint = {x: (a.x + b.x) / 2, y: (a.y + b.y) / 2};

  return (
    APARTMENT_DATA.walls.find(
      (wall) =>
        wall.type === 'balcony_parapet' &&
        distanceToSegment(midpoint, wall.start, wall.end) <= PARAPET_MATCH,
    ) ?? null
  );
}

/** Shortest distance from a point to a segment, used to sit openings on walls. */
function distanceToSegment(point: Point2D, a: Point2D, b: Point2D) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSq));
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
}

/**
 * Loads a texture without letting a failure take the scene down — a missing
 * or blocked image just leaves the surface plain.
 */
function loadTexture(
  loader: THREE.TextureLoader,
  url: string | null | undefined,
  onLoaded: (texture: THREE.Texture) => void,
  track: THREE.Texture[],
) {
  if (!url) return;
  loader.load(
    url,
    (texture) => {
      texture.colorSpace = THREE.SRGBColorSpace;
      track.push(texture);
      onLoaded(texture);
    },
    undefined,
    () => {
      /* leave the surface untextured */
    },
  );
}

export function buildRoomScene(
  room: RoomData,
  items: Item[],
  textures: RoomSceneTextures,
  balustrade: Balustrade,
  ceilings: CeilingHeights,
  surroundings: Surroundings,
  /** The Street View panorama, once loaded, for surroundings that show it. */
  streetView: StreetViewImage | null = null,
): RoomSceneResult {
  const group = new THREE.Group();
  const disposables: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[] = [];
  const loadedTextures: THREE.Texture[] = [];
  const loader = new THREE.TextureLoader();
  // A room's walls run to its own ceiling; the terrace's facade runs as high
  // as the flat's walls do.
  const ceiling =
    room.id === BALCONY_ROOM_ID ? tallestCeiling(ceilings) : ceilingFor(ceilings, room.id);

  const track = <T extends THREE.BufferGeometry | THREE.Material | THREE.Texture>(thing: T): T => {
    disposables.push(thing);
    return thing;
  };

  // ---- Floor -------------------------------------------------------------
  // The shape is built with y negated so that plan +y lands on world +z after
  // the -90° rotation about X.
  const shape = new THREE.Shape(room.polygon.map((p) => new THREE.Vector2(p.x, -p.y)));
  const floorGeometry = track(new THREE.ShapeGeometry(shape));
  floorGeometry.rotateX(-Math.PI / 2);

  const floorMaterial = track(
    new THREE.MeshStandardMaterial({color: 0xd8d8d8, roughness: 0.85, metalness: 0}),
  );
  loadTexture(
    loader,
    textures.floor,
    (texture) => {
      texture.wrapS = THREE.RepeatWrapping;
      texture.wrapT = THREE.RepeatWrapping;
      // A plank is roughly 1.2 m x 0.2 m; repeating at that rate keeps the
      // grain a believable size rather than one stretched image per room.
      texture.repeat.set(1 / 1.2, 1 / 0.6);
      floorMaterial.map = texture;
      floorMaterial.color.set(0xffffff);
      floorMaterial.needsUpdate = true;
    },
    loadedTextures,
  );

  const floor = new THREE.Mesh(floorGeometry, floorMaterial);
  floor.receiveShadow = true;
  group.add(floor);

  // ---- Ceiling -----------------------------------------------------------
  // The terrace is outdoors, so it has none.
  const outdoors = room.id === BALCONY_ROOM_ID;

  // ---- What is outside ---------------------------------------------------
  // Only the terrace can see it: a room's windows here are panels laid on
  // its walls rather than holes in them.
  if (outdoors) {
    addSurroundings(group, surroundings, track, (texture) => loadedTextures.push(texture), streetView);
  }
  if (!outdoors) {
    addCeiling(group, room.polygon, ceiling, ceiling, track(ceilingMaterial()), track);
  }

  // ---- Walls -------------------------------------------------------------
  const wallMaterial = track(
    new THREE.MeshStandardMaterial({color: WALL_COLOUR, roughness: 0.95, side: THREE.DoubleSide}),
  );
  const balustradeMaterial = track(
    new THREE.MeshStandardMaterial({
      color: 0xcfe8ff,
      transparent: true,
      opacity: 0.35,
      roughness: 0.05,
      side: THREE.DoubleSide,
      emissive: 0xbcdcff,
      emissiveIntensity: 0.4,
    }),
  );

  const edges: {a: Point2D; b: Point2D}[] = [];
  for (let i = 0; i < room.polygon.length; i++) {
    edges.push({a: room.polygon[i], b: room.polygon[(i + 1) % room.polygon.length]});
  }

  const metalMaterial = track(railingMaterial());

  for (const {a, b} of edges) {
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length < 0.01) continue;

    // The terrace has two kinds of edge: the building facade behind it, which
    // is a solid wall to the ceiling, and the balustrade, which is waist
    // height and made of whatever the project says. Walling the whole
    // perimeter would turn it into a roofless box.
    const parapet = outdoors ? parapetFor(a, b) : null;
    if (parapet) {
      addBalustrade(
        group,
        a,
        b,
        Math.max(0.06, parapet.thickness),
        balustrade,
        {glass: balustradeMaterial, wall: wallMaterial, metal: metalMaterial},
        track,
      );
      continue;
    }
    const height = ceiling;

    const geometry = track(new THREE.BoxGeometry(length, height, WALL_THICKNESS));
    const wall = new THREE.Mesh(geometry, wallMaterial);
    wall.position.set((a.x + b.x) / 2, height / 2, (a.y + b.y) / 2);
    // Align the box's local +x with the edge direction in world space.
    wall.rotation.y = Math.atan2(-(b.y - a.y), b.x - a.x);
    wall.receiveShadow = true;
    group.add(wall);
  }

  // ---- Windows and doors -------------------------------------------------
  // Drawn as panels laid onto the nearest wall rather than cut out of it:
  // boolean subtraction is not worth the complexity for a blockout.
  const glassMaterial = track(
    new THREE.MeshStandardMaterial({
      color: 0xbfe4ff,
      transparent: true,
      opacity: 0.45,
      roughness: 0.1,
      metalness: 0.1,
      side: THREE.DoubleSide,
      emissive: 0x9ecbff,
      emissiveIntensity: 0.35,
    }),
  );
  const doorMaterial = track(
    new THREE.MeshStandardMaterial({color: 0x5b4636, roughness: 0.8, side: THREE.DoubleSide}),
  );

  for (const opening of openingsFor(room)) {
    const centre = {
      x: (opening.start.x + opening.end.x) / 2,
      y: (opening.start.y + opening.end.y) / 2,
    };

    // Only render an opening that actually belongs to one of this room's walls.
    let nearest = Infinity;
    let host: {a: Point2D; b: Point2D} | null = null;
    for (const edge of edges) {
      const d = distanceToSegment(centre, edge.a, edge.b);
      if (d < nearest) {
        nearest = d;
        host = edge;
      }
    }
    if (!host || nearest > 0.6) continue;

    const height = opening.height ?? (opening.type === 'window' ? 1.4 : 2.1);
    const sill = opening.type === 'window' ? opening.sillHeight ?? 0.9 : 0;
    const width = Math.max(0.2, opening.width);

    const geometry = track(new THREE.PlaneGeometry(width, height));
    const panel = new THREE.Mesh(geometry, opening.type === 'door' ? doorMaterial : glassMaterial);

    const angle = Math.atan2(-(host.b.y - host.a.y), host.b.x - host.a.x);
    // Nudge off the wall face so the two surfaces do not fight for depth.
    const normal = new THREE.Vector3(Math.sin(angle), 0, Math.cos(angle)).multiplyScalar(WALL_THICKNESS);
    panel.position.set(centre.x + normal.x, sill + height / 2, centre.y + normal.z);
    panel.rotation.y = angle;
    group.add(panel);
  }

  // ---- Built-in fixtures -------------------------------------------------
  const fixtureMaterial = track(
    new THREE.MeshStandardMaterial({color: 0xe2e5e9, roughness: 0.55, metalness: 0.08}),
  );
  // The app's parts in this room (a fitted kitchen) stand for the footprints they cover.
  const drawn = addSceneParts(group, textures.parts, {track, mediaUrl: textures.mediaUrl, scene: 'room', room: room.id});
  for (const fixture of uncoveredFixtures(fixturesForRoom(room.id), drawn)) {
    const geometry = track(new THREE.BoxGeometry(fixture.width, fixture.height, fixture.depth));
    const mesh = new THREE.Mesh(geometry, fixtureMaterial);
    mesh.position.set(fixture.centre.x, fixture.height / 2, fixture.centre.y);
    mesh.rotation.y = (-fixture.rotation * Math.PI) / 180;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  // ---- Items ---------------------------------------------------------
  // Each as its 3D model, or the shape of its type, in its photo's colours.
  const cordMaterial = track(new THREE.MeshStandardMaterial({color: 0x1f2937, roughness: 0.6}));
  const itemContext = {track, mediaUrl: textures.mediaUrl, display: textures.display};
  // Hidden pieces are drawn nowhere.
  for (const item of items.filter((entry) => !entry.hidden)) {
    const object = buildItemObject(item, itemContext);
    const bottom = mountingHeight(item, items, balustrade, ceilings);
    object.position.set(item.placement.x, bottom, item.placement.y);
    // Plan rotation is clockwise in screen space; world Y turns the other way.
    object.rotation.y = (-item.placement.rotation * Math.PI) / 180;
    // Found by its id, as the walkthrough's lamps find their shades (src/three/lamps.ts).
    object.userData.itemId = item.id;
    group.add(object);

    // A pendant hung lower than flush, on its cord up to the ceiling.
    const cord = hangingCord(item, bottom, ceilings);
    if (cord) {
      const line = new THREE.Mesh(track(new THREE.CylinderGeometry(0.006, 0.006, cord.to - cord.from, 6)), cordMaterial);
      line.position.set(item.placement.x, (cord.from + cord.to) / 2, item.placement.y);
      group.add(line);
    }
  }

  return {
    group,
    dispose() {
      for (const thing of disposables) thing.dispose();
      for (const texture of loadedTextures) texture.dispose();
    },
  };
}
