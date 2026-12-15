/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The terrace's outer edge: what it is made of, how tall it is, and where a
 * planter goes when it is put on top of it or at its foot.
 *
 * The edge itself is the plan's `balcony_parapet` wall segments. Their
 * centrelines run along the terrace outline, so a planter snapped onto one is
 * also, by a hair, inside the terrace as far as the room lookup is concerned.
 */

import {APARTMENT_DATA, BALCONY_ROOM_ID, DEFAULT_BALUSTRADE, isPointInPolygon} from './floorplanData';
import {Point2D} from '../types/floorplan';
import {ItemDimensions, Item, ItemPlacement} from '../types/items';
import {Balustrade, BalustradeKind, ParapetPlacement} from '../types/terrace';

export const BALUSTRADE_KINDS: {kind: BalustradeKind; label: string; hint: string}[] = [
  {kind: 'glass', label: 'Glass panels', hint: 'Frameless glass with a slim handrail'},
  {kind: 'bars', label: 'Metal bars', hint: 'Slim vertical bars under a handrail'},
  {kind: 'solid', label: 'Solid wall', hint: 'A parapet wall with a flat top'},
  {kind: 'solidRailing', label: 'Wall + railing', hint: 'A low solid wall with a bar railing on top'},
];

const KINDS = new Set<string>(BALUSTRADE_KINDS.map((entry) => entry.kind));

/** Limits for each part, the wall or the railing on it, in metres. */
export const MIN_PART_HEIGHT = 0.2;
export const MAX_PART_HEIGHT = 2;

function clampHeight(value: number): number {
  return Number(Math.min(MAX_PART_HEIGHT, Math.max(MIN_PART_HEIGHT, value)).toFixed(2));
}

const isHeight = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** A stored balustrade, checked; anything missing or unreadable falls back to the plan's own. */
export function reviveBalustrade(raw: unknown, fallback: Balustrade = DEFAULT_BALUSTRADE): Balustrade {
  if (!raw || typeof raw !== 'object') return fallback;
  const value = raw as Record<string, unknown>;
  return {
    kind: typeof value.kind === 'string' && KINDS.has(value.kind) ? (value.kind as BalustradeKind) : fallback.kind,
    height: isHeight(value.height) ? clampHeight(value.height) : fallback.height,
    railingHeight: isHeight(value.railingHeight) ? clampHeight(value.railingHeight) : fallback.railingHeight,
  };
}

/** Height of the very top, handrail included. */
export function balustradeTop(balustrade: Balustrade): number {
  return balustrade.kind === 'solidRailing' ? balustrade.height + balustrade.railingHeight : balustrade.height;
}

/** Everything but a plain solid wall ends in a handrail a rail planter can straddle. */
export function hasHandrail(balustrade: Balustrade): boolean {
  return balustrade.kind !== 'solid';
}

/**
 * Another kind of balustrade at the same overall height: glass at 1.10 m
 * becomes a 1.10 m wall, or a wall and railing that together reach 1.10 m.
 */
export function withKind(balustrade: Balustrade, kind: BalustradeKind): Balustrade {
  if (kind === balustrade.kind) return balustrade;
  const top = balustradeTop(balustrade);
  if (kind === 'solidRailing') {
    const railingHeight = clampHeight(Math.min(balustrade.railingHeight, top - MIN_PART_HEIGHT));
    return {kind, height: clampHeight(top - railingHeight), railingHeight};
  }
  return {kind, height: clampHeight(top), railingHeight: balustrade.railingHeight};
}

// --- geometry ---------------------------------------------------------------

export interface ParapetSegment {
  id: string;
  start: Point2D;
  end: Point2D;
  thickness: number;
  length: number;
  /** Unit vector from start to end. */
  direction: Point2D;
  /** Unit normal pointing onto the terrace. */
  inward: Point2D;
}

/** Worked out once per plan: the open plan changes when another project opens. */
let segments: {plan: unknown; list: ParapetSegment[]} | null = null;

/** The terrace's outer edge, segment by segment, each knowing which side the terrace is on. */
export function parapetSegments(): ParapetSegment[] {
  if (segments?.plan === APARTMENT_DATA) return segments.list;

  const terrace = APARTMENT_DATA.rooms.find((room) => room.id === BALCONY_ROOM_ID)?.polygon ?? [];
  const list = APARTMENT_DATA.walls
    .filter((wall) => wall.type === 'balcony_parapet')
    .map((wall) => {
      const dx = wall.end.x - wall.start.x;
      const dy = wall.end.y - wall.start.y;
      const length = Math.hypot(dx, dy) || 1;
      const direction = {x: dx / length, y: dy / length};
      const normal = {x: -direction.y, y: direction.x};
      const probe = {
        x: (wall.start.x + wall.end.x) / 2 + normal.x * 0.2,
        y: (wall.start.y + wall.end.y) / 2 + normal.y * 0.2,
      };
      const inward = isPointInPolygon(probe, terrace) ? normal : {x: -normal.x, y: -normal.y};
      return {id: wall.id, start: wall.start, end: wall.end, thickness: wall.thickness, length, direction, inward};
    });
  segments = {plan: APARTMENT_DATA, list};
  return list;
}

/**
 * How far onto the terrace a planter on top is nudged off the centreline:
 * nothing anyone can see, but it keeps the centre inside the terrace outline,
 * so the planter is listed and costed with the terrace.
 */
const ON_TOP_INSET = 0.01;
/** Gap between a planter at the foot and the wall's face. */
const FOOT_GAP = 0.01;

const round = (value: number, places: number) => Number(value.toFixed(places));

/**
 * Where a planter goes on the nearest stretch of the terrace edge: on its
 * centreline for `top`, against its inner face for `foot`. It is turned to
 * face the terrace, so a long planter lies along the wall, and kept wholly on
 * the segment rather than hanging off its end.
 *
 * Null when the plan has no terrace edge to snap to.
 */
export function snapToParapet(
  point: Point2D,
  placement: ParapetPlacement,
  dimensions: Pick<ItemDimensions, 'width' | 'depth'>,
): ItemPlacement | null {
  let best: {segment: ParapetSegment; along: number; distance: number} | null = null;

  for (const segment of parapetSegments()) {
    const along = Math.max(
      0,
      Math.min(
        segment.length,
        (point.x - segment.start.x) * segment.direction.x + (point.y - segment.start.y) * segment.direction.y,
      ),
    );
    const distance = Math.hypot(
      point.x - (segment.start.x + segment.direction.x * along),
      point.y - (segment.start.y + segment.direction.y * along),
    );
    if (!best || distance < best.distance) best = {segment, along, distance};
  }
  if (!best) return null;

  const {segment} = best;
  const half = dimensions.width / 2;
  const along =
    segment.length > dimensions.width ? Math.max(half, Math.min(segment.length - half, best.along)) : segment.length / 2;
  const offset = placement === 'top' ? ON_TOP_INSET : segment.thickness / 2 + dimensions.depth / 2 + FOOT_GAP;

  // A front facing +y is rotation 0, turning clockwise; face it onto the terrace.
  const rotation = ((((Math.atan2(-segment.inward.x, segment.inward.y) * 180) / Math.PI) % 360) + 360) % 360;

  return {
    x: round(segment.start.x + segment.direction.x * along + segment.inward.x * offset, 3),
    y: round(segment.start.y + segment.direction.y * along + segment.inward.y * offset, 3),
    rotation: round(rotation, 1),
  };
}

/**
 * How far a two-way rail planter sits down over the handrail. The channel
 * underneath takes up about half its height, up to this much.
 */
const SADDLE_DROP_MAX = 0.15;

/**
 * Underside height of a planter on top of the edge. On a solid wall it stands
 * on the flat top; on a handrail it straddles it, so its underside hangs below
 * the rail on both sides. Zero for anything not placed on top.
 */
export function parapetBase(item: Item, balustrade: Balustrade): number {
  if (item.parapetPlacement !== 'top') return 0;
  const top = balustradeTop(balustrade);
  if (!hasHandrail(balustrade)) return top;
  const height = item.dimensions.height ?? 0.3;
  return round(Math.max(0, top - Math.min(height / 2, SADDLE_DROP_MAX)), 3);
}

// --- words ------------------------------------------------------------------

const metres = (value: number) => `${value.toFixed(2)} m`;

/** A short name for the edge, for mentions after it has been described. */
export function balustradeNoun(balustrade: Balustrade): string {
  switch (balustrade.kind) {
    case 'glass':
      return 'glass balustrade';
    case 'bars':
      return 'bar railing';
    case 'solid':
      return 'parapet wall';
    case 'solidRailing':
      return 'parapet wall and railing';
  }
}

/** The edge described in full, as an image model needs it: what it is, how tall, and what it hides. */
export function describeBalustrade(balustrade: Balustrade): string {
  const top = balustradeTop(balustrade);
  switch (balustrade.kind) {
    case 'glass':
      return `a ${metres(top)} frameless glass balustrade with a slim metal handrail, see-through to the view beyond`;
    case 'bars':
      return `a ${metres(top)} metal railing of slim vertical bars under a flat handrail, the view showing between the bars`;
    case 'solid':
      return `a ${metres(top)} solid parapet wall, rendered white with a flat top, hiding the view below that height`;
    case 'solidRailing':
      return (
        `a ${metres(balustrade.height)} solid parapet wall, rendered white, with a ${metres(balustrade.railingHeight)} ` +
        `railing of slim vertical metal bars on top of it, ${metres(top)} to the handrail`
      );
  }
}

function handrailOf(balustrade: Balustrade): string {
  switch (balustrade.kind) {
    case 'glass':
      return "the glass balustrade's handrail";
    case 'solidRailing':
      return 'the handrail of the railing on the parapet wall';
    default:
      return "the railing's handrail";
  }
}

/** Where a planter on the edge is, in words; null for one that is not. */
export function parapetPhrase(item: Item, balustrade: Balustrade): string | null {
  if (item.parapetPlacement === 'top') {
    return hasHandrail(balustrade)
      ? `straddling ${handrailOf(balustrade)} like a two-way rail planter, hanging down on both sides of it`
      : `standing on top of the ${balustradeNoun(balustrade)}`;
  }
  if (item.parapetPlacement === 'foot') return `on the floor at the foot of the ${balustradeNoun(balustrade)}`;
  return null;
}
