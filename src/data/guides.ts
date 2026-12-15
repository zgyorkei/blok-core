/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Guides: stretches of line over the plan that items snaps to. A guide
 * is a middle point, a direction and a length; horizontal and vertical ones
 * are the angles 0 and 90 (or 180 and 270), and nothing else treats them
 * specially.
 */

import {Item} from '../types/items';
import {Point2D, RoomData} from '../types/floorplan';
import {Guide} from '../types/guides';
import {APARTMENT_DATA} from './floorplanData';

/** More than anyone places by; a damaged file cannot cost the app more. */
export const MAX_GUIDES = 200;
const MAX_LABEL = 60;
/** How far from the plan's origin a guide may be: a guide further off is a typo, not a guide. */
export const GUIDE_REACH_M = 1000;
/** Shorter than this, a guide is a slip of the mouse; longer, it is not about this flat. */
export const MIN_GUIDE_LENGTH_M = 0.05;
export const MAX_GUIDE_LENGTH_M = 100;
/** A new guide with no room to span: long enough to see and grab, short enough to place. */
export const DEFAULT_GUIDE_LENGTH_M = 3;

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const mm = (value: number) => Number(value.toFixed(3));

/** A direction in degrees, kept within [0, 360). */
export function normaliseGuideAngle(degrees: number): number {
  const a = Number((((degrees % 360) + 360) % 360).toFixed(2));
  return a === 360 ? 0 : a;
}

export function clampGuideLength(metres: number): number {
  return mm(Math.max(MIN_GUIDE_LENGTH_M, Math.min(MAX_GUIDE_LENGTH_M, metres)));
}

export function reviveGuides(raw: unknown): Guide[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const guides: Guide[] = [];
  for (const entry of raw.slice(0, MAX_GUIDES)) {
    const g = entry as Record<string, unknown> | null;
    if (!g || typeof g.id !== 'string' || seen.has(g.id) || ![g.x, g.y, g.angle].every(isNumber)) continue;
    if (Math.abs(g.x as number) > GUIDE_REACH_M || Math.abs(g.y as number) > GUIDE_REACH_M) continue;
    seen.add(g.id);
    const label = typeof g.label === 'string' ? g.label.trim().slice(0, MAX_LABEL) : '';
    guides.push({
      id: g.id,
      x: g.x as number,
      y: g.y as number,
      angle: normaliseGuideAngle(g.angle as number),
      // Guides once ran right across the plan, with no length of their own.
      length: isNumber(g.length) ? clampGuideLength(g.length) : DEFAULT_GUIDE_LENGTH_M,
      ...(label ? {label} : {}),
    });
  }
  return guides;
}

export type GuideKind = 'horizontal' | 'vertical' | 'angled';

export function guideKind(guide: Pick<Guide, 'angle'>): GuideKind {
  if (guide.angle % 180 === 0) return 'horizontal';
  if (guide.angle % 180 === 90) return 'vertical';
  return 'angled';
}

export const ANGLE_OF_KIND: Record<GuideKind, number> = {horizontal: 0, vertical: 90, angled: 45};

function newId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `g_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/** Along the line, from its first end to its second. */
export function guideDirection(guide: Pick<Guide, 'angle'>): Point2D {
  const a = (guide.angle * Math.PI) / 180;
  return {x: Math.cos(a), y: Math.sin(a)};
}

/** Square to the line: for a guide at 0°, down the plan; at 90°, to the left. */
export function guideNormal(guide: Pick<Guide, 'angle'>): Point2D {
  const a = (guide.angle * Math.PI) / 180;
  return {x: -Math.sin(a), y: Math.cos(a)};
}

const dot = (a: Point2D, b: Point2D) => a.x * b.x + a.y * b.y;

/** Its two ends. */
export function guideEnds(guide: Guide): [Point2D, Point2D] {
  const d = guideDirection(guide);
  const h = guide.length / 2;
  return [
    {x: guide.x - d.x * h, y: guide.y - d.y * h},
    {x: guide.x + d.x * h, y: guide.y + d.y * h},
  ];
}

/** The guide from one point to another, as drawn. */
export function guideBetween(from: Point2D, to: Point2D, keep?: Partial<Guide>): Guide {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  return {
    id: keep?.id ?? newId(),
    x: mm((from.x + to.x) / 2),
    y: mm((from.y + to.y) / 2),
    angle: normaliseGuideAngle((Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI),
    length: clampGuideLength(length),
    ...(keep?.label ? {label: keep.label} : {}),
  };
}

/**
 * The guide with one end moved to `point` and the other left where it is.
 * With `step` degrees, the direction from the fixed end is held to whole
 * steps of it, as Shift does.
 */
export function withEnd(guide: Guide, end: 0 | 1, point: Point2D, step?: number): Guide {
  const fixed = guideEnds(guide)[end === 0 ? 1 : 0];
  let to = point;
  if (step) {
    const length = Math.hypot(point.x - fixed.x, point.y - fixed.y);
    const a = Math.round(Math.atan2(point.y - fixed.y, point.x - fixed.x) / ((step * Math.PI) / 180)) * ((step * Math.PI) / 180);
    to = {x: fixed.x + Math.cos(a) * length, y: fixed.y + Math.sin(a) * length};
  }
  // Keep its sense: the end moved stays the end it was.
  return end === 1 ? guideBetween(fixed, to, guide) : guideBetween(to, fixed, guide);
}

/** How far a point is from the line, signed along its normal. */
export function offsetFromGuide(point: Point2D, guide: Guide): number {
  return dot({x: point.x - guide.x, y: point.y - guide.y}, guideNormal(guide));
}

/** A piece's own axes on the plan: across its front, and front to back. */
function axesOf(rotation: number): {across: Point2D; deep: Point2D} {
  const r = (rotation * Math.PI) / 180;
  return {across: {x: Math.cos(r), y: Math.sin(r)}, deep: {x: -Math.sin(r), y: Math.cos(r)}};
}

/** Half the piece's extent along a direction: how far its edges reach either side of its centre. */
function reachAlong(item: Pick<Item, 'dimensions' | 'placement'>, direction: Point2D): number {
  const {across, deep} = axesOf(item.placement.rotation);
  return (item.dimensions.width / 2) * Math.abs(dot(across, direction)) + (item.dimensions.depth / 2) * Math.abs(dot(deep, direction));
}

export interface GuideSnap {
  /** Where the piece's centre goes. */
  x: number;
  y: number;
  /** The guides it was snapped onto. */
  guides: string[];
}

/**
 * Where a piece being dragged to `target` lands with the guides: its centre,
 * or an edge, onto the nearest guide within `tolerance` metres, and onto a
 * second one at an angle to the first, so it can sit in a corner of two. A
 * guide only takes a piece that is alongside it, not one off past its ends.
 * Unchanged, with no guides named, when none is near.
 */
export function snapToGuides(
  item: Pick<Item, 'dimensions' | 'placement'>,
  target: Point2D,
  guides: Guide[],
  tolerance: number,
): GuideSnap {
  const placed = {...item, placement: {...item.placement, x: target.x, y: target.y}};
  // For each guide, the smallest move along its normal that puts the centre
  // or an edge on it.
  const options = guides
    .map((guide) => {
      const n = guideNormal(guide);
      const d = guideDirection(guide);
      const along = dot({x: target.x - guide.x, y: target.y - guide.y}, d);
      const alongside = Math.abs(along) <= guide.length / 2 + reachAlong(placed, d) + tolerance;
      const s = offsetFromGuide(target, guide);
      const h = reachAlong(placed, n);
      const move = [s, s + h, s - h].reduce((best, candidate) => (Math.abs(candidate) < Math.abs(best) ? candidate : best));
      return {guide, n, move, alongside};
    })
    .filter((option) => option.alongside && Math.abs(option.move) <= tolerance)
    .sort((a, b) => Math.abs(a.move) - Math.abs(b.move));
  if (options.length === 0) return {x: target.x, y: target.y, guides: []};

  const first = options[0];
  const second = options.find((option) => Math.abs(first.n.x * option.n.y - first.n.y * option.n.x) > 0.2);
  if (!second) {
    return {x: target.x - first.n.x * first.move, y: target.y - first.n.y * first.move, guides: [first.guide.id]};
  }
  // Both at once: the shift d with d·n1 = -move1 and d·n2 = -move2.
  const det = first.n.x * second.n.y - first.n.y * second.n.x;
  const dx = (-first.move * second.n.y + second.move * first.n.y) / det;
  const dy = (-second.move * first.n.x + first.move * second.n.x) / det;
  return {x: target.x + dx, y: target.y + dy, guides: [first.guide.id, second.guide.id]};
}

export function roomAt(point: Point2D): RoomData | null {
  return APARTMENT_DATA.rooms.find((r) => insidePolygon(point, r.polygon)) ?? null;
}

/** How far the room's outline is from a point inside it, along a direction. */
function wallAhead(point: Point2D, direction: Point2D, room: RoomData): number | null {
  let best: number | null = null;
  for (let i = 0; i < room.polygon.length; i++) {
    const a = room.polygon[i];
    const b = room.polygon[(i + 1) % room.polygon.length];
    const t = rayHits(point, direction, a, b);
    if (t !== null && t > 1e-6 && (best === null || t < best)) best = t;
  }
  return best;
}

/** The room a guide's middle is in, and how far its walls are from it square to the guide, both ways. */
export function wallDistances(guide: Guide): {room: RoomData; ahead: number | null; behind: number | null} | null {
  const room = roomAt(guide);
  if (!room) return null;
  const n = guideNormal(guide);
  return {room, ahead: wallAhead(guide, n, room), behind: wallAhead(guide, {x: -n.x, y: -n.y}, room)};
}

/**
 * The guide stretched from wall to wall of the room its middle is in, along
 * its own line, which is the size that is useful to place by. A guide in no
 * room keeps its length.
 */
export function fitToRoom(guide: Guide): Guide {
  const room = roomAt(guide);
  if (!room) return guide;
  const d = guideDirection(guide);
  const ahead = wallAhead(guide, d, room);
  const behind = wallAhead(guide, {x: -d.x, y: -d.y}, room);
  if (ahead === null || behind === null || ahead + behind < MIN_GUIDE_LENGTH_M) return guide;
  const shift = (ahead - behind) / 2;
  return {...guide, x: mm(guide.x + d.x * shift), y: mm(guide.y + d.y * shift), length: clampGuideLength(ahead + behind)};
}

/** A new guide through a point: wall to wall in the room there, or the default length outside one. */
export function newGuide(at: Point2D, angle: number, label?: string): Guide {
  return fitToRoom({
    id: newId(),
    x: mm(at.x),
    y: mm(at.y),
    angle: normaliseGuideAngle(angle),
    length: DEFAULT_GUIDE_LENGTH_M,
    ...(label ? {label: label.slice(0, MAX_LABEL)} : {}),
  });
}

function rayHits(origin: Point2D, direction: Point2D, a: Point2D, b: Point2D): number | null {
  const ex = b.x - a.x;
  const ey = b.y - a.y;
  const det = direction.x * -ey - direction.y * -ex;
  if (Math.abs(det) < 1e-12) return null;
  const ox = a.x - origin.x;
  const oy = a.y - origin.y;
  const t = (ox * -ey - oy * -ex) / det;
  const u = (direction.x * oy - direction.y * ox) / det;
  return u >= 0 && u <= 1 ? t : null;
}

function insidePolygon(point: Point2D, polygon: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    if (a.y > point.y !== b.y > point.y && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/**
 * Where on screen a guide's normal and its opposite point, for naming its
 * distances: "the wall below", "the wall on one side".
 */
export function sidesOf(guide: Pick<Guide, 'angle'>): [string, string] {
  const n = guideNormal(guide);
  const name = (v: Point2D) => {
    if (Math.abs(v.y) > 0.99) return v.y > 0 ? 'below' : 'above';
    if (Math.abs(v.x) > 0.99) return v.x > 0 ? 'to the right' : 'to the left';
    return null;
  };
  const ahead = name(n);
  const behind = name({x: -n.x, y: -n.y});
  return ahead && behind ? [ahead, behind] : ['on one side', 'on the other side'];
}

/**
 * Guides along a piece's edges or through its centre, so others can be lined
 * up with it: its front, back, left and right as it faces, or its centre
 * lines. Each runs wall to wall of the room it is in, or a little past the
 * piece outside one.
 */
export function guideThroughPiece(
  item: Pick<Item, 'dimensions' | 'placement' | 'name'>,
  side: 'front' | 'back' | 'left' | 'right' | 'centre-across' | 'centre-deep',
): Guide {
  const {across, deep} = axesOf(item.placement.rotation);
  const c = {x: item.placement.x, y: item.placement.y};
  const hw = item.dimensions.width / 2;
  const hd = item.dimensions.depth / 2;
  const name = item.name.length > 30 ? `${item.name.slice(0, 28)}…` : item.name;
  // Rotation 0 faces +y: the front is the +deep side.
  const spec = {
    front: {at: {x: c.x + deep.x * hd, y: c.y + deep.y * hd}, angle: item.placement.rotation, label: `front of ${name}`, span: hw},
    back: {at: {x: c.x - deep.x * hd, y: c.y - deep.y * hd}, angle: item.placement.rotation, label: `back of ${name}`, span: hw},
    left: {at: {x: c.x + across.x * hw, y: c.y + across.y * hw}, angle: item.placement.rotation + 90, label: `side of ${name}`, span: hd},
    right: {at: {x: c.x - across.x * hw, y: c.y - across.y * hw}, angle: item.placement.rotation + 90, label: `side of ${name}`, span: hd},
    'centre-across': {at: c, angle: item.placement.rotation, label: `centre of ${name}`, span: hw},
    'centre-deep': {at: c, angle: item.placement.rotation + 90, label: `centre of ${name}`, span: hd},
  }[side];
  const guide = newGuide(spec.at, spec.angle, spec.label);
  // Outside any room, half a metre past the piece either way.
  return roomAt(spec.at) ? guide : {...guide, length: clampGuideLength(spec.span * 2 + 1)};
}
