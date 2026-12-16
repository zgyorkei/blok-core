/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Builds the whole flat as a walkable blockout.
 *
 * Unlike the single-room scene, walls come from the plan's wall segments
 * rather than from room outlines. That matters for two reasons: shared walls
 * are built once instead of twice, and each wall can be split around its
 * openings so a doorway is an actual hole you walk through rather than a
 * panel stuck on the surface.
 */

import * as THREE from 'three';
import {ceilingFor, tallestCeiling} from '../data/ceilings';
import {APARTMENT_DATA, BALCONY_ROOM_ID} from '../data/floorplanData';
import {allFixtures} from '../data/fixtures';
import {railingMaterial} from './balustrade';
import {addCeiling, ceilingMaterial, flatFootprint} from './ceilings';
import {buildItemObject} from './itemObject';
import {hangingCord, mountingHeight} from './mounting';
import {addWalls} from './walls';
import {addSurroundings, StreetViewImage} from './surroundings';
import {WINDOW_GLASS} from './sunlight';
import {CeilingHeights} from '../types/ceilings';
import {ScenePart, addSceneParts, partOpenings, uncoveredFixtures} from './sceneParts';
import {Item, ItemDisplay} from '../types/items';
import {RoomFlooring} from '../types/flooring';
import {Surroundings} from '../types/surroundings';
import {Balustrade} from '../types/terrace';

const WALL_COLOUR = 0xf3f4f6;

export interface ApartmentTextures {
  /** Flooring image per room id. */
  floorByRoom: Record<string, string>;
  /** A media file name as a URL, for the photos and 3D models of the products. */
  mediaUrl?: (file: string) => string;
  /** How the pieces are drawn: photo blocks, the shapes of their types, or their models. */
  display?: ItemDisplay;
  /**
   * What the app draws in besides (a fitted kitchen in place of its plain footprints, the doors in
   * their openings): see sceneParts.
   */
  parts?: readonly ScenePart[];
}

export interface ApartmentSceneResult {
  group: THREE.Group;
  dispose(): void;
}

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
      /* a missing image just leaves the surface plain */
    },
  );
}

export function buildApartmentScene(
  items: Item[],
  flooringByRoom: Record<string, RoomFlooring>,
  textures: ApartmentTextures,
  balustrade: Balustrade,
  ceilings: CeilingHeights,
  surroundings: Surroundings,
  /** The Street View panorama, once loaded, for surroundings that show it. */
  streetView: StreetViewImage | null = null,
): ApartmentSceneResult {
  const group = new THREE.Group();
  const disposables: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[] = [];
  const loadedTextures: THREE.Texture[] = [];
  const loader = new THREE.TextureLoader();
  // The walls run up to the highest ceiling; lower rooms have theirs below.
  const ceiling = tallestCeiling(ceilings);

  const track = <T extends THREE.BufferGeometry | THREE.Material | THREE.Texture>(thing: T): T => {
    disposables.push(thing);
    return thing;
  };

  // ---- Floors, one per room, each with its own flooring ------------------
  for (const room of APARTMENT_DATA.rooms) {
    const shape = new THREE.Shape(room.polygon.map((p) => new THREE.Vector2(p.x, -p.y)));
    const geometry = track(new THREE.ShapeGeometry(shape));
    geometry.rotateX(-Math.PI / 2);

    const material = track(
      new THREE.MeshStandardMaterial({color: 0xd4d4d4, roughness: 0.85, metalness: 0}),
    );
    loadTexture(
      loader,
      textures.floorByRoom[room.id],
      (texture) => {
        texture.wrapS = THREE.RepeatWrapping;
        texture.wrapT = THREE.RepeatWrapping;
        texture.repeat.set(1 / 1.2, 1 / 0.6);
        material.map = texture;
        material.color.set(0xffffff);
        material.needsUpdate = true;
      },
      loadedTextures,
    );

    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.y = 0.002 * APARTMENT_DATA.rooms.indexOf(room); // avoid z-fighting where rooms abut
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  // Just under the rooms, one plain floor over the flat's own footprint. A
  // derived plan's rooms stop at the wall faces, so a doorway's threshold,
  // which lies between two rooms, would otherwise be a hole in the floor.
  {
    const shape = new THREE.Shape(flatFootprint().map((p) => new THREE.Vector2(p.x, -p.y)));
    const geometry = track(new THREE.ShapeGeometry(shape));
    geometry.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geometry, track(new THREE.MeshStandardMaterial({color: 0xcfcfcf, roughness: 0.9})));
    mesh.position.y = -0.004;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  // One ceiling over the whole flat at the highest height, out to the
  // centrelines of its own walls. The room outlines stop short of the walls in
  // places, and per-room slabs alone leave the wall zones uncovered: looking up
  // near a wall then shows a void, which reads as a hole in the room both to a
  // person and to an image model given the frame. Bounded by the walls rather
  // than the whole plan, whose box takes in the terrace, open to the sky.
  // A room set lower gets its own ceiling under it, with the drop closed.
  {
    const material = track(ceilingMaterial());
    addCeiling(group, flatFootprint(), ceiling, ceiling, material, track, 0);
    for (const room of APARTMENT_DATA.rooms) {
      if (room.id === BALCONY_ROOM_ID) continue;
      const height = ceilingFor(ceilings, room.id);
      if (height < ceiling - 0.005) addCeiling(group, room.polygon, height, ceiling, material, track);
    }
  }

  // ---- Walls, split around their openings --------------------------------
  const wallMaterial = track(new THREE.MeshStandardMaterial({color: WALL_COLOUR, roughness: 0.95}));
  const glassMaterial = track(
    new THREE.MeshStandardMaterial({
      // Found by name to dim with the daylight (src/three/sunlight.ts): a window at night is dark, not lit.
      name: WINDOW_GLASS,
      color: 0xcfe8ff,
      transparent: true,
      opacity: 0.35,
      roughness: 0.05,
      side: THREE.DoubleSide,
      emissive: 0xbcdcff,
      emissiveIntensity: 0.4,
    }),
  );

  const metalMaterial = track(railingMaterial());

  addWalls(group, {
    height: ceiling,
    balustrade,
    materials: {wall: wallMaterial, glass: glassMaterial, metal: metalMaterial},
    track,
    doors: partOpenings(textures.parts),
  });

  // ---- What is outside ---------------------------------------------------
  // Seen through every window and from the terrace.
  addSurroundings(group, surroundings, track, (texture) => loadedTextures.push(texture), streetView);

  // ---- Built-in fixtures -------------------------------------------------
  // Part of the flat rather than the registry, but they have to be here or
  // the kitchen and bathroom are empty boxes.
  const fixtureMaterial = track(
    new THREE.MeshStandardMaterial({color: 0xe2e5e9, roughness: 0.55, metalness: 0.08}),
  );
  // The app's parts (a fitted kitchen, the doors); a part stands for the footprints it covers.
  const drawn = addSceneParts(group, textures.parts, {track, mediaUrl: textures.mediaUrl, scene: 'apartment'});
  for (const fixture of uncoveredFixtures(allFixtures(), drawn)) {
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
    // Found by its item, as the lamps find their glowing parts (src/three/lamps.ts).
    object.userData.itemId = item.id;
    const bottom = mountingHeight(item, items, balustrade, ceilings);
    object.position.set(item.placement.x, bottom, item.placement.y);
    object.rotation.y = (-item.placement.rotation * Math.PI) / 180;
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
