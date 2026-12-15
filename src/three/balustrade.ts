/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The terrace's outer edge as meshes, for both 3D scenes: a glass panel, a
 * solid wall, or a railing of bars between a bottom rail and a handrail,
 * standing on a wall in the combined case.
 *
 * Plan (x, y) is world (x, _, y), with world +y up, as in the scenes.
 */

import * as THREE from 'three';
import {balustradeTop} from '../data/terrace';
import {Point2D} from '../types/floorplan';
import {Balustrade} from '../types/terrace';

export interface BalustradeMaterials {
  glass: THREE.Material;
  wall: THREE.Material;
  metal: THREE.Material;
}

/** Centre-to-centre spacing of the bars: under the 11 cm gap a child cannot pass. */
const BAR_SPACING = 0.12;
const BAR_SIZE = 0.022;
const HANDRAIL = {height: 0.045, width: 0.06};
const BOTTOM_RAIL = {offset: 0.06, height: 0.03, width: 0.03};

/**
 * Adds one stretch of balustrade along `start`→`end` to `group`. Geometry
 * goes through `track` so the scene can dispose of it.
 */
export function addBalustrade(
  group: THREE.Group,
  start: Point2D,
  end: Point2D,
  thickness: number,
  balustrade: Balustrade,
  materials: BalustradeMaterials,
  track: <T extends THREE.BufferGeometry>(geometry: T) => T,
): void {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy);
  if (length < 0.02) return;

  const ux = dx / length;
  const uy = dy / length;
  const angle = Math.atan2(-dy, dx);
  const top = balustradeTop(balustrade);

  /** A box running the length of the stretch, between two heights. */
  const run = (bottom: number, height: number, width: number, material: THREE.Material, shadow = true) => {
    if (height <= 0.005) return;
    const mesh = new THREE.Mesh(track(new THREE.BoxGeometry(length, height, width)), material);
    mesh.position.set(start.x + (ux * length) / 2, bottom + height / 2, start.y + (uy * length) / 2);
    mesh.rotation.y = angle;
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    group.add(mesh);
  };

  /** Vertical bars, a bottom rail and a handrail between two heights. */
  const railing = (from: number, to: number) => {
    const count = Math.max(2, Math.round(length / BAR_SPACING));
    const barHeight = to - from - HANDRAIL.height;
    if (barHeight > 0.01) {
      // One geometry shared by every bar, so the scene disposes it once.
      const geometry = track(new THREE.BoxGeometry(BAR_SIZE, barHeight, BAR_SIZE));
      for (let i = 0; i <= count; i++) {
        const t = (length * i) / count;
        const bar = new THREE.Mesh(geometry, materials.metal);
        bar.position.set(start.x + ux * t, from + barHeight / 2, start.y + uy * t);
        bar.castShadow = true;
        group.add(bar);
      }
    }
    run(from + BOTTOM_RAIL.offset, BOTTOM_RAIL.height, BOTTOM_RAIL.width, materials.metal);
    run(to - HANDRAIL.height, HANDRAIL.height, HANDRAIL.width, materials.metal);
  };

  switch (balustrade.kind) {
    case 'glass':
      run(0, top - HANDRAIL.height, thickness, materials.glass, false);
      run(top - HANDRAIL.height, HANDRAIL.height, HANDRAIL.width, materials.metal);
      break;
    case 'solid':
      run(0, top, thickness, materials.wall);
      break;
    case 'bars':
      railing(0, top);
      break;
    case 'solidRailing':
      run(0, balustrade.height, thickness, materials.wall);
      railing(balustrade.height, top);
      break;
  }
}

/** The bare-metal look of a railing. */
export function railingMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({color: 0x2f343b, metalness: 0.6, roughness: 0.4});
}
