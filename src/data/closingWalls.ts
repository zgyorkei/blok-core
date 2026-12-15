/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Walls a plan does not have but its rooms show it must.
 *
 * A derived plan's walls are what the drawing outlines as cut walls, and a
 * drawing does not always draw them alike: a party wall to the next flat may
 * be drawn as a hatched fill with hairline edges, which the deriving does not
 * take for a wall. The rooms still stop at it. So along each room's edge,
 * wherever no wall stands, no door or window is, no other room of the flat
 * lies straight behind it (an open-plan kitchen, say) and what does lie
 * behind is outside the flat, not a strip of its own floor that no room
 * claims, there is a wall nobody drew; the 3D views close the room with one,
 * rather than letting the view through to the street.
 */

import {APARTMENT_DATA, BALCONY_ROOM_ID, isPointInPolygon} from './floorplanData';
import {FloorPlanModel, Point2D} from '../types/floorplan';

export interface ClosingWall {
  start: Point2D;
  end: Point2D;
  thickness: number;
  /** The room whose edge it closes. */
  roomId: string;
}

/** Steps along a room's edge at which it is tested. */
const STEP = 0.05;
/** Stretches shorter than this are a jamb's return or a drawing's jog, not a missing wall. */
const MIN_RUN = 0.3;
/** How thick a closing wall is: a party wall, as most such are. */
const THICKNESS = 0.25;
/** A wall closer than this to the room's edge, beyond its half thickness, stands along it. */
const WALL_SLACK = 0.12;
/** A door or window this near the room's edge is in it. */
const OPENING_REACH = 0.4;
/**
 * A room this near beyond the edge shares it: another, as an open-plan
 * kitchen does, or this one again past a fin of wall a few centimetres thick
 * that the drawing has and the room runs round.
 */
const SHARED = 0.12;
/** The grid that tells the flat's inside from the outside: its cells' size. */
const CELL = 0.05;
/** A slit narrower than about twice this, between rooms and walls, is no way out of the flat. */
const SLIT = 0.04;
/** How far either side of its line a door or window shuts the way out. */
const OPENING_BAND = 0.2;
/** Where beyond an edge it is asked whether that is outside the flat. */
const BEYOND = [0.1, 0.2];

function distanceToSegment(p: Point2D, a: Point2D, b: Point2D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSq));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/**
 * Whether a wall stands at a room's edge here: one of the plan's, outlined
 * or as a centre line, or one this module closes it with. `out` points out of
 * the room. A render prompt names only the walls that are there, not a fin of
 * drawing the room's outline runs round.
 */
export function wallAt(point: Point2D, out: Point2D, plan: FloorPlanModel = APARTMENT_DATA): boolean {
  for (const wall of plan.walls) {
    if (wall.type === 'balcony_parapet') continue;
    if (distanceToSegment(point, wall.start, wall.end) <= wall.thickness / 2 + WALL_SLACK) return true;
    if (wall.outline && wall.outline.length >= 3) {
      for (const reach of [0.05, 0.12, 0.2]) {
        if (isPointInPolygon({x: point.x + out.x * reach, y: point.y + out.y * reach}, wall.outline)) return true;
      }
    }
  }
  return closingWalls(plan).some((wall) => distanceToSegment(point, wall.start, wall.end) <= wall.thickness / 2 + WALL_SLACK);
}

/**
 * Whether a point lies outside the flat: reachable from beyond the plan
 * without crossing one of its rooms, walls or openings. Floor no room claims
 * but the flat's rooms and walls shut in is inside, such as a strip left
 * between an open-plan hall and the living room it runs into.
 */
function outsideOf(plan: FloorPlanModel, rooms: FloorPlanModel['rooms'], walls: FloorPlanModel['walls']): (p: Point2D) => boolean {
  const points = [...rooms.flatMap((room) => room.polygon), ...walls.flatMap((wall) => [wall.start, wall.end])];
  if (points.length === 0) return () => true;
  const x0 = Math.min(...points.map((p) => p.x)) - 0.5;
  const y0 = Math.min(...points.map((p) => p.y)) - 0.5;
  const cols = Math.ceil((Math.max(...points.map((p) => p.x)) + 0.5 - x0) / CELL);
  const rows = Math.ceil((Math.max(...points.map((p) => p.y)) + 0.5 - y0) / CELL);
  const blocked = new Uint8Array(cols * rows);
  const centre = (col: number, row: number) => ({x: x0 + (col + 0.5) * CELL, y: y0 + (row + 0.5) * CELL});
  /** Marks every cell in the box round `around` that `test` says is shut. */
  const block = (around: Point2D[], reach: number, test: (p: Point2D) => boolean) => {
    const c0 = Math.max(0, Math.floor((Math.min(...around.map((p) => p.x)) - reach - x0) / CELL));
    const c1 = Math.min(cols - 1, Math.floor((Math.max(...around.map((p) => p.x)) + reach - x0) / CELL));
    const r0 = Math.max(0, Math.floor((Math.min(...around.map((p) => p.y)) - reach - y0) / CELL));
    const r1 = Math.min(rows - 1, Math.floor((Math.max(...around.map((p) => p.y)) + reach - y0) / CELL));
    for (let row = r0; row <= r1; row++) {
      for (let col = c0; col <= c1; col++) {
        if (!blocked[row * cols + col] && test(centre(col, row))) blocked[row * cols + col] = 1;
      }
    }
  };
  for (const room of rooms) {
    const polygon = room.polygon;
    block(polygon, SLIT, (p) => isPointInPolygon(p, polygon) || polygon.some((a, i) => distanceToSegment(p, a, polygon[(i + 1) % polygon.length]) <= SLIT));
  }
  for (const wall of walls) {
    block([wall.start, wall.end], wall.thickness / 2 + SLIT, (p) => distanceToSegment(p, wall.start, wall.end) <= wall.thickness / 2 + SLIT);
    const outline = wall.outline;
    if (outline && outline.length >= 3) block(outline, 0, (p) => isPointInPolygon(p, outline));
  }
  for (const opening of plan.openings) {
    block([opening.start, opening.end], OPENING_BAND + SLIT, (p) => distanceToSegment(p, opening.start, opening.end) <= OPENING_BAND + SLIT);
  }

  // Flood in from the edge of the grid, which is beyond everything.
  const outside = new Uint8Array(cols * rows);
  const queue: number[] = [];
  const visit = (index: number) => {
    if (blocked[index] || outside[index]) return;
    outside[index] = 1;
    queue.push(index);
  };
  for (let col = 0; col < cols; col++) {
    visit(col);
    visit((rows - 1) * cols + col);
  }
  for (let row = 0; row < rows; row++) {
    visit(row * cols);
    visit(row * cols + cols - 1);
  }
  for (let head = 0; head < queue.length; head++) {
    const index = queue[head];
    const col = index % cols;
    const row = (index - col) / cols;
    if (col > 0) visit(index - 1);
    if (col < cols - 1) visit(index + 1);
    if (row > 0) visit(index - cols);
    if (row < rows - 1) visit(index + cols);
  }
  return (p) => {
    const col = Math.floor((p.x - x0) / CELL);
    const row = Math.floor((p.y - y0) / CELL);
    return col < 0 || row < 0 || col >= cols || row >= rows || outside[row * cols + col] === 1;
  };
}

const cache = new WeakMap<FloorPlanModel, ClosingWall[]>();

/** The walls the active plan's rooms need and its walls lack. */
export function closingWalls(plan: FloorPlanModel = APARTMENT_DATA): ClosingWall[] {
  const known = cache.get(plan);
  if (known) return known;
  // Every terrace is outdoors, a flat's second as much as its first: its edge is a balustrade.
  const outdoors = (room: FloorPlanModel['rooms'][number]) => /^E\d+$/i.test(room.code) || (plan === APARTMENT_DATA && room.id === BALCONY_ROOM_ID);
  const walls = plan.walls.filter((wall) => wall.type !== 'balcony_parapet');
  const outlines = walls.map((wall) => wall.outline).filter((outline): outline is Point2D[] => Boolean(outline && outline.length >= 3));
  const indoor = plan.rooms.filter((room) => !outdoors(room));
  const outside = outsideOf(plan, indoor, walls);

  const walled = (p: Point2D, out: Point2D) =>
    walls.some((wall) => distanceToSegment(p, wall.start, wall.end) <= wall.thickness / 2 + WALL_SLACK) ||
    [0.05, 0.12, 0.2].some((reach) => {
      const beyond = {x: p.x + out.x * reach, y: p.y + out.y * reach};
      return outlines.some((outline) => isPointInPolygon(beyond, outline));
    });
  const opened = (p: Point2D) => plan.openings.some((opening) => distanceToSegment(p, opening.start, opening.end) <= OPENING_REACH);
  /**
   * How far beyond the edge the flat goes on: another room, or this one past
   * a thin fin of wall it runs round; null when nothing does within a wall's
   * thickness, the edge of the flat.
   */
  const resumes = (p: Point2D, out: Point2D): number | null => {
    for (let reach = 0.01; reach <= THICKNESS + 1e-9; reach += 0.01) {
      const beyond = {x: p.x + out.x * reach, y: p.y + out.y * reach};
      if (indoor.some((room) => isPointInPolygon(beyond, room.polygon))) return reach;
    }
    return null;
  };

  const found: ClosingWall[] = [];
  for (const room of indoor) {
    const polygon = room.polygon;
    for (let i = 0; i < polygon.length; i++) {
      const a = polygon[i];
      const b = polygon[(i + 1) % polygon.length];
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      if (length < MIN_RUN) continue;
      const u = {x: (b.x - a.x) / length, y: (b.y - a.y) / length};
      // Outward: the side of the edge the room is not on.
      let out = {x: u.y, y: -u.x};
      const mid = {x: (a.x + b.x) / 2, y: (a.y + b.y) / 2};
      if (isPointInPolygon({x: mid.x + out.x * 0.005, y: mid.y + out.y * 0.005}, polygon)) out = {x: -out.x, y: -out.y};

      // The edge's open stretches, in steps, each as thick as the gap behind it.
      let run: {start: number; thickness: number} | null = null;
      const close = (from: number, to: number, thickness: number) => {
        if (to - from < MIN_RUN) return;
        const offset = thickness / 2;
        // Run on past each end by its own thickness, round the corner into the wall there,
        // so no slit is left at the corner; but not into a doorway.
        const clear = (t: number) => !opened({x: a.x + u.x * t, y: a.y + u.y * t});
        const t0 = clear(from - thickness) ? from - thickness : from;
        const t1 = clear(to + thickness) ? to + thickness : to;
        found.push({
          start: {x: a.x + u.x * t0 + out.x * offset, y: a.y + u.y * t0 + out.y * offset},
          end: {x: a.x + u.x * t1 + out.x * offset, y: a.y + u.y * t1 + out.y * offset},
          thickness,
          roomId: room.id,
        });
      };
      for (let t = STEP / 2; t < length + STEP / 2; t += STEP) {
        const along = Math.min(t, length);
        const p = {x: a.x + u.x * along, y: a.y + u.y * along};
        const gap = resumes(p, out);
        // With no room straight behind, open only to the outside: floor of the flat's own that no room claims needs no wall.
        const beyond = gap === null ? BEYOND.some((reach) => outside({x: p.x + out.x * reach, y: p.y + out.y * reach})) : gap > SHARED;
        const open = beyond && !walled(p, out) && !opened(p);
        if (open && run === null) run = {start: Math.max(0, along - STEP / 2), thickness: gap ?? THICKNESS};
        if (open && run && gap !== null) run.thickness = Math.min(run.thickness, gap);
        if (!open && run !== null) {
          close(run.start, along - STEP / 2, run.thickness);
          run = null;
        }
      }
      if (run !== null) close(run.start, length, run.thickness);
    }
  }
  cache.set(plan, found);
  return found;
}
