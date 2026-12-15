/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Switch & check: two projects on one floor plan, compared piece by piece.
 * The pieces of the two are paired where they are the same kind of thing in
 * much the same place (a sofa where the other has its sofa, a size apart or
 * a little turned); each pair is shown from one project or the other, and the
 * pieces of only one are shown or not. What is shown together that would not
 * fit together, the other project's sofa over this one's coffee table, is drawn
 * as it is and said: which piece would have to move, and about how far.
 */

import {Item, ItemCategory} from '../types/items';
import {Point2D} from '../types/floorplan';

export type Side = 'a' | 'b';

export interface ComparePair {
  /** Stable while both lists stand: the two pieces' ids. */
  key: string;
  a: Item;
  b: Item;
  /** The same product in the same place in both: nothing to switch. */
  same: boolean;
}

export interface Comparison {
  pairs: ComparePair[];
  onlyA: Item[];
  onlyB: Item[];
}

/** The other project's pieces with ids of their own, so the two lists can be drawn together: a duplicated project shares its ids. */
export function rekey(items: Item[], prefix = 'b:'): Item[] {
  const id = (value: string | null | undefined) => (value ? `${prefix}${value}` : value);
  return items.map((item) => ({
    ...item,
    id: id(item.id)!,
    groupId: id(item.groupId)!,
    assemblyId: id(item.assemblyId) ?? null,
    attachment: item.attachment ? {...item.attachment, toId: id(item.attachment.toId)!} : item.attachment,
  }));
}

/** A piece's footprint on the plan, turned as it stands: its four corners. */
export function corners(item: Item): Point2D[] {
  const {x, y, rotation} = item.placement;
  const r = (rotation * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  const w = item.dimensions.width / 2;
  const d = item.dimensions.depth / 2;
  return [
    [-w, -d],
    [w, -d],
    [w, d],
    [-w, d],
  ].map(([px, py]) => ({x: x + px * cos - py * sin, y: y + px * sin + py * cos}));
}

const bounds = (points: Point2D[]) => ({
  minX: Math.min(...points.map((p) => p.x)),
  maxX: Math.max(...points.map((p) => p.x)),
  minY: Math.min(...points.map((p) => p.y)),
  maxY: Math.max(...points.map((p) => p.y)),
});

/** How much of the smaller of two footprints the other covers, by their bounding boxes: 0 to 1. */
function sharedSpace(a: Item, b: Item): number {
  const p = bounds(corners(a));
  const q = bounds(corners(b));
  const w = Math.max(0, Math.min(p.maxX, q.maxX) - Math.max(p.minX, q.minX));
  const h = Math.max(0, Math.min(p.maxY, q.maxY) - Math.max(p.minY, q.minY));
  const smaller = Math.min((p.maxX - p.minX) * (p.maxY - p.minY), (q.maxX - q.minX) * (q.maxY - q.minY));
  return smaller > 0 ? (w * h) / smaller : 0;
}

const mount = (item: Item) => (item.wallMounted ? 'wall' : item.ceilingMounted ? 'ceiling' : 'floor');

/** Kinds close enough to stand in for each other: a pot round or square, a table for dining or coffee is not. */
const KIN: ItemCategory[][] = [
  ['potRound', 'potRect', 'potRail'],
  ['potBowlRound', 'potBowlRect'],
  ['chair', 'officeChair'],
  ['desk', 'workstation'],
];
const kindOf = (category: ItemCategory) => KIN.find((group) => group.includes(category))?.[0] ?? category;

/** Whether two pieces can stand in for each other, and how well: 0 when they cannot. */
function fit(a: Item, b: Item): number {
  if (kindOf(a.category) !== kindOf(b.category) || mount(a) !== mount(b)) return 0;
  const shared = sharedSpace(a, b);
  const gap = Math.hypot(a.placement.x - b.placement.x, a.placement.y - b.placement.y);
  const reach = Math.max(0.6, 0.5 * Math.max(Math.hypot(a.dimensions.width, a.dimensions.depth), Math.hypot(b.dimensions.width, b.dimensions.depth)));
  if (shared < 0.25 && gap > reach) return 0;
  return shared + Math.max(0, 1 - gap / reach) * 0.5;
}

const close = (p: number, q: number, by: number) => Math.abs(p - q) <= by;

/** The same product, at the same size, in the same place, turned the same way. */
function samePiece(a: Item, b: Item): boolean {
  return (
    a.name === b.name &&
    a.url === b.url &&
    close(a.dimensions.width, b.dimensions.width, 0.01) &&
    close(a.dimensions.depth, b.dimensions.depth, 0.01) &&
    close(a.placement.x, b.placement.x, 0.02) &&
    close(a.placement.y, b.placement.y, 0.02) &&
    close(((a.placement.rotation - b.placement.rotation + 540) % 360) - 180, 0, 0.5)
  );
}

/** The two lists' pieces paired, best fits first, each piece in one pair at most; hidden pieces left out. */
export function matchItems(aItems: Item[], bItems: Item[]): Comparison {
  const as = aItems.filter((item) => !item.hidden);
  const bs = bItems.filter((item) => !item.hidden);
  const candidates: {a: Item; b: Item; score: number}[] = [];
  for (const a of as) {
    for (const b of bs) {
      const score = samePiece(a, b) ? 10 : fit(a, b);
      if (score > 0) candidates.push({a, b, score});
    }
  }
  candidates.sort((p, q) => q.score - p.score);
  const usedA = new Set<string>();
  const usedB = new Set<string>();
  const pairs: ComparePair[] = [];
  for (const {a, b} of candidates) {
    if (usedA.has(a.id) || usedB.has(b.id)) continue;
    usedA.add(a.id);
    usedB.add(b.id);
    pairs.push({key: `${a.id}|${b.id}`, a, b, same: samePiece(a, b)});
  }
  // In the first project's order, as its list reads.
  const order = new Map(as.map((item, index) => [item.id, index]));
  pairs.sort((p, q) => order.get(p.a.id)! - order.get(q.a.id)!);
  return {pairs, onlyA: as.filter((item) => !usedA.has(item.id)), onlyB: bs.filter((item) => !usedB.has(item.id))};
}

/**
 * What is shown: each pair from its side (this project's unless switched), this
 * project's own pieces unless hidden, the other's own pieces where switched on.
 */
export interface CompareChoice {
  sides: Record<string, Side>;
  hiddenA: Set<string>;
  shownB: Set<string>;
}

/** Everything from one project: its side of every pair, its own pieces, none of the other's. */
export function allFrom(comparison: Comparison, side: Side): CompareChoice {
  return {
    sides: Object.fromEntries(comparison.pairs.map((pair) => [pair.key, side])),
    hiddenA: new Set(side === 'b' ? comparison.onlyA.map((item) => item.id) : []),
    shownB: new Set(side === 'b' ? comparison.onlyB.map((item) => item.id) : []),
  };
}

/**
 * One pair switched, and with it the pairs of what stands on it or in it: a
 * pot's plant, a television on its bench, which belong to the piece they are
 * fixed to.
 */
export function switchPair(comparison: Comparison, choice: CompareChoice, key: string, side: Side): CompareChoice {
  const sides = {...choice.sides, [key]: side};
  const switched = new Set([key]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const pair of comparison.pairs) {
      if (switched.has(pair.key)) continue;
      const hosts = comparison.pairs.filter((other) => switched.has(other.key));
      if (hosts.some((host) => pair.a.attachment?.toId === host.a.id || pair.b.attachment?.toId === host.b.id)) {
        sides[pair.key] = side;
        switched.add(pair.key);
        grew = true;
      }
    }
  }
  return {...choice, sides};
}

export interface ShownPiece {
  item: Item;
  from: Side;
  /** The pair it is shown for, if any. */
  pair: ComparePair | null;
}

export function shownPieces(comparison: Comparison, choice: CompareChoice): ShownPiece[] {
  return [
    ...comparison.pairs.map((pair) => {
      const from: Side = pair.same ? 'a' : choice.sides[pair.key] ?? 'a';
      return {item: from === 'a' ? pair.a : pair.b, from, pair};
    }),
    ...comparison.onlyA.filter((item) => !choice.hiddenA.has(item.id)).map((item) => ({item, from: 'a' as const, pair: null})),
    ...comparison.onlyB.filter((item) => choice.shownB.has(item.id)).map((item) => ({item, from: 'b' as const, pair: null})),
  ];
}

/**
 * How far one footprint must move to clear another, by the separating axis
 * test on the two turned rectangles: the shortest push, or null where they
 * do not overlap by more than a centimetre.
 */
export function overlapPush(mover: Item, fixed: Item): Point2D | null {
  const p = corners(mover);
  const q = corners(fixed);
  const axes = [p, q].flatMap((points) => [0, 1].map((i) => {
    const dx = points[i + 1].x - points[i].x;
    const dy = points[i + 1].y - points[i].y;
    const length = Math.hypot(dx, dy) || 1;
    return {x: -dy / length, y: dx / length};
  }));
  let best: {depth: number; axis: Point2D} | null = null;
  for (const axis of axes) {
    const project = (points: Point2D[]) => points.map((pt) => pt.x * axis.x + pt.y * axis.y);
    const pp = project(p);
    const qq = project(q);
    const depth = Math.min(Math.max(...pp), Math.max(...qq)) - Math.max(Math.min(...pp), Math.min(...qq));
    if (depth <= 0.01) return null;
    if (!best || depth < best.depth) best = {depth, axis};
  }
  if (!best) return null;
  // Away from the fixed piece.
  const away = (mover.placement.x - fixed.placement.x) * best.axis.x + (mover.placement.y - fixed.placement.y) * best.axis.y;
  const sign = away >= 0 ? 1 : -1;
  return {x: best.axis.x * best.depth * sign, y: best.axis.y * best.depth * sign};
}

/** Pieces that lie under others, or stand on or hang over them, by nature: not a clash. */
const UNDER: ReadonlySet<ItemCategory> = new Set<ItemCategory>(['rug']);

export interface CompareClash {
  /** The piece switched in, or shown, from the other project. */
  shown: ShownPiece;
  /** The piece of the project it is shown in that it overlaps. */
  other: ShownPiece;
  /** The push, in plan metres, that would clear `other` of it. */
  push: Point2D;
}

/** What is shown together that would not fit together: a piece from one project over one from the other. */
export function clashes(pieces: ShownPiece[]): CompareClash[] {
  const found: CompareClash[] = [];
  for (let i = 0; i < pieces.length; i++) {
    for (let j = i + 1; j < pieces.length; j++) {
      const [p, q] = [pieces[i], pieces[j]];
      // Pieces of one project stand together there already.
      if (p.from === q.from) continue;
      const [x, y] = [p.item, q.item];
      if (UNDER.has(x.category) || UNDER.has(y.category)) continue;
      if (mount(x) !== mount(y)) continue;
      if (x.attachment?.toId === y.id || y.attachment?.toId === x.id) continue;
      // The piece switched in from the other project is the one shown; what it lands on is the other.
      const [shown, other] = p.from === 'b' ? [p, q] : [q, p];
      const push = overlapPush(other.item, shown.item);
      if (push) found.push({shown, other, push});
    }
  }
  return found;
}

/**
 * The other project's pieces taken into this one: each with what stands on it
 * or in it, as new pieces of this project's own (new ids, the "b:" gone),
 * and this project's pieces they take the place of. The pieces with nothing
 * under them come first, so what is fixed to them finds them there.
 */
export function takeFromB(comparison: Comparison, bItems: Item[], taken: Item[], newId: () => string): {remove: string[]; add: Item[]} {
  const take = new Map(taken.map((item) => [item.id, item]));
  let grew = true;
  while (grew) {
    grew = false;
    for (const item of bItems) {
      if (!take.has(item.id) && item.attachment && take.has(item.attachment.toId)) {
        take.set(item.id, item);
        grew = true;
      }
    }
  }
  const remove = comparison.pairs.filter((pair) => take.has(pair.b.id)).map((pair) => pair.a.id);
  const ids = new Map([...take.keys()].map((id) => [id, newId()]));
  const assemblies = new Map<string, string>();
  const add = [...take.values()]
    .sort((p, q) => Number(Boolean(p.attachment && take.has(p.attachment.toId))) - Number(Boolean(q.attachment && take.has(q.attachment.toId))))
    .map((item) => {
      const id = ids.get(item.id)!;
      const assemblyId = item.assemblyId ? (assemblies.get(item.assemblyId) ?? assemblies.set(item.assemblyId, newId()).get(item.assemblyId)!) : null;
      return {
        ...item,
        id,
        // Copies of one product taken together stay one product here.
        groupId: ids.get(item.groupId) ?? id,
        assemblyId,
        attachment: item.attachment && ids.has(item.attachment.toId) ? {...item.attachment, toId: ids.get(item.attachment.toId)!} : null,
      };
    });
  return {remove, add};
}

/** A push said in words: "about 35 cm to the right", on the plan as it is drawn (y runs down the page). */
export function describePush(push: Point2D): string {
  const cm = Math.max(1, Math.round(Math.hypot(push.x, push.y) * 100));
  const across = Math.abs(push.x) >= Math.abs(push.y);
  const way = across ? (push.x > 0 ? 'to the right' : 'to the left') : push.y > 0 ? 'down' : 'up';
  return `about ${cm} cm ${way} on the plan`;
}

/**
 * Whether two projects are on one floor plan: the same rooms, in the same
 * places to the centimetre. Their walls may differ, one changed by hand.
 */
export function planKey(rooms: {id: string; polygon: Point2D[]}[]): string {
  return rooms
    .map((room) => `${room.id}:${room.polygon.map((p) => `${Math.round(p.x * 100)},${Math.round(p.y * 100)}`).join(' ')}`)
    .sort()
    .join('|');
}
