/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The flat's walls in 3D, from the plan's wall segments: each split around
 * the openings it holds, a lintel over each and a wall under each sill, glass
 * in the windows, and the openings standing in the gaps between segments, as
 * most of a derived plan's do, closed across in the same way. The terrace
 * edge is built as what the project says it is, and a room's edge the plan
 * has no wall along is closed (data/closingWalls.ts).
 *
 * Shared by the walkthrough, which builds the walls to the ceiling, and the
 * axonometric, which builds them to its cut, so their cut tops are solid.
 */

import * as THREE from 'three';
import {closingWalls} from '../data/closingWalls';
import {APARTMENT_DATA} from '../data/floorplanData';
import {openingHeights, openingsInGaps, openingsOnWall} from '../data/openings';
import {Point2D} from '../types/floorplan';
import {Balustrade} from '../types/terrace';
import {addBalustrade} from './balustrade';

export interface WallMaterials {
  wall: THREE.Material;
  glass: THREE.Material;
  metal: THREE.Material;
}

export interface WallOptions {
  /** How high the walls run: the tallest ceiling. */
  height: number;
  /** Where they stop, at or below `height`: a cut, as the axonometric makes. */
  top?: number;
  balustrade: Balustrade;
  materials: WallMaterials;
  track: <T extends THREE.BufferGeometry | THREE.Material>(thing: T) => T;
  /** Openings a door stands in (a scene part's openings, see ./sceneParts): a balcony door's, glazed in its own leaf, gets no pane of the wall's. */
  doors?: ReadonlySet<string>;
}

function projectOnAxis(point: Point2D, origin: Point2D, ux: number, uy: number) {
  return (point.x - origin.x) * ux + (point.y - origin.y) * uy;
}

export function addWalls(group: THREE.Group, {height, top = height, balustrade, materials, track, doors}: WallOptions): void {
  const limit = Math.min(height, top);

  for (const wall of APARTMENT_DATA.walls) {
    const dx = wall.end.x - wall.start.x;
    const dy = wall.end.y - wall.start.y;
    const length = Math.hypot(dx, dy);
    if (length < 0.02) continue;

    const ux = dx / length;
    const uy = dy / length;
    const angle = Math.atan2(-dy, dx);
    const thickness = Math.max(0.06, wall.thickness);

    // The terrace edge is waist-height and made of whatever the project says;
    // everything else is solid and runs to the ceiling, or the cut.
    if (wall.type === 'balcony_parapet') {
      addBalustrade(group, wall.start, wall.end, thickness, balustrade, materials, track);
      continue;
    }

    /** Places a slab spanning [t0, t1] along the wall, between two heights, cut at the top. */
    const slab = (t0: number, t1: number, bottom: number, upTo: number, material: THREE.Material) => {
      const span = t1 - t0;
      const topOf = Math.min(upTo, limit);
      if (span <= 0.01 || topOf - bottom <= 0.01) return;
      const mesh = new THREE.Mesh(track(new THREE.BoxGeometry(span, topOf - bottom, thickness)), material);
      const centre = t0 + span / 2;
      mesh.position.set(wall.start.x + ux * centre, (bottom + topOf) / 2, wall.start.y + uy * centre);
      mesh.rotation.y = angle;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    };

    const holes = openingsOnWall(wall)
      .map((opening) => {
        const a = projectOnAxis(opening.start, wall.start, ux, uy);
        const b = projectOnAxis(opening.end, wall.start, ux, uy);
        const {sill, head} = openingHeights(opening);
        return {
          t0: Math.max(0, Math.min(a, b)),
          t1: Math.min(length, Math.max(a, b)),
          sill,
          head: Math.min(height, head),
          isWindow: opening.type === 'window' && !doors?.has(opening.id),
        };
      })
      .filter((hole) => hole.t1 > hole.t0)
      .sort((a, b) => a.t0 - b.t0);

    let cursor = 0;
    for (const hole of holes) {
      slab(cursor, hole.t0, 0, height, materials.wall); // solid before the hole
      if (hole.sill > 0.01) slab(hole.t0, hole.t1, 0, hole.sill, materials.wall); // under a window
      if (hole.head < height) slab(hole.t0, hole.t1, hole.head, height, materials.wall); // lintel
      const glassTop = Math.min(hole.head, limit);
      if (hole.isWindow && glassTop - hole.sill > 0.01) {
        // Glazing fills the hole; a doorway is left open so you can walk it.
        const glass = new THREE.Mesh(track(new THREE.PlaneGeometry(hole.t1 - hole.t0, glassTop - hole.sill)), materials.glass);
        const centre = hole.t0 + (hole.t1 - hole.t0) / 2;
        glass.position.set(wall.start.x + ux * centre, (hole.sill + glassTop) / 2, wall.start.y + uy * centre);
        glass.rotation.y = angle;
        group.add(glass);
      }
      cursor = Math.max(cursor, hole.t1);
    }
    slab(cursor, length, 0, height, materials.wall); // remainder
  }

  // Most of the plan's openings sit where a wall stops at the jambs, so no
  // wall above holds them. Their wall is continued across: a lintel up to the
  // ceiling, a wall under a sill, and the glass in between.
  for (const gap of openingsInGaps()) {
    const dx = gap.end.x - gap.start.x;
    const dy = gap.end.y - gap.start.y;
    const span = Math.hypot(dx, dy);
    if (span < 0.02) continue;
    const angle = Math.atan2(-dy, dx);
    const mid = {x: (gap.start.x + gap.end.x) / 2, y: (gap.start.y + gap.end.y) / 2};
    const head = Math.min(height, gap.head);

    const fill = (bottom: number, upTo: number) => {
      const topOf = Math.min(upTo, limit);
      if (topOf - bottom <= 0.01) return;
      const mesh = new THREE.Mesh(track(new THREE.BoxGeometry(span, topOf - bottom, gap.thickness)), materials.wall);
      mesh.position.set(mid.x, (bottom + topOf) / 2, mid.y);
      mesh.rotation.y = angle;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    };
    fill(head, height);
    if (gap.sill > 0.01) fill(0, gap.sill);

    const glassTop = Math.min(head, limit);
    if (gap.opening.type === 'window' && !doors?.has(gap.opening.id) && glassTop > gap.sill + 0.01) {
      const glass = new THREE.Mesh(track(new THREE.PlaneGeometry(span, glassTop - gap.sill)), materials.glass);
      glass.position.set(mid.x, (gap.sill + glassTop) / 2, mid.y);
      glass.rotation.y = angle;
      group.add(glass);
    }
  }

  // The walls the rooms show and the plan lacks, a party wall the drawing drew
  // as a hatched fill say: solid, floor to ceiling.
  for (const wall of closingWalls()) {
    const dx = wall.end.x - wall.start.x;
    const dy = wall.end.y - wall.start.y;
    const span = Math.hypot(dx, dy);
    if (span < 0.02 || limit <= 0.01) continue;
    const mesh = new THREE.Mesh(track(new THREE.BoxGeometry(span, limit, wall.thickness)), materials.wall);
    mesh.position.set((wall.start.x + wall.end.x) / 2, limit / 2, (wall.start.y + wall.end.y) / 2);
    mesh.rotation.y = Math.atan2(-dy, dx);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
}
