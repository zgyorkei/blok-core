/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Room ceilings for the 3D scenes, each at its room's own height.
 *
 * Drawn double-sided: a ceiling is only ever seen from below, and a one-sided
 * plane facing the wrong way is simply not there, which reads as a hole in
 * the room both to a person and to an image model given the frame.
 */

import * as THREE from 'three';
import {APARTMENT_DATA} from '../data/floorplanData';
import {Point2D} from '../types/floorplan';

/**
 * How far a ceiling reaches past its room's outline. The outlines run along
 * wall centrelines, give or take a few centimetres; this closes the slits
 * where one stops short of the wall face, and stays inside even the thinnest
 * partition where it does not.
 */
const OUTSET = 0.03;

type Track = <T extends THREE.BufferGeometry | THREE.Material>(thing: T) => T;

/** The outline without repeated points, which carry no edge to offset. */
function distinct(points: Point2D[]): Point2D[] {
  const out: Point2D[] = [];
  for (const point of points) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(point.x - last.x, point.y - last.y) > 1e-6) out.push(point);
  }
  const first = out[0];
  const last = out[out.length - 1];
  if (out.length > 1 && Math.hypot(first.x - last.x, first.y - last.y) <= 1e-6) out.pop();
  return out;
}

/** The outline moved `distance` outward, edge by edge, with mitred corners. */
export function outsetPolygon(points: Point2D[], distance: number): Point2D[] {
  const polygon = distinct(points);
  const n = polygon.length;
  if (n < 3) return polygon;

  let twiceArea = 0;
  for (let i = 0; i < n; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % n];
    twiceArea += a.x * b.y - b.x * a.y;
  }
  const sign = twiceArea > 0 ? 1 : -1;

  const outward = (a: Point2D, b: Point2D) => {
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return {x: (sign * (b.y - a.y)) / length, y: (-sign * (b.x - a.x)) / length};
  };

  return polygon.map((point, i) => {
    const before = outward(polygon[(i - 1 + n) % n], point);
    const after = outward(point, polygon[(i + 1) % n]);
    const dot = before.x * after.x + before.y * after.y;
    // A mitre through a near-reversal would shoot off to infinity.
    const scale = distance / Math.max(0.2, 1 + dot);
    return {x: point.x + (before.x + after.x) * scale, y: point.y + (before.y + after.y) * scale};
  });
}

/**
 * Adds a room's ceiling at `height`. Where the flat's walls run higher, to
 * `top`, the drop down to this ceiling is closed with vertical faces along its
 * edges: hidden inside the walls, and the bulkhead you see across an opening
 * into a lower room.
 */
export function addCeiling(
  group: THREE.Group,
  outline: Point2D[],
  height: number,
  top: number,
  material: THREE.Material,
  track: Track,
  outset = OUTSET,
): void {
  const polygon = outset ? outsetPolygon(outline, outset) : distinct(outline);
  if (polygon.length < 3) return;

  // Plan y goes straight to world z: rotating +90° about x maps the shape's
  // y onto z without mirroring it.
  const geometry = track(new THREE.ShapeGeometry(new THREE.Shape(polygon.map((p) => new THREE.Vector2(p.x, p.y)))));
  geometry.rotateX(Math.PI / 2);
  const ceiling = new THREE.Mesh(geometry, material);
  ceiling.position.y = height;
  // The building goes on above: the sun comes in through the windows, never through the ceiling.
  ceiling.castShadow = true;
  group.add(ceiling);

  const drop = top - height;
  if (drop <= 0.005) return;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length < 0.01) continue;
    const face = new THREE.Mesh(track(new THREE.PlaneGeometry(length, drop)), material);
    face.position.set((a.x + b.x) / 2, height + drop / 2, (a.y + b.y) / 2);
    face.rotation.y = Math.atan2(-(b.y - a.y), b.x - a.x);
    group.add(face);
  }
}

/**
 * The flat's own footprint: the box around the centrelines of its walls,
 * leaving out the terrace edge. The terrace meets the facade on those
 * centrelines, so a ceiling over this stops inside the facade walls instead
 * of roofing the terrace. Corners of the box outside the flat lie behind its
 * party walls, where no view reaches.
 */
export function flatFootprint(): Point2D[] {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const wall of APARTMENT_DATA.walls) {
    if (wall.type === 'balcony_parapet') continue;
    for (const point of [wall.start, wall.end]) {
      minX = Math.min(minX, point.x);
      maxX = Math.max(maxX, point.x);
      minY = Math.min(minY, point.y);
      maxY = Math.max(maxY, point.y);
    }
  }
  return [
    {x: minX, y: minY},
    {x: maxX, y: minY},
    {x: maxX, y: maxY},
    {x: minX, y: maxY},
  ];
}

/** White, matte, and seen from either side. */
export function ceilingMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({color: 0xffffff, roughness: 1, side: THREE.DoubleSide});
}
