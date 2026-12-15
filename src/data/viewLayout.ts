/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Where things are in a picture of a room, for a render prompt to say so
 * exactly: which wall each stands against, how far along it, how far away,
 * and where in the picture it falls.
 *
 * The picture is one fixed frame (RENDER_FRAME), the same for the blockout
 * the 3D view draws and for the render asked of the image model, so the two
 * agree: a 16:9 picture as a 20 mm lens takes it, wide enough for a room, as
 * an estate agent's photographer shoots one.
 *
 * Plan axes: x east, y south; headings from north, clockwise.
 */

import {isPointInPolygon} from './floorplanData';
import {Point2D} from '../types/floorplan';

export interface RenderFrame {
  /** Width over height, and as the image model names it. */
  aspect: number;
  aspectLabel: string;
  /** Degrees across the picture. */
  horizontalFov: number;
  /** The full-frame lens that takes that. */
  lensMm: number;
  /** Pixels the blockout is drawn at: what the image model makes at that ratio. */
  width: number;
  height: number;
}

export const RENDER_FRAME: RenderFrame = {aspect: 16 / 9, aspectLabel: '16:9', horizontalFov: 84, lensMm: 20, width: 1344, height: 768};

/** The frame's vertical field of view, as a three.js camera takes it. */
export function verticalFov(frame: RenderFrame = RENDER_FRAME): number {
  return (2 * Math.atan(Math.tan((frame.horizontalFov * Math.PI) / 360) / frame.aspect) * 180) / Math.PI;
}

export interface ViewBasis {
  camera: Point2D;
  heading: number;
  forward: Point2D;
  right: Point2D;
  /** Tangent of half the field across. */
  halfTan: number;
}

export function viewBasis(camera: Point2D, heading: number, frame: RenderFrame = RENDER_FRAME): ViewBasis {
  const r = (heading * Math.PI) / 180;
  return {
    camera,
    heading,
    forward: {x: Math.sin(r), y: -Math.cos(r)},
    right: {x: Math.cos(r), y: Math.sin(r)},
    halfTan: Math.tan((frame.horizontalFov * Math.PI) / 360),
  };
}

export interface InView {
  /** Metres ahead of the camera. */
  ahead: number;
  /** Metres to its right; to its left when negative. */
  across: number;
  /** Across the picture: -1 its left edge, 1 its right; beyond, out of it. */
  u: number;
}

export function inView(basis: ViewBasis, p: Point2D): InView {
  const dx = p.x - basis.camera.x;
  const dy = p.y - basis.camera.y;
  const ahead = dx * basis.forward.x + dy * basis.forward.y;
  const across = dx * basis.right.x + dy * basis.right.y;
  return {ahead, across, u: ahead > 1e-3 ? across / ahead / basis.halfTan : across >= 0 ? Infinity : -Infinity};
}

const seen = (view: InView) => view.ahead > 0.05 && Math.abs(view.u) <= 1;

/** Whether any of an outline, edges included, is in the picture. */
export function inPicture(basis: ViewBasis, outline: Point2D[]): boolean {
  if (outline.length === 1) return seen(inView(basis, outline[0]));
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i];
    const b = outline[(i + 1) % outline.length];
    for (let k = 0; k <= 20; k++) {
      if (seen(inView(basis, {x: a.x + ((b.x - a.x) * k) / 20, y: a.y + ((b.y - a.y) * k) / 20}))) return true;
    }
    if (outline.length === 2) break;
  }
  return false;
}

/** Across the picture an outline spans, clipped to it: [-1, 1] the whole width. */
export function pictureSpan(basis: ViewBasis, outline: Point2D[]): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  const take = (p: Point2D) => {
    const view = inView(basis, p);
    if (view.ahead <= 0.05) return;
    lo = Math.min(lo, view.u);
    hi = Math.max(hi, view.u);
  };
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i];
    const b = outline[(i + 1) % outline.length];
    for (let k = 0; k <= 10; k++) take({x: a.x + ((b.x - a.x) * k) / 10, y: a.y + ((b.y - a.y) * k) / 10});
  }
  return [Math.max(-1, lo), Math.min(1, hi)];
}

const BANDS = ['the left edge', 'the left', 'the centre', 'the right', 'the right edge'];
const band = (u: number) => (u < -0.6 ? 0 : u < -0.2 ? 1 : u <= 0.2 ? 2 : u <= 0.6 ? 3 : 4);

/** Where in the picture a span falls, in words: "the left", "the centre to the right edge". */
export function describePictureSpan([lo, hi]: [number, number]): string {
  const a = band(lo);
  const b = band(hi);
  return a === b ? BANDS[a] : `${BANDS[a]} to ${BANDS[b].replace(/^the /, '')}`;
}

export type Surface = 'ahead' | 'left' | 'right';

export interface ViewWall {
  surface: Surface;
  /** Its first end as the picture shows it: the left end of the wall ahead, the near end of a side wall. */
  start: Point2D;
  end: Point2D;
  length: number;
  /** Along it, from start to end. */
  along: Point2D;
  /** Into the room. */
  normal: Point2D;
  /** Square out from the camera to it. */
  distance: number;
  /** The compass side of the room it is on: "west". */
  side: string;
  /** How much of it the picture shows, in metres from its start. */
  seen: [number, number];
}

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

function compassOf(direction: Point2D): string {
  const degrees = ((Math.atan2(direction.x, -direction.y) * 180) / Math.PI + 360) % 360;
  return COMPASS[Math.round(degrees / 45) % 8];
}

/** Jogs shorter than this, a drawing's steps round a jamb, are part of the wall they are on. */
const JOG = 0.15;
/** Edges turning less than this are one wall. */
const STRAIGHT = 12;
/** A wall shorter than this is not worth naming, unless something is in it. */
const SHORTEST_WALL = 0.5;
/** Runs of one side this close in depth are one wall: a window's recess, a niche. */
const SAME_WALL = 0.45;

/**
 * The room's walls the picture shows: its outline's straight runs where a
 * wall stands (`walled`), or that a door or window is in (`opened`), each
 * named by which way it is seen; runs of one side at nearly one depth, a
 * wall and the recess of the window in it, are one wall.
 */
export function viewWalls(
  polygon: Point2D[],
  basis: ViewBasis,
  walled: (point: Point2D, out: Point2D) => boolean = () => true,
  opened: (a: Point2D, b: Point2D) => boolean = () => false,
): ViewWall[] {
  type Run = {start: Point2D; end: Point2D};
  const runs: Run[] = [];
  const direction = (a: Point2D, b: Point2D) => Math.atan2(b.y - a.y, b.x - a.x);
  const turn = (a: number, b: number) => Math.abs(((((b - a) * 180) / Math.PI + 540) % 360) - 180);
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const last = runs[runs.length - 1];
    if (last && (length < JOG || turn(direction(last.start, last.end), direction(a, b)) < STRAIGHT)) {
      last.end = b;
      continue;
    }
    runs.push({start: a, end: b});
  }
  // The outline closes: its last run may carry on into its first.
  if (runs.length > 1) {
    const first = runs[0];
    const last = runs[runs.length - 1];
    if (turn(direction(last.start, last.end), direction(first.start, first.end)) < STRAIGHT) {
      first.start = last.start;
      runs.pop();
    }
  }

  // Each run: which way it is seen, its line, and whether a wall or an opening is there.
  type Seen = {surface: Surface; start: Point2D; end: Point2D; length: number; along: Point2D; normal: Point2D; distance: number; opening: boolean};
  const kept: Seen[] = [];
  for (const run of runs) {
    const length = Math.hypot(run.end.x - run.start.x, run.end.y - run.start.y);
    const along = {x: (run.end.x - run.start.x) / length, y: (run.end.y - run.start.y) / length};
    let normal = {x: along.y, y: -along.x};
    const mid = {x: (run.start.x + run.end.x) / 2, y: (run.start.y + run.end.y) / 2};
    if (!isPointInPolygon({x: mid.x + normal.x * 0.005, y: mid.y + normal.y * 0.005}, polygon)) normal = {x: -normal.x, y: -normal.y};
    const facing = normal.x * basis.forward.x + normal.y * basis.forward.y;
    const side = normal.x * basis.right.x + normal.y * basis.right.y;
    const surface: Surface | null = facing < -0.6 ? 'ahead' : side > 0.6 ? 'left' : side < -0.6 ? 'right' : null;
    if (!surface) continue;
    const out = {x: -normal.x, y: -normal.y};
    let hits = 0;
    for (let k = 1; k < 10; k++) {
      if (walled({x: run.start.x + ((run.end.x - run.start.x) * k) / 10, y: run.start.y + ((run.end.y - run.start.y) * k) / 10}, out)) hits++;
    }
    const opening = opened(run.start, run.end);
    // A wall along most of it; a fin's face has one only at its root.
    if (hits < 6 && !opening) continue;
    const distance = Math.abs((basis.camera.x - run.start.x) * normal.x + (basis.camera.y - run.start.y) * normal.y);
    kept.push({surface, start: run.start, end: run.end, length, along, normal, distance, opening});
  }

  // Runs of one side at nearly one depth are one wall, along the longest's line.
  const groups: Seen[][] = [];
  for (const run of [...kept].sort((a, b) => b.length - a.length)) {
    const group = groups.find((g) => g[0].surface === run.surface && Math.abs(g[0].distance - run.distance) < SAME_WALL);
    if (group) group.push(run);
    else groups.push([run]);
  }

  const walls: ViewWall[] = [];
  for (const group of groups) {
    const lead = group[0];
    const ts = group.flatMap((run) => [run.start, run.end]).map((p) => (p.x - lead.start.x) * lead.along.x + (p.y - lead.start.y) * lead.along.y);
    const t0 = Math.min(...ts);
    const t1 = Math.max(...ts);
    const length = t1 - t0;
    if (length < SHORTEST_WALL && !group.some((run) => run.opening)) continue;
    const a = {x: lead.start.x + lead.along.x * t0, y: lead.start.y + lead.along.y * t0};
    const b = {x: lead.start.x + lead.along.x * t1, y: lead.start.y + lead.along.y * t1};
    // Its first end as the picture shows it.
    const va = inView(basis, a);
    const vb = inView(basis, b);
    const flip = lead.surface === 'ahead' ? va.across > vb.across : va.ahead > vb.ahead;
    const start = flip ? b : a;
    const end = flip ? a : b;
    const dir = flip ? {x: -lead.along.x, y: -lead.along.y} : lead.along;
    let lo = Infinity;
    let hi = -Infinity;
    for (let k = 0; k <= 60; k++) {
      const t = (length * k) / 60;
      if (seen(inView(basis, {x: start.x + dir.x * t, y: start.y + dir.y * t}))) {
        lo = Math.min(lo, t);
        hi = Math.max(hi, t);
      }
    }
    if (!Number.isFinite(lo)) continue;
    walls.push({
      surface: lead.surface,
      start,
      end,
      length,
      along: dir,
      normal: lead.normal,
      distance: lead.distance,
      side: compassOf({x: -lead.normal.x, y: -lead.normal.y}),
      seen: [lo, hi],
    });
  }
  return walls;
}

export interface WallPlace {
  wall: ViewWall;
  /** Along the wall from its start, metres. */
  from: number;
  to: number;
}

/**
 * The wall a thing stands against, and where along it: the wall its back is
 * within `reach` of, over most of its length. An opening, in the wall, may be
 * behind the room's face of it by up to its thickness.
 */
export function againstWall(outline: Point2D[], walls: ViewWall[], reach = 0.25, inWall = 0.15): WallPlace | null {
  let best: (WallPlace & {gap: number}) | null = null;
  for (const wall of walls) {
    const depths = outline.map((p) => (p.x - wall.start.x) * wall.normal.x + (p.y - wall.start.y) * wall.normal.y).sort((a, b) => a - b);
    const gap = depths[0];
    // Its whole back along the wall, not one corner of a thing turned across it.
    if (gap > reach || gap < -inWall || depths[1] > reach + 0.02) continue;
    const ts = outline.map((p) => (p.x - wall.start.x) * wall.along.x + (p.y - wall.start.y) * wall.along.y);
    const from = Math.min(...ts);
    const to = Math.max(...ts);
    const overlap = Math.min(to, wall.length + 0.1) - Math.max(from, -0.1);
    if (overlap < 0.5 * Math.max(0.01, to - from)) continue;
    if (!best || Math.abs(gap) < Math.abs(best.gap)) best = {wall, from: Math.max(0, from), to: Math.min(wall.length, to), gap};
  }
  return best ? {wall: best.wall, from: best.from, to: best.to} : null;
}

/** A rectangle's corners: centre, width along its own x, depth along its own y, turned clockwise by `rotation` degrees. */
export function footprint(centre: Point2D, width: number, depth: number, rotation: number): Point2D[] {
  const r = (rotation * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  return [
    [-width / 2, -depth / 2],
    [width / 2, -depth / 2],
    [width / 2, depth / 2],
    [-width / 2, depth / 2],
  ].map(([x, y]) => ({x: centre.x + x * cos - y * sin, y: centre.y + x * sin + y * cos}));
}
