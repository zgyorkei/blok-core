/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The flat as a cutaway model, for the axonometric view: its floors in their
 * flooring or their room's colour, its walls built up to the cut so their cut
 * tops are solid, and its fixtures and pieces cut there as a section is. Each
 * piece is drawn where it really is, as the 3D model made from its photo or
 * the shape of its type, solid below the cut and faint above it, so nothing
 * the cut takes away is lost or pushed down into what it stands on.
 *
 * A depth buffer draws it, so nothing has to be sorted back to front.
 */

import * as THREE from 'three';
import {attachmentChain} from '../data/attachments';
import {APARTMENT_DATA} from '../data/floorplanData';
import {allFixtures} from '../data/fixtures';
import {balustradeTop} from '../data/terrace';
import {CeilingHeights} from '../types/ceilings';
import {Item, ItemDisplay} from '../types/items';
import {Balustrade} from '../types/terrace';
import {railingMaterial} from './balustrade';
import {flatFootprint} from './ceilings';
import {buildItemObject} from './itemObject';
import {ScenePart, addSceneParts, partOpenings, uncoveredFixtures} from './sceneParts';
import {hangingCord, mountingHeight} from './mounting';
import {addWalls} from './walls';

/** Less of a piece than this above the cut is not worth showing faintly. */
const MIN_GHOST = 0.02;
const GHOST_COLOUR = 0xfcd34d;

export interface ModelSceneOptions {
  items: Item[];
  /** Each room's flooring picture, as a URL, where it has one. */
  floorByRoom: Record<string, string>;
  balustrade: Balustrade;
  ceilings: CeilingHeights;
  /** How high the walls run: the tallest ceiling. */
  wallHeight: number;
  cutHeight: number;
  showWalls: boolean;
  showFixtures: boolean;
  /** A media file name as a URL, for the photos and 3D models of the products. */
  mediaUrl?: (file: string) => string;
  /** How the pieces are drawn: photo blocks, the shapes of their types, or their models. */
  display?: ItemDisplay;
  /** Called when something arrives late, a texture or a model, so the view can draw again. */
  onChange?: () => void;
  /**
   * What the app draws in besides: 'walls' parts with the walls (the doors in their openings), 'fixtures'
   * parts with the fixtures (a fitted kitchen in place of its plain footprints). See sceneParts.
   */
  parts?: readonly ScenePart[];
}

export interface ModelSceneResult {
  group: THREE.Group;
  /** The rooms' floors, each with its room's id in userData.roomId, for picking. */
  floors: THREE.Mesh[];
  /** Each room's selection highlight, hidden until chosen. */
  highlights: Map<string, THREE.Mesh>;
  /** What stands above the cut, shown faintly; hidden for a render's reference picture. */
  ghosts: THREE.Object3D[];
  /** Each piece's objects (solid, faint part, cord), by its id, for picking and dragging; each root carries userData.itemId. */
  pieces: Map<string, THREE.Object3D[]>;
  dispose(): void;
}

export function buildModelScene(options: ModelSceneOptions): ModelSceneResult {
  const {items, floorByRoom, balustrade, ceilings, wallHeight, cutHeight, showWalls, showFixtures, mediaUrl, display, onChange} = options;
  const group = new THREE.Group();
  const disposables: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[] = [];
  const track = <T extends THREE.BufferGeometry | THREE.Material | THREE.Texture>(thing: T): T => {
    disposables.push(thing);
    return thing;
  };
  const floors: THREE.Mesh[] = [];
  const highlights = new Map<string, THREE.Mesh>();
  const ghosts: THREE.Object3D[] = [];
  const pieces = new Map<string, THREE.Object3D[]>();

  // Keep below the cut, or above it: three.js keeps what the normal faces.
  const below = new THREE.Plane(new THREE.Vector3(0, -1, 0), cutHeight);
  const above = new THREE.Plane(new THREE.Vector3(0, 1, 0), -cutHeight);

  // ---- floors ------------------------------------------------------------------------
  const loader = new THREE.TextureLoader();
  const highlightMaterial = track(
    new THREE.MeshBasicMaterial({color: 0xfb7185, transparent: true, opacity: 0.45, depthWrite: false}),
  );
  APARTMENT_DATA.rooms.forEach((room, index) => {
    const shape = new THREE.Shape(room.polygon.map((p) => new THREE.Vector2(p.x, -p.y)));
    const geometry = track(new THREE.ShapeGeometry(shape));
    geometry.rotateX(-Math.PI / 2);
    const material = track(new THREE.MeshStandardMaterial({color: new THREE.Color(room.color), roughness: 0.85}));
    const url = floorByRoom[room.id];
    if (url) {
      loader.load(
        url,
        (texture) => {
          texture.colorSpace = THREE.SRGBColorSpace;
          texture.wrapS = THREE.RepeatWrapping;
          texture.wrapT = THREE.RepeatWrapping;
          texture.repeat.set(1 / 1.2, 1 / 0.6);
          disposables.push(texture);
          material.map = texture;
          material.color.set(0xffffff);
          material.needsUpdate = true;
          onChange?.();
        },
        undefined,
        () => {
          // The room's colour stays.
        },
      );
    }
    const floor = new THREE.Mesh(geometry, material);
    floor.position.y = 0.002 * index;
    floor.userData.roomId = room.id;
    floor.receiveShadow = true;
    group.add(floor);
    floors.push(floor);

    const highlight = new THREE.Mesh(geometry, highlightMaterial);
    highlight.position.y = 0.002 * index + 0.003;
    highlight.visible = false;
    group.add(highlight);
    highlights.set(room.id, highlight);
  });
  {
    // Under the rooms, the flat's footprint, so a doorway's threshold is floor.
    const shape = new THREE.Shape(flatFootprint().map((p) => new THREE.Vector2(p.x, -p.y)));
    const geometry = track(new THREE.ShapeGeometry(shape));
    geometry.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geometry, track(new THREE.MeshStandardMaterial({color: 0x9ca3af, roughness: 0.9})));
    mesh.position.y = -0.004;
    group.add(mesh);
  }

  // ---- walls, to the cut ---------------------------------------------------------------
  if (showWalls) {
    // The terrace edge is not built to the cut, so it is clipped there.
    const clipped = {clippingPlanes: [below], clipShadows: true};
    addWalls(group, {
      height: wallHeight,
      top: cutHeight,
      balustrade,
      materials: {
        wall: track(new THREE.MeshStandardMaterial({color: 0xf1f2f4, roughness: 0.95, ...clipped})),
        glass: track(
          new THREE.MeshStandardMaterial({
            color: 0x7dd3fc,
            transparent: true,
            opacity: 0.45,
            roughness: 0.05,
            side: THREE.DoubleSide,
            ...clipped,
          }),
        ),
        metal: (() => {
          const metal = track(railingMaterial());
          metal.clippingPlanes = [below];
          return metal;
        })(),
      },
      track,
      doors: partOpenings(options.parts),
    });
    // The parts that belong with the walls (the doors in their openings), cut as the walls are.
    addSceneParts(group, options.parts, {track, mediaUrl, onChange, clip: below, scene: 'model'}, 'walls');
  }

  // ---- fixtures, to the cut ----------------------------------------------------------
  if (showFixtures) {
    const kitchen = track(new THREE.MeshStandardMaterial({color: 0x86efac, roughness: 0.6}));
    const bathroom = track(new THREE.MeshStandardMaterial({color: 0xfdba74, roughness: 0.6}));
    // The parts that belong with the fixtures (a fitted kitchen) stand for the footprints they cover, cut as everything is.
    const drawn = addSceneParts(group, options.parts, {track, mediaUrl, onChange, clip: below, scene: 'model'}, 'fixtures');
    for (const fixture of uncoveredFixtures(allFixtures(), drawn)) {
      const height = Math.min(fixture.height, cutHeight);
      if (height <= 0.01) continue;
      const mesh = new THREE.Mesh(
        track(new THREE.BoxGeometry(fixture.width, height, fixture.depth)),
        fixture.room === 'kitchen' ? kitchen : bathroom,
      );
      mesh.position.set(fixture.centre.x, height / 2, fixture.centre.y);
      mesh.rotation.y = (-fixture.rotation * Math.PI) / 180;
      mesh.castShadow = true;
      group.add(mesh);
    }
  }

  // ---- pieces, cut, and faint above the cut --------------------------------------------
  /** Gives an object's surfaces copies of their materials, clipped at the cut, with insides showing where cut. */
  const clipToCut = (object: THREE.Object3D) => {
    object.traverse((node) => {
      const mesh = node as THREE.Mesh;
      const line = node as THREE.LineSegments;
      if (line.isLineSegments) {
        // Its outline is cut with it.
        const copy = track((line.material as THREE.Material).clone());
        copy.clippingPlanes = [below];
        line.material = copy;
        return;
      }
      if (!mesh.isMesh) return;
      const swap = (material: THREE.Material) => {
        const copy = track(material.clone());
        copy.clippingPlanes = [below];
        copy.side = THREE.DoubleSide;
        return copy;
      };
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
    });
  };
  const ghostMaterial = track(
    new THREE.MeshBasicMaterial({
      color: GHOST_COLOUR,
      transparent: true,
      opacity: 0.18,
      depthWrite: false,
      clippingPlanes: [above],
      side: THREE.DoubleSide,
    }),
  );
  const ghostLine = track(
    new THREE.LineBasicMaterial({color: GHOST_COLOUR, transparent: true, opacity: 0.35, depthWrite: false, clippingPlanes: [above]}),
  );
  const asGhost = (object: THREE.Object3D) => {
    object.traverse((node) => {
      const mesh = node as THREE.Mesh;
      const line = node as THREE.LineSegments;
      if (line.isLineSegments) {
        line.material = ghostLine;
      } else if (mesh.isMesh) {
        mesh.material = ghostMaterial;
        mesh.castShadow = false;
        mesh.receiveShadow = false;
      }
    });
  };

  // A planter on top of the terrace edge comes down with the cut edge, as does
  // whatever is set in it, so it stays on the edge as drawn, and uncut.
  const parapetDrop = Math.max(0, balustradeTop(balustrade) - cutHeight);
  const onParapet = (item: Item) => (attachmentChain(item, items).at(-1) ?? item).parapetPlacement === 'top';
  const cordMaterial = track(new THREE.MeshStandardMaterial({color: 0x475569, roughness: 0.6, clippingPlanes: [below]}));

  for (const item of items.filter((entry) => !entry.hidden)) {
    const height = item.dimensions.height ?? 0.5;
    const mounted = mountingHeight(item, items, balustrade, ceilings);
    const own = pieces.get(item.id) ?? [];
    pieces.set(item.id, own);
    const place = (object: THREE.Object3D, base: number) => {
      object.position.set(item.placement.x, base, item.placement.y);
      object.rotation.y = (-item.placement.rotation * Math.PI) / 180;
      object.userData.itemId = item.id;
      own.push(object);
      group.add(object);
    };

    if (onParapet(item)) {
      place(buildItemObject(item, {track, mediaUrl, display}, onChange), Math.max(0, mounted - parapetDrop));
      continue;
    }

    // Solid where it is below the cut. The adaptation is applied again when
    // the model arrives, as it replaces the shape.
    if (mounted < cutHeight) {
      const solid = buildItemObject(item, {track, mediaUrl, display}, () => {
        clipToCut(solid);
        onChange?.();
      });
      clipToCut(solid);
      place(solid, mounted);
    }
    // Faint where it is above.
    if (mounted + height > cutHeight + MIN_GHOST) {
      const ghost = buildItemObject(item, {track, mediaUrl, display}, () => {
        asGhost(ghost);
        onChange?.();
      });
      asGhost(ghost);
      place(ghost, mounted);
      ghosts.push(ghost);
    }

    // A pendant's cord, up to the cut like the pendant.
    const cord = item.attachment ? null : hangingCord(item, mounted, ceilings);
    if (cord && cord.from < cutHeight) {
      const line = new THREE.Mesh(track(new THREE.CylinderGeometry(0.008, 0.008, cord.to - cord.from, 6)), cordMaterial);
      line.position.set(item.placement.x, (cord.from + cord.to) / 2, item.placement.y);
      line.userData.itemId = item.id;
      own.push(line);
      group.add(line);
    }
  }

  return {
    group,
    floors,
    highlights,
    ghosts,
    pieces,
    dispose() {
      for (const thing of disposables) thing.dispose();
    },
  };
}
