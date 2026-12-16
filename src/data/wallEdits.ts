/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Changing a project's walls once its plan is in use: a wall moved, turned
 * into another kind, made thicker, taken out, or one added, when something
 * comes to light the drawing got wrong. The walls as read from the drawing
 * stay in the project's plan; the changed list is kept beside them
 * (ProjectContent.editedWalls), so going back to the drawing's is one step.
 *
 * A drawing's wall can be a piece of several segments under one outline. A
 * changed segment, and the rest of its piece, give up the outline and are
 * drawn as plain rectangles from their centre lines, which is all an edit
 * knows of them.
 */

import {FloorPlanModel, Point2D, WallSegment} from '../types/floorplan';

export type WallType = WallSegment['type'];

/** What each kind of wall is, by default, when one is made or turned into it. */
export const WALL_KINDS: Record<WallType, {label: string; thickness: number; material?: string; loadBearing: boolean}> = {
  exterior: {label: 'Exterior wall', thickness: 0.3, material: 'masonry', loadBearing: true},
  party_wall: {label: 'Party wall', thickness: 0.25, material: 'masonry', loadBearing: true},
  interior_partition: {label: 'Partition', thickness: 0.1, material: 'partition', loadBearing: false},
  balcony_parapet: {label: 'Terrace edge', thickness: 0.15, loadBearing: false},
};

/** The thinnest and thickest a wall may be made, and the shortest. */
export const MIN_THICKNESS = 0.03;
export const MAX_THICKNESS = 1;
export const MIN_WALL_LENGTH = 0.05;

/** The plan with these walls in place of its own; the plan itself when none were changed. */
export function withWalls(plan: FloorPlanModel, walls: WallSegment[] | null): FloorPlanModel {
  return walls ? {...plan, walls} : plan;
}

/** A wall's own length, end to end. */
export function wallLength(wall: Pick<WallSegment, 'start' | 'end'>): number {
  return Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
}

const round = (value: number, step: number) => Number((Math.round(value / step) * step).toFixed(4));

/** Gives up the drawing's outline for these pieces, and the pieces themselves, so their segments are drawn from their own lines. */
function loosen(walls: WallSegment[], pieces: Set<string>): WallSegment[] {
  if (pieces.size === 0) return walls;
  return walls.map((wall) => {
    if (!wall.piece || !pieces.has(wall.piece)) return wall;
    const rest = {...wall};
    delete rest.piece;
    delete rest.outline;
    return rest;
  });
}

/** The walls with one changed: its ends, thickness, kind or bearing; its piece drawn from lines from now on. */
export function changeWall(walls: WallSegment[], id: string, patch: Partial<Omit<WallSegment, 'id'>>): WallSegment[] {
  const source = walls.find((wall) => wall.id === id);
  if (!source) return walls;
  const changed = walls.map((wall) => {
    if (wall.id !== id) return wall;
    const next = {...wall, ...patch};
    next.thickness = Math.max(MIN_THICKNESS, Math.min(MAX_THICKNESS, next.thickness));
    // Its kind or bearing set by hand: no longer as the drawing told it.
    if ('type' in patch || 'isLoadBearing' in patch || 'material' in patch) {
      delete next.typedBy;
      delete next.layer;
    }
    return next;
  });
  const loosened = loosen(changed, new Set(source.piece ? [source.piece] : []));
  // Its own outline goes too, though it had no piece.
  return loosened.map((wall) => {
    if (wall.id !== id || !wall.outline) return wall;
    const rest = {...wall};
    delete rest.outline;
    return rest;
  });
}

/** The walls with one turned into another kind, with that kind's material and bearing; its thickness kept. */
export function retypeWall(walls: WallSegment[], id: string, type: WallType): WallSegment[] {
  const kind = WALL_KINDS[type];
  const source = walls.find((wall) => wall.id === id);
  if (!source) return walls;
  const rest: WallSegment = {...source};
  delete rest.material;
  return changeWall(
    walls.map((wall) => (wall.id === id ? rest : wall)),
    id,
    {type, isLoadBearing: kind.loadBearing, ...(kind.material ? {material: kind.material} : {})},
  );
}

/** The walls without one; the rest of its piece drawn from lines. */
export function removeWall(walls: WallSegment[], id: string): WallSegment[] {
  const source = walls.find((wall) => wall.id === id);
  if (!source) return walls;
  return loosen(
    walls.filter((wall) => wall.id !== id),
    new Set(source.piece ? [source.piece] : []),
  );
}

/** An id no wall has: e1, e2, … */
export function newWallId(walls: WallSegment[]): string {
  const taken = new Set(walls.map((wall) => wall.id));
  let n = 1;
  while (taken.has(`e${n}`)) n++;
  return `e${n}`;
}

/** A new wall of a kind between two points, at that kind's usual thickness. */
export function newWall(walls: WallSegment[], start: Point2D, end: Point2D, type: WallType = 'interior_partition', thickness?: number): WallSegment {
  const kind = WALL_KINDS[type];
  return {
    id: newWallId(walls),
    start: {x: round(start.x, 0.001), y: round(start.y, 0.001)},
    end: {x: round(end.x, 0.001), y: round(end.y, 0.001)},
    thickness: thickness ?? kind.thickness,
    type,
    isLoadBearing: kind.loadBearing,
    ...(kind.material ? {material: kind.material} : {}),
  };
}

/** The walls with a wall added. */
export function addWall(walls: WallSegment[], wall: WallSegment): WallSegment[] {
  return [...walls, wall];
}

/**
 * Where a dragged end lands: on the nearest end of another wall within reach,
 * else on the nearest point along another wall's centre line within reach,
 * else on the grid. With `along`, kept on the line from the wall's other end
 * at a multiple of 15° from it.
 */
export function snapEnd(
  point: Point2D,
  walls: WallSegment[],
  options: {exclude?: string; reach: number; grid: number; from?: Point2D; along?: boolean},
): {point: Point2D; snapped: 'end' | 'line' | 'grid'} {
  let target = point;
  if (options.along && options.from) {
    const dx = point.x - options.from.x;
    const dy = point.y - options.from.y;
    const length = Math.hypot(dx, dy);
    const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 12)) * (Math.PI / 12);
    target = {x: options.from.x + Math.cos(angle) * length, y: options.from.y + Math.sin(angle) * length};
  }
  let best: {point: Point2D; distance: number} | null = null;
  for (const wall of walls) {
    if (wall.id === options.exclude) continue;
    for (const end of [wall.start, wall.end]) {
      const distance = Math.hypot(end.x - target.x, end.y - target.y);
      if (distance <= options.reach && (!best || distance < best.distance)) best = {point: end, distance};
    }
  }
  if (best) return {point: {...best.point}, snapped: 'end'};
  for (const wall of walls) {
    if (wall.id === options.exclude) continue;
    const length = wallLength(wall);
    if (length === 0) continue;
    const ux = (wall.end.x - wall.start.x) / length;
    const uy = (wall.end.y - wall.start.y) / length;
    const t = Math.max(0, Math.min(length, (target.x - wall.start.x) * ux + (target.y - wall.start.y) * uy));
    const onLine = {x: wall.start.x + ux * t, y: wall.start.y + uy * t};
    const distance = Math.hypot(onLine.x - target.x, onLine.y - target.y);
    if (distance <= options.reach && (!best || distance < best.distance)) best = {point: onLine, distance};
  }
  if (best) return {point: {x: round(best.point.x, 0.001), y: round(best.point.y, 0.001)}, snapped: 'line'};
  if (options.along) return {point: {x: round(target.x, 0.001), y: round(target.y, 0.001)}, snapped: 'grid'};
  return {point: {x: round(target.x, options.grid), y: round(target.y, options.grid)}, snapped: 'grid'};
}

/** A wall moved whole by so much, on the grid. */
export function movedWall(wall: WallSegment, dx: number, dy: number, grid: number): Pick<WallSegment, 'start' | 'end'> {
  const sx = round(wall.start.x + dx, grid);
  const sy = round(wall.start.y + dy, grid);
  return {
    start: {x: sx, y: sy},
    end: {x: Number((wall.end.x + (sx - wall.start.x)).toFixed(4)), y: Number((wall.end.y + (sy - wall.start.y)).toFixed(4))},
  };
}

/** How the walls differ from the drawing's: changed, added and taken out, by id. */
export function wallChanges(original: WallSegment[], walls: WallSegment[] | null): {changed: number; added: number; removed: number} {
  if (!walls) return {changed: 0, added: 0, removed: 0};
  const before = new Map(original.map((wall) => [wall.id, wall]));
  const after = new Set(walls.map((wall) => wall.id));
  let changed = 0;
  let added = 0;
  for (const wall of walls) {
    const was = before.get(wall.id);
    if (!was) added++;
    else if (
      was.start.x !== wall.start.x ||
      was.start.y !== wall.start.y ||
      was.end.x !== wall.end.x ||
      was.end.y !== wall.end.y ||
      was.thickness !== wall.thickness ||
      was.type !== wall.type ||
      was.isLoadBearing !== wall.isLoadBearing
    ) {
      changed++;
    }
  }
  const removed = original.filter((wall) => !after.has(wall.id)).length;
  return {changed, added, removed};
}
