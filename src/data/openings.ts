/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Doors and windows against the walls they sit in.
 *
 * The plan has two kinds. Some openings lie inside a wall segment, which is
 * then split around them. Most lie in a gap the plan leaves between two
 * segments, which is how a drawing shows an opening: the wall stops at the
 * jambs. Nothing then stands above or below such an opening, so the wall it
 * belongs to is continued across it here, above the head and below the sill,
 * at that wall's own thickness.
 */

import {APARTMENT_DATA} from './floorplanData';
import {Opening, Point2D, WallSegment} from '../types/floorplan';

/** How far off a wall an opening may sit and still belong to it. */
const OPENING_MATCH = 0.45;
/** How far an opening's end may be from a wall's end for that wall to be its jamb. */
const JAMB_REACH = 0.3;
/** Thickness for an opening whose wall cannot be found: an ordinary partition. */
const PARTITION = 0.12;

const walls = () => APARTMENT_DATA.walls.filter((wall) => wall.type !== 'balcony_parapet');

function perpendicularDistance(point: Point2D, a: Point2D, b: Point2D) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSq));
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
}

const unit = (a: Point2D, b: Point2D) => {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  return length < 1e-6 ? null : {x: (b.x - a.x) / length, y: (b.y - a.y) / length, length};
};

/** Whether two segments run the same way: the cross product of their directions is near zero. */
function parallel(a: {x: number; y: number}, b: {x: number; y: number}) {
  return Math.abs(a.x * b.y - a.y * b.x) < 0.2;
}

/** Openings belonging to a wall: close to it, and running the same way. */
export function openingsOnWall(wall: WallSegment): Opening[] {
  const w = unit(wall.start, wall.end);
  if (!w) return [];
  return APARTMENT_DATA.openings.filter((opening) => {
    const centre = {x: (opening.start.x + opening.end.x) / 2, y: (opening.start.y + opening.end.y) / 2};
    if (perpendicularDistance(centre, wall.start, wall.end) > OPENING_MATCH) return false;
    const o = unit(opening.start, opening.end);
    return o !== null && parallel(w, o);
  });
}

/** Sill and head of an opening, before any ceiling clips the head. */
export function openingHeights(opening: Opening): {sill: number; head: number} {
  const isWindow = opening.type === 'window';
  const sill = isWindow ? opening.sillHeight ?? 0.9 : 0;
  return {sill, head: sill + (opening.height ?? (isWindow ? 1.4 : 2.1))};
}

/** Where along a wall an opening falls, in metres from its start, clipped to the wall. */
export function spanOnWall(opening: Opening, wall: WallSegment): {t0: number; t1: number} | null {
  const w = unit(wall.start, wall.end);
  if (!w) return null;
  const along = (point: Point2D) => (point.x - wall.start.x) * w.x + (point.y - wall.start.y) * w.y;
  const a = along(opening.start);
  const b = along(opening.end);
  const t0 = Math.max(0, Math.min(a, b));
  const t1 = Math.min(w.length, Math.max(a, b));
  return t1 - t0 > 0.01 ? {t0, t1} : null;
}

/** An opening in a gap between walls, and the line and thickness to continue its wall at. */
export interface GapOpening {
  opening: Opening;
  /** The opening's ends, moved onto its wall's centreline when it sits within that wall. */
  start: Point2D;
  end: Point2D;
  thickness: number;
  sill: number;
  head: number;
}

/**
 * The wall an opening in a gap belongs to: running the same way, in line with
 * it, and ending at one of its jambs. The nearest such wall, or null.
 */
function jambWall(opening: Opening): {wall: WallSegment; offset: number} | null {
  const o = unit(opening.start, opening.end);
  if (!o) return null;
  let best: {wall: WallSegment; offset: number; reach: number} | null = null;
  for (const wall of walls()) {
    const w = unit(wall.start, wall.end);
    if (!w || !parallel(w, o)) continue;
    // Signed distance of the opening's line from the wall's, across the wall.
    const offset = (opening.start.x - wall.start.x) * -w.y + (opening.start.y - wall.start.y) * w.x;
    if (Math.abs(offset) > OPENING_MATCH) continue;
    const reach = Math.min(
      ...[opening.start, opening.end].flatMap((end) =>
        [wall.start, wall.end].map((point) => Math.hypot(end.x - point.x, end.y - point.y)),
      ),
    );
    if (reach > JAMB_REACH + Math.abs(offset)) continue;
    if (!best || reach < best.reach) best = {wall, offset, reach};
  }
  return best && {wall: best.wall, offset: best.offset};
}

/**
 * Openings no wall segment holds: each with the line, thickness and heights
 * to continue its wall across it. An opening within its wall's thickness is
 * moved onto the wall's centreline and takes its thickness; one standing off
 * to the side of its jamb, a door beside a column say, keeps its own line and
 * gets a partition's thickness instead of the column's.
 */
export function openingsInGaps(): GapOpening[] {
  const held = new Set<string>();
  for (const wall of walls()) {
    for (const opening of openingsOnWall(wall)) {
      if (spanOnWall(opening, wall)) held.add(opening.id);
    }
  }

  return APARTMENT_DATA.openings
    .filter((opening) => !held.has(opening.id))
    .map((opening) => {
      const {sill, head} = openingHeights(opening);
      const jamb = jambWall(opening);
      const within = jamb !== null && Math.abs(jamb.offset) < jamb.wall.thickness / 2;
      if (!jamb || !within) {
        return {opening, start: opening.start, end: opening.end, thickness: PARTITION, sill, head};
      }
      const w = unit(jamb.wall.start, jamb.wall.end)!;
      // Back across onto the centreline: the normal is (-w.y, w.x).
      const shift = (point: Point2D) => ({x: point.x + jamb.offset * w.y, y: point.y - jamb.offset * w.x});
      return {
        opening,
        start: shift(opening.start),
        end: shift(opening.end),
        thickness: jamb.wall.thickness,
        sill,
        head,
      };
    });
}
