/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Movement rules for walking through the flat.
 *
 * Two things keep the viewer honest: they must stay inside some room, and
 * they may only cross a wall where there is something to walk through. Rooms
 * that sit edge to edge (the kitchen opening off the living room) are
 * therefore freely connected, while rooms separated by a wall are reachable
 * only through their door.
 */

import {APARTMENT_DATA, findRoomAt, isPointInPolygon} from './floorplanData';
import {Opening, Point2D, RoomData, WallSegment} from '../types/floorplan';

/** How far from an opening a wall crossing still counts as going through it. */
const OPENING_TOLERANCE = 0.4;

/**
 * Openings you can actually walk through.
 *
 * Doors and plain openings obviously. Also full-height glazing: the balcony
 * "windows" are terrace doors — the plan records them as windows, but a zero
 * sill and a 2.2 m head is a door you step through.
 */
export function isPassable(opening: Opening): boolean {
  if (opening.type === 'door' || opening.type === 'opening') return true;
  return (opening.sillHeight ?? 1) <= 0.05 && (opening.height ?? 0) >= 1.8;
}

export function passableOpenings(): Opening[] {
  return APARTMENT_DATA.openings.filter(isPassable);
}

/** Walls that actually stop you. Balcony parapets are low enough to see over
 *  but still not walked through, so they count too. */
export function blockingWalls(): WallSegment[] {
  return APARTMENT_DATA.walls;
}

/** Projection of a point onto a segment: how far along, and how far off. */
function projectOnSegment(point: Point2D, a: Point2D, b: Point2D): {t: number; distance: number} {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  const raw = lengthSq === 0 ? 0 : ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSq;
  const t = Math.max(0, Math.min(1, raw));
  return {t: raw, distance: Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy))};
}

function distanceToSegment(point: Point2D, a: Point2D, b: Point2D): number {
  return projectOnSegment(point, a, b).distance;
}

/** Half the thickest wall, plus a little slack for standing in the reveal. */
const DOORWAY_DEPTH = 0.45;

/**
 * True while standing in a doorway.
 *
 * Room polygons are the usable floor, so the wall between two rooms is inside
 * neither of them. Without this the threshold is a no-man's-land and a door
 * can only be crossed by a single stride long enough to clear the whole wall —
 * which is to say, not on foot.
 */
export function inDoorway(point: Point2D): boolean {
  return passableOpenings().some((opening) => {
    const {t, distance} = projectOnSegment(point, opening.start, opening.end);
    // Between the jambs, not squeezing past them.
    return t >= 0 && t <= 1 && distance <= DOORWAY_DEPTH;
  });
}

/** Intersection point of two segments, or null when they do not cross. */
function segmentIntersection(p1: Point2D, p2: Point2D, p3: Point2D, p4: Point2D): Point2D | null {
  const d1x = p2.x - p1.x;
  const d1y = p2.y - p1.y;
  const d2x = p4.x - p3.x;
  const d2y = p4.y - p3.y;

  const denominator = d1x * d2y - d1y * d2x;
  if (Math.abs(denominator) < 1e-12) return null; // parallel

  const t = ((p3.x - p1.x) * d2y - (p3.y - p1.y) * d2x) / denominator;
  const u = ((p3.x - p1.x) * d1y - (p3.y - p1.y) * d1x) / denominator;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;

  return {x: p1.x + t * d1x, y: p1.y + t * d1y};
}

export function isInsideApartment(point: Point2D): boolean {
  return APARTMENT_DATA.rooms.some((room) => isPointInPolygon(point, room.polygon));
}

/** Somewhere the viewer may stand: in a room, or in a doorway between two. */
export function isStandable(point: Point2D): boolean {
  return isInsideApartment(point) || inDoorway(point);
}

/**
 * May the viewer step from `from` to `to`?
 *
 * @returns true when the destination is inside the flat and the path does not
 *   cross a wall anywhere other than a door or terrace door.
 */
export function canMove(from: Point2D, to: Point2D): boolean {
  if (!isStandable(to)) return false;

  const openings = passableOpenings();

  for (const wall of blockingWalls()) {
    const hit = segmentIntersection(from, to, wall.start, wall.end);
    if (!hit) continue;

    const throughOpening = openings.some(
      (opening) => distanceToSegment(hit, opening.start, opening.end) <= OPENING_TOLERANCE,
    );
    if (!throughOpening) return false;
  }

  return true;
}

/**
 * Moves as far as the rules allow, sliding along a wall rather than stopping
 * dead — walking into a corner at an angle should still let you move.
 */
export function resolveMove(from: Point2D, to: Point2D): Point2D {
  if (canMove(from, to)) return to;

  const alongX = {x: to.x, y: from.y};
  if (alongX.x !== from.x && canMove(from, alongX)) return alongX;

  const alongY = {x: from.x, y: to.y};
  if (alongY.y !== from.y && canMove(from, alongY)) return alongY;

  return from;
}

export function roomAt(point: Point2D): RoomData | null {
  return findRoomAt(point);
}

/**
 * Every room reachable on foot from a starting point, by flood fill.
 *
 * Exists so the walkthrough can be checked for the property that matters:
 * that you can actually get everywhere.
 */
export function reachableRooms(start: Point2D, step = 0.1): Set<string> {
  const found = new Set<string>();
  // Each point is known by how many steps it is from the start, not by its
  // coordinates rounded to the grid: a start halfway between two grid lines
  // (7.85 m, say) would round its neighbours together and stop the fill.
  const at = (i: number, j: number): Point2D => ({x: start.x + i * step, y: start.y + j * step});
  const seen = new Set<string>(['0:0']);
  const queue: Array<[number, number]> = [[0, 0]];

  for (let head = 0; head < queue.length; head++) {
    const [i, j] = queue[head];
    const current = at(i, j);
    const room = findRoomAt(current);
    if (room) found.add(room.id);

    for (const [di, dj] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const id = `${i + di}:${j + dj}`;
      if (seen.has(id)) continue;
      seen.add(id);
      if (canMove(current, at(i + di, j + dj))) queue.push([i + di, j + dj]);
    }
  }

  return found;
}
