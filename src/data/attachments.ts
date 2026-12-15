/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Placement constraints between linked pieces.
 *
 * Grouping alone only says that pieces travel together — it says nothing about
 * how they meet, so a set of cabinet doors and the cabinet are two boxes that
 * happen to move in step, and the render has to guess. An attachment states
 * the relationship: these doors are on the front of that cabinet, this
 * soundbar is on top of it.
 *
 * Once stated, the attached piece's position is *derived* rather than dragged.
 * That is the point of the feature: flush is flush, and it stays flush when
 * the host is moved, turned or resized.
 *
 * Kept free of React so the geometry can be tested directly.
 */

import {AttachmentRelation, ItemAttachment, Item} from '../types/items';

/** Gap left between a piece hung above another and the top of that one. */
const CLEARANCE = 0.12;
/** Height of a piece hung above nothing in particular. */
const DEFAULT_MOUNT_HEIGHT = 1.0;

/**
 * Which in-plan axis a relation fixes. The other one is the user's to choose,
 * and is remembered in the attachment's offset.
 *
 * - `none` — stacked, contained or tucked under. Only the height is fixed, so
 *   the piece can sit anywhere on the host.
 * - `depth` — against the front or back face. Pinned front-to-back, free
 *   across the host's width.
 * - `width` — against a side. Pinned left-to-right, free front-to-back.
 */
export type PinnedAxis = 'none' | 'depth' | 'width';

export interface RelationSpec {
  relation: AttachmentRelation;
  /** For the picker. */
  label: string;
  /** Used in render prompts; reads as "<phrase> the oak dresser". */
  phrase: string;
  /** Whether the attached piece leaves the floor. */
  raised: boolean;
  pins: PinnedAxis;
}

/**
 * The relations on offer, in the order they are shown. Deliberately a short
 * list of things that actually happen to items, rather than a general
 * constraint solver.
 */
export const RELATIONS: RelationSpec[] = [
  {relation: 'onTopOf', label: 'On top of', phrase: 'standing on', raised: true, pins: 'none'},
  {relation: 'inside', label: 'Inside', phrase: 'sitting inside', raised: false, pins: 'none'},
  {relation: 'frontOf', label: 'On the front of', phrase: 'fitted to the front of', raised: false, pins: 'depth'},
  {relation: 'behind', label: 'Behind', phrase: 'tucked behind', raised: false, pins: 'depth'},
  {relation: 'leftOf', label: 'To the left of', phrase: 'against the left-hand side of', raised: false, pins: 'width'},
  {relation: 'rightOf', label: 'To the right of', phrase: 'against the right-hand side of', raised: false, pins: 'width'},
  {relation: 'under', label: 'Underneath', phrase: 'tucked under', raised: false, pins: 'none'},
  {relation: 'above', label: 'On the wall above', phrase: 'mounted on the wall above', raised: true, pins: 'none'},
];

const BY_RELATION = new Map(RELATIONS.map((spec) => [spec.relation, spec]));

export function relationSpec(relation: AttachmentRelation): RelationSpec {
  return BY_RELATION.get(relation) ?? RELATIONS[0];
}

/** "standing on", for building a prompt clause. */
export function relationPhrase(relation: AttachmentRelation): string {
  return relationSpec(relation).phrase;
}

const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

const clamp = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value));

/**
 * Where a piece may sit along the axes its relation leaves free.
 *
 * The centre is kept over the host's own footprint, so "on top of" still
 * means on top of — a piece may overhang by up to half its own size, which is
 * what a speaker on the end of a shelf unit actually does, but it cannot
 * float off into the room and still claim to be standing on anything.
 */
export function clampOffset(
  relation: AttachmentRelation,
  host: Item,
  offset: {x: number; y: number},
): {x: number; y: number} {
  const hw = host.dimensions.width / 2;
  const hd = host.dimensions.depth / 2;

  return {
    x: Number(clamp(offset.x, hw).toFixed(3)),
    y: Number(clamp(offset.y, hd).toFixed(3)),
  };
}

/**
 * Where an attached piece belongs, in the host's own frame.
 *
 * Plan rotation 0 means the front faces +y, so "in front of" is +y and the
 * host's own left is -x. A relation fixes one axis and leaves the other to
 * the stored offset, which is why two speakers can both be on top of the same
 * unit without ending up in the same place.
 */
function localOffset(
  relation: AttachmentRelation,
  host: Item,
  item: Item,
  stored: {x: number; y: number} | undefined,
): {x: number; y: number} {
  const hw = host.dimensions.width / 2;
  const hd = host.dimensions.depth / 2;
  const iw = item.dimensions.width / 2;
  const id = item.dimensions.depth / 2;
  const free = clampOffset(relation, host, stored ?? {x: 0, y: 0});

  switch (relation) {
    // Flush against a face: half of each piece, so the two surfaces meet.
    // Across the face the piece stays where it was put.
    case 'frontOf':
      return {x: free.x, y: hd + id};
    case 'behind':
      return {x: free.x, y: -(hd + id)};
    case 'leftOf':
      return {x: -(hw + iw), y: free.y};
    case 'rightOf':
      return {x: hw + iw, y: free.y};
    // Stacked, contained or tucked under: the relation fixes the height and
    // nothing else, so both plan axes are the user's.
    default:
      return free;
  }
}

/**
 * An item's current position expressed in its host's frame — the inverse of
 * what `resolvePlacement` does, used to capture where a piece already is when
 * it is attached, and to follow it when it is dragged.
 */
export function offsetInHostFrame(
  item: {placement: {x: number; y: number}},
  host: Item,
): {x: number; y: number} {
  const dx = item.placement.x - host.placement.x;
  const dy = item.placement.y - host.placement.y;
  // Undo the host's heading by rotating the other way.
  const radians = toRadians(-host.placement.rotation);
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);

  return {
    x: Number((dx * cos - dy * sin).toFixed(3)),
    y: Number((dx * sin + dy * cos).toFixed(3)),
  };
}

/**
 * The piece an assembly is arranged around, or null if none has been chosen.
 *
 * Always the user's choice — guessing it from size would quietly decide which
 * pieces are movable on their own, and get it wrong for any group where the
 * biggest thing is not the one the others hang off. Until one is chosen the
 * group simply behaves as it always did and travels as a unit.
 */
export function anchorOf(
  items: Item[],
  assemblyId: string | null | undefined,
): Item | null {
  if (!assemblyId) return null;
  return items.find((item) => item.assemblyId === assemblyId && item.assemblyAnchor) ?? null;
}

/**
 * Height of the underside of an attached piece above its host's underside.
 * Null when the relation says nothing about height.
 */
/** The pots a plant grows in (not their saucers); a plant inside one stands on its soil, not its bottom. */
const POTS = new Set(['potRound', 'potRect', 'potRail']);
/** How far up a pot its soil comes, as a share of its height. */
const SOIL_LINE = 0.85;

function localBase(relation: AttachmentRelation, host: Item, item?: Item): number | null {
  const hostHeight = host.dimensions.height ?? 0;

  if (relation === 'inside' && item?.category === 'plant' && POTS.has(host.category)) {
    return Number((hostHeight * SOIL_LINE).toFixed(3));
  }

  switch (relation) {
    case 'onTopOf':
      return hostHeight;
    case 'above':
      return hostHeight > 0 ? hostHeight + CLEARANCE : DEFAULT_MOUNT_HEIGHT;
    case 'under':
    case 'inside':
    case 'frontOf':
    case 'behind':
    case 'leftOf':
    case 'rightOf':
      return 0;
    default:
      return null;
  }
}

/** Index by id, for walking attachment chains. */
function byId(items: Item[]): Map<string, Item> {
  return new Map(items.map((item) => [item.id, item]));
}

/**
 * The host chain above an item, nearest first, stopping at a cycle or a
 * missing host. Every walk over attachments goes through here, because a user
 * can always ask for A on B while B is on A.
 */
export function attachmentChain(item: Item, items: Item[]): Item[] {
  const index = byId(items);
  const chain: Item[] = [];
  const seen = new Set<string>([item.id]);

  let current = item;
  while (current.attachment) {
    const host = index.get(current.attachment.toId);
    if (!host || seen.has(host.id)) break;
    seen.add(host.id);
    chain.push(host);
    current = host;
  }

  return chain;
}

/** True when attaching `item` to `hostId` would close a loop. */
export function wouldCycle(itemId: string, hostId: string, items: Item[]): boolean {
  if (itemId === hostId) return true;
  const host = items.find((entry) => entry.id === hostId);
  if (!host) return false;
  return attachmentChain(host, items).some((entry) => entry.id === itemId);
}

/**
 * Height of the underside of a piece above the floor, following its
 * attachment chain. A soundbar on a cabinet that is itself on a plinth ends up
 * on top of both.
 */
export function attachmentBase(
  item: Item,
  items: Item[],
  rootBase: (root: Item) => number = () => 0,
): number | null {
  if (!item.attachment) return null;

  const index = byId(items);
  const host = index.get(item.attachment.toId);
  if (!host || wouldCycle(item.id, host.id, items)) return null;

  const local = localBase(item.attachment.relation, host, item);
  if (local === null) return null;

  return Number((baseOf(host, items, rootBase) + local).toFixed(3));
}

/**
 * Underside height of any piece, attached or not. `rootBase` lifts the piece
 * at the bottom of a chain off the floor, so a plant set inside a pot on the
 * terrace wall ends up on the wall too.
 */
function baseOf(item: Item, items: Item[], rootBase: (root: Item) => number): number {
  return attachmentBase(item, items, rootBase) ?? rootBase(item);
}

/**
 * The placement an attached piece should have, given its host. Null when it is
 * not attached, or the attachment cannot be honoured.
 *
 * `rotation` is null when the relation does not dictate one, in which case the
 * piece keeps whatever heading it had.
 */
export function resolvePlacement(
  item: Item,
  items: Item[],
): {x: number; y: number; rotation: number | null} | null {
  if (!item.attachment) return null;

  const host = items.find((entry) => entry.id === item.attachment!.toId);
  if (!host || wouldCycle(item.id, host.id, items)) return null;

  const spec = relationSpec(item.attachment.relation);
  const offset = localOffset(item.attachment.relation, host, item, item.attachment.offset);
  const radians = toRadians(host.placement.rotation);
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const heading = ((host.placement.rotation % 360) + 360) % 360;

  return {
    x: Number((host.placement.x + offset.x * cos - offset.y * sin).toFixed(3)),
    y: Number((host.placement.y + offset.x * sin + offset.y * cos).toFixed(3)),
    // A piece fixed to a face must be parallel to it — doors that do not share
    // the cabinet's heading are not doors. A piece merely standing on one is
    // free to face where it likes, which is how a surround speaker gets toed
    // in towards the seating while still sitting on the shelf.
    rotation: spec.pins === 'none' ? null : Number(heading.toFixed(1)),
  };
}

/**
 * Re-derives the placement of every attached piece, hosts before dependants.
 *
 * Called after anything that moves, turns or resizes a piece, which is what
 * keeps a constraint a constraint rather than a one-off snap. Returns the same
 * array when nothing moved, so React state does not churn.
 */
export function settleAttachments(items: Item[]): Item[] {
  if (!items.some((item) => item.attachment)) return items;

  // Hosts first: settling a cabinet before its doors means the doors are
  // placed against where the cabinet actually ended up.
  const depth = new Map<string, number>();
  for (const item of items) depth.set(item.id, attachmentChain(item, items).length);

  const order = [...items].sort((a, b) => (depth.get(a.id) ?? 0) - (depth.get(b.id) ?? 0));

  const working = new Map(items.map((item) => [item.id, item]));
  let changed = false;

  for (const entry of order) {
    const item = working.get(entry.id)!;
    if (!item.attachment) continue;

    const placement = resolvePlacement(item, [...working.values()]);
    if (!placement) continue;

    const current = item.placement;
    const rotation = placement.rotation ?? current.rotation;
    if (current.x === placement.x && current.y === placement.y && current.rotation === rotation) {
      continue;
    }

    working.set(item.id, {
      ...item,
      placement: {x: placement.x, y: placement.y, rotation},
    });
    changed = true;
  }

  if (!changed) return items;
  return items.map((item) => working.get(item.id)!);
}

/**
 * Drops constraints that no longer make sense: an attachment to a missing
 * host, to a host in a different assembly, or one that closes a loop; and a
 * main-element mark on a piece that is no longer in a group, or that is
 * itself being positioned by something else.
 *
 * Runs after removals and ungrouping so a stale constraint can never pin a
 * piece to something that is not there.
 */
export function pruneAttachments(items: Item[]): Item[] {
  if (!items.some((item) => item.attachment || item.assemblyAnchor)) return items;

  const index = byId(items);
  let changed = false;

  // At most one main element per assembly; a later duplicate loses the mark.
  const claimed = new Set<string>();

  const next = items.map((item) => {
    let result = item;

    if (item.assemblyAnchor) {
      const keep = Boolean(item.assemblyId) && !claimed.has(item.assemblyId!);
      if (keep) claimed.add(item.assemblyId!);
      else {
        result = {...result, assemblyAnchor: false};
        changed = true;
      }
    }

    if (result.attachment) {
      const host = index.get(result.attachment.toId);
      const valid =
        host !== undefined &&
        host.id !== result.id &&
        Boolean(result.assemblyId) &&
        host.assemblyId === result.assemblyId &&
        // The main element is what the others are arranged around, so it is
        // never arranged around anything itself.
        !result.assemblyAnchor &&
        !wouldCycle(result.id, host.id, items);

      if (!valid) {
        result = {...result, attachment: null};
        changed = true;
      }
    }

    return result;
  });

  return changed ? next : items;
}

/** Reads a stored attachment back, rejecting anything malformed. */
export function parseAttachment(value: unknown): ItemAttachment | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Partial<ItemAttachment>;
  if (typeof raw.toId !== 'string' || !raw.toId) return null;
  if (!BY_RELATION.has(raw.relation as AttachmentRelation)) return null;

  const attachment: ItemAttachment = {toId: raw.toId, relation: raw.relation as AttachmentRelation};

  // An offset written before offsets existed, or a corrupt one, simply means
  // the piece sits centred — the behaviour this used to have.
  const offset = raw.offset;
  if (offset && Number.isFinite(offset.x) && Number.isFinite(offset.y)) {
    attachment.offset = {x: offset.x, y: offset.y};
  }

  return attachment;
}
