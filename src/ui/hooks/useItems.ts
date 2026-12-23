/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The item registry: the list of items placed on the plan, plus the
 * operations the UI performs on it.
 *
 * Starts from the open project's items; the workspace saves them back. The
 * stored shape is validated on open rather than trusted, because a
 * half-written or older-version entry should cost one item, not the whole
 * registry.
 */

import {useCallback, useRef, useState} from 'react';
import {APARTMENT_DATA, findRoomAt} from '../../data/floorplanData';
import {
  anchorOf,
  clampOffset,
  offsetInHostFrame,
  parseAttachment,
  pruneAttachments,
  settleAttachments,
  wouldCycle,
} from '../../data/attachments';
import {classifyItem, getCategory, isLight, MAX_MOUNT_HEIGHT, resolveDimensions} from '../../data/itemCategories';
import {lightingFromCollected, parseLighting, withLighting} from '../../data/itemLighting';
import {snapToParapet} from '../../data/terrace';
import {PlantRef} from '../../types/items';
import {ParapetPlacement} from '../../types/terrace';
import {ItemSourcing, OfferSummary} from '../../types/vendors';
import {applyItemChange, ItemChange} from '../../mcp/changes';
import {
  AttachmentRelation,
  CollectedLighting,
  CollectedProduct,
  ItemAppearance,
  ItemCategory,
  ItemDimensions,
  Item,
  ItemMode,
  ItemModel,
  ItemPlacement,
  ItemPrice,
  ModelAnatomy,
  StoredAnatomy,
} from '../../types/items';


function newId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `f_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** A file in the media folder, as the desktop store names them. */
const MEDIA_FILE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,100}\.(png|jpe?g|webp|glb)$/i;
const HEX_COLOUR = /^#[0-9a-f]{6}$/i;

/** A stored photo reading, or null when it is not one this build can use. */
function parseAppearance(raw: unknown): ItemAppearance | null {
  const a = raw as Record<string, unknown> | null;
  if (!a || typeof a !== 'object' || typeof a.source !== 'string' || !isFiniteNumber(a.version)) return null;
  if (a.kind !== 'cutout' && a.kind !== 'scene') return null;
  const colours = (Array.isArray(a.colours) ? (a.colours as ({hex?: unknown; share?: unknown} | null)[]) : [])
    .filter(
      (c): c is {hex: string; share: number} =>
        c != null && typeof c.hex === 'string' && HEX_COLOUR.test(c.hex) && isFiniteNumber(c.share),
    )
    .slice(0, 8)
    .map((c) => ({hex: c.hex.toLowerCase(), share: Math.max(0, Math.min(1, c.share))}));
  return {
    source: a.source,
    version: a.version,
    kind: a.kind,
    cutoutFile: typeof a.cutoutFile === 'string' && MEDIA_FILE.test(a.cutoutFile) ? a.cutoutFile : null,
    aspect: isFiniteNumber(a.aspect) && a.aspect > 0 ? a.aspect : null,
    colours,
  };
}

const GLASS_PLACES = new Set(['across', 'left', 'middle', 'right', 'upper', 'lower']);
const SPANS = new Set(['whole', 'left', 'middle', 'right']);

/** A model's stored form, as far as it is well made; undefined otherwise, and it is read again. */
function parseAnatomy(raw: unknown): StoredAnatomy | undefined {
  const a = raw as Record<string, unknown> | null;
  if (!a || typeof a !== 'object' || !a.form || typeof a.form !== 'object') return undefined;
  if (!isFiniteNumber(a.width) || !isFiniteNumber(a.depth) || !isFiniteNumber(a.version)) return undefined;
  const f = a.form as Record<string, unknown>;
  const form: ModelAnatomy = {};
  const c = f.compartments as Record<string, unknown> | undefined;
  if (c && typeof c === 'object' && ['count', 'across', 'high', 'width', 'height'].every((key) => isFiniteNumber(c[key])) && SPANS.has(String(c.span))) {
    form.compartments = {
      count: c.count as number,
      across: c.across as number,
      high: c.high as number,
      width: c.width as number,
      height: c.height as number,
      span: c.span as NonNullable<ModelAnatomy['compartments']>['span'],
    };
  }
  if (Array.isArray(f.glass)) {
    const glass = f.glass.filter((place): place is NonNullable<ModelAnatomy['glass']>[number] => GLASS_PLACES.has(String(place)));
    if (glass.length) form.glass = glass;
  }
  const legs = f.legs as Record<string, unknown> | undefined;
  if (legs && typeof legs === 'object' && isFiniteNumber(legs.clearance)) form.legs = {clearance: legs.clearance};
  return {
    form,
    width: a.width,
    depth: a.depth,
    height: isFiniteNumber(a.height) ? a.height : null,
    turn: isFiniteNumber(a.turn) ? ((Math.round(a.turn) % 4) + 4) % 4 : 0,
    version: Math.round(a.version),
  };
}

/** A stored 3D model, or null when its file is not one the media folder could hold. */
function parseModel(raw: unknown): ItemModel | null {
  const m = raw as Record<string, unknown> | null;
  if (!m || typeof m !== 'object' || typeof m.file !== 'string' || !/\.glb$/i.test(m.file) || !MEDIA_FILE.test(m.file)) {
    return null;
  }
  return {
    file: m.file,
    source: typeof m.source === 'string' ? m.source : '',
    turn: isFiniteNumber(m.turn) ? ((Math.round(m.turn) % 4) + 4) % 4 : 0,
    use: m.use !== false,
    maker: typeof m.maker === 'string' ? m.maker.slice(0, 40) : '',
    createdAt: typeof m.createdAt === 'string' ? m.createdAt : '',
    // Models from before there was a choice are TripoSR's own surface.
    style: m.style === 'outline' || m.style === 'product' ? m.style : 'reconstruction',
    ...(m.uncertain === true ? {uncertain: true} : {}),
    ...(isFiniteNumber(m.version) && Number.isInteger(m.version) && m.version > 0 ? {version: m.version} : {}),
    ...(m.pageChecked === true ? {pageChecked: true} : {}),
    ...(typeof m.from === 'string' && /^https:\/\//.test(m.from) ? {from: m.from.slice(0, 600)} : {}),
    ...(parseAnatomy(m.anatomy) ? {anatomy: parseAnatomy(m.anatomy)} : {}),
  };
}

/** Rejects anything that would break rendering; returns null to skip the entry. */
/** What a plant set in a pot is made of: its name, size and picture, and which catalogue plant it is. */
export interface PlantInput {
  name: string;
  dimensions: ItemDimensions;
  plant: PlantRef;
  imageFile?: string | null;
  description?: string;
  notes?: string;
  url?: string;
}

/** A pot swapped for others: see UseItemsResult.swapPots. */
export interface SwapRequest {
  /** The pots it takes the place of. */
  pots: string[];
  /** Saucers that go with them, when a new one replaces them or the new pot needs none. */
  remove: string[];
  pot: CollectedProduct;
  saucer: CollectedProduct | null;
  /** The pot's and the saucer's sizes as they were judged, over what this reading of their pages says. */
  potDimensions?: ItemDimensions;
  saucerDimensions?: ItemDimensions;
  placement: ItemPlacement;
  /** Each plant, by id, and where in the new pot it stands, in the pot's own frame. */
  plants: {id: string; offset: {x: number; y: number}}[];
}

/** Whether a piece is the plant growing in a pot. */
export function isPlantIn(item: Item, potId: string): boolean {
  return item.category === 'plant' && item.attachment?.toId === potId && item.attachment.relation === 'inside';
}

function parsePlantRef(raw: unknown): PlantRef | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Record<string, unknown>;
  const text = (value: unknown) => (typeof value === 'string' ? value : '');
  if (!text(p.id) || !text(p.latin)) return null;
  return {id: text(p.id), hu: text(p.hu), en: text(p.en), latin: text(p.latin)};
}
const MATCHES = new Set(['exact', 'variant', 'similar']);
const AVAILABILITY = new Set(['in_stock', 'out_of_stock', 'preorder', 'unknown']);

function parseOfferSummary(raw: unknown): OfferSummary | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const text = (value: unknown, max = 300) => (typeof value === 'string' && value ? value.slice(0, max) : null);
  const amount = (value: unknown) => (isFiniteNumber(value) && value >= 0 ? value : null);
  if (!text(o.vendorId) || !text(o.name) || !MATCHES.has(o.match as string)) return null;
  return {
    vendorId: text(o.vendorId, 80)!,
    vendor: text(o.vendor, 80) ?? '',
    url: typeof o.url === 'string' && /^https?:\/\//.test(o.url) ? o.url.slice(0, 2000) : null,
    name: text(o.name)!,
    brand: text(o.brand, 80),
    mpn: text(o.mpn, 80),
    gtin: text(o.gtin, 20),
    availability: AVAILABILITY.has(o.availability as string) ? (o.availability as OfferSummary['availability']) : null,
    net: amount(o.net),
    gross: amount(o.gross),
    currency: text(o.currency, 3),
    match: o.match as OfferSummary['match'],
  };
}

function parseSourcing(raw: unknown): ItemSourcing | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Record<string, unknown>;
  const chosen = parseOfferSummary(s.chosen);
  if (!chosen || typeof s.query !== 'string' || typeof s.searchedAt !== 'string') return null;
  return {
    query: s.query.slice(0, 200),
    searchedAt: s.searchedAt,
    basis: s.basis === 'gross' ? 'gross' : 'net',
    chosen,
    others: (Array.isArray(s.others) ? s.others : []).slice(0, 30).map(parseOfferSummary).filter((o): o is OfferSummary => o !== null),
  };
}

/** Which designed item a piece was placed from (BLOK.ITEM-DESIGNER): its id in the app's list, and the version. */
function parseDesign(raw: unknown): {id: string; version: number} | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as Record<string, unknown>;
  if (typeof d.id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,40}$/.test(d.id)) return null;
  if (!isFiniteNumber(d.version) || !Number.isInteger(d.version) || d.version < 1) return null;
  return {id: d.id, version: d.version};
}

/** A stored price: the amount is checked as it is read, the currency is kept as it was. */
type StoredPrice = {amount?: unknown; currency?: string | null} | null;

/** What a stored item may hold: unknown until looked at, apart from the few nested fields read below. */
type StoredItem = {[K in keyof Item]?: unknown} & {
  dimensions?: {width?: unknown; depth?: unknown; height?: unknown} | null;
  placement?: {x?: unknown; y?: unknown; rotation?: unknown} | null;
  price?: StoredPrice;
  previousPrice?: StoredPrice;
  plantOffer?: {shop?: unknown; name?: unknown} | null;
  dimensionConfidence?: Item['dimensionConfidence'] | null;
  dimensionEvidence?: Item['dimensionEvidence'] | null;
};

function reviveItem(raw: unknown): Item | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as StoredItem;

  const dimensions = item.dimensions;
  if (!dimensions || !isFiniteNumber(dimensions.width) || !isFiniteNumber(dimensions.depth)) return null;
  if (dimensions.width <= 0 || dimensions.depth <= 0) return null;

  const placement = item.placement;
  if (!placement || !isFiniteNumber(placement.x) || !isFiniteNumber(placement.y)) return null;

  const id = typeof item.id === 'string' ? item.id : newId();

  return {
    id,
    // Registries written before copies existed have no groupId; an item is
    // then simply its own group of one.
    groupId: typeof item.groupId === 'string' ? item.groupId : id,
    assemblyId: typeof item.assemblyId === 'string' ? item.assemblyId : null,
    attachment: parseAttachment(item.attachment),
    assemblyAnchor: item.assemblyAnchor === true,
    url: typeof item.url === 'string' ? item.url : '',
    name: typeof item.name === 'string' && item.name ? item.name : 'Untitled item',
    category: (typeof item.category === 'string' ? item.category : 'generic') as ItemCategory,
    dimensions: {
      width: dimensions.width,
      depth: dimensions.depth,
      height: isFiniteNumber(dimensions.height) ? dimensions.height : undefined,
    },
    dimensionsEstimated: Boolean(item.dimensionsEstimated),
    dimensionConfidence: item.dimensionConfidence ?? 'none',
    dimensionEvidence: item.dimensionEvidence ?? undefined,
    price:
      item.price && isFiniteNumber(item.price.amount)
        ? {amount: item.price.amount, currency: item.price.currency ?? null}
        : null,
    priceSource: typeof item.priceSource === 'string' ? item.priceSource : null,
    priceCheckedAt: typeof item.priceCheckedAt === 'string' ? item.priceCheckedAt : null,
    previousPrice:
      item.previousPrice && isFiniteNumber(item.previousPrice.amount)
        ? {amount: item.previousPrice.amount, currency: item.previousPrice.currency ?? null}
        : null,
    imageUrl: typeof item.imageUrl === 'string' ? item.imageUrl : null,
    imageFile: typeof item.imageFile === 'string' ? item.imageFile : null,
    placement: {
      x: placement.x,
      y: placement.y,
      rotation: isFiniteNumber(placement.rotation) ? placement.rotation : 0,
    },
    description: typeof item.description === 'string' ? item.description : undefined,
    hidden: item.hidden === true,
    wallMounted: item.wallMounted === true,
    // One or the other: the wall wins in a file that somehow says both.
    ceilingMounted: item.ceilingMounted === true && item.wallMounted !== true,
    mountHeight:
      isFiniteNumber(item.mountHeight) && item.mountHeight >= 0 && item.mountHeight <= MAX_MOUNT_HEIGHT
        ? item.mountHeight
        : null,
    parapetPlacement: item.parapetPlacement === 'top' || item.parapetPlacement === 'foot' ? item.parapetPlacement : null,
    appearance: parseAppearance(item.appearance),
    model: parseModel(item.model),
    ...(item.doorSide === 'right' || item.doorSide === 'left' ? {doorSide: item.doorSide} : {}),
    plant: parsePlantRef(item.plant),
    plantOffer:
      item.plantOffer && typeof item.plantOffer.shop === 'string' && typeof item.plantOffer.name === 'string'
        ? {shop: item.plantOffer.shop, name: item.plantOffer.name}
        : null,
    ...(parseSourcing(item.sourcing) ? {sourcing: parseSourcing(item.sourcing)} : {}),
    ...(parseDesign(item.design) ? {design: parseDesign(item.design)} : {}),
    ...(parseLighting(item.lighting) ? {lighting: parseLighting(item.lighting)} : {}),
    collectedAt: typeof item.collectedAt === 'string' ? item.collectedAt : new Date().toISOString(),
    notes: typeof item.notes === 'string' ? item.notes : undefined,
  };
}

/** A stored item list, keeping every entry that can be drawn. */
export function reviveItems(raw: unknown): Item[] {
  if (!Array.isArray(raw)) return [];
  return raw.map(reviveItem).filter((entry): entry is Item => entry !== null);
}

/** A stored item mode; anything else, an Apartment Planner project's included, is domestic. */
export function reviveItemMode(raw: unknown): ItemMode {
  return raw === 'industrial' ? 'industrial' : 'domestic';
}

/**
 * Stages a new arrival in a tidy row rather than dropping everything on the
 * same spot. Items are laid left to right by their real width and wrapped when
 * they run past the plan, so a 2.3 m sofa and a 1.8 m bed do not land on top
 * of each other and become impossible to pick apart.
 *
 * Only the initial position; the user drags from here.
 */
export function nextPlacement(items: Item[], size: {width: number; depth: number}): ItemPlacement {
  const GAP = 0.3;
  // Start inside the flat rather than at the bounding box corner, which falls
  // on the balcony.
  const left = 0.3;
  const right = APARTMENT_DATA.boundingBox.maxX - 0.4;

  let cursorX = left;
  let cursorY = 0.3;
  let rowDepth = 0;

  const place = (width: number, depth: number): ItemPlacement => {
    if (cursorX > left && cursorX + width > right) {
      cursorX = left;
      cursorY += rowDepth + GAP;
      rowDepth = 0;
    }
    const placement = {
      x: Number((cursorX + width / 2).toFixed(3)),
      y: Number((cursorY + depth / 2).toFixed(3)),
      rotation: 0,
    };
    cursorX += width + GAP;
    rowDepth = Math.max(rowDepth, depth);
    return placement;
  };

  for (const item of items) place(item.dimensions.width, item.dimensions.depth);
  return place(size.width, size.depth);
}

/**
 * Where an extra copy goes: beside the one it was cloned from, preferring a
 * spot still inside the same room so a pair of surround speakers does not end
 * up with one of them in the hallway.
 */
function placeCopy(source: Item): ItemPlacement {
  const gap = 0.12;
  const room = findRoomAt(source.placement);
  const offsets = [
    {x: source.dimensions.width + gap, y: 0},
    {x: -(source.dimensions.width + gap), y: 0},
    {x: 0, y: source.dimensions.depth + gap},
    {x: 0, y: -(source.dimensions.depth + gap)},
  ];

  for (const offset of offsets) {
    const candidate = {
      x: Number((source.placement.x + offset.x).toFixed(3)),
      y: Number((source.placement.y + offset.y).toFixed(3)),
      rotation: source.placement.rotation,
    };
    if (!room || findRoomAt(candidate)?.id === room.id) return candidate;
  }

  // Every side leaves the room: nudge it anyway rather than stacking exactly.
  return {
    x: Number((source.placement.x + offsets[0].x).toFixed(3)),
    y: source.placement.y,
    rotation: source.placement.rotation,
  };
}

export interface UseItemsResult {
  items: Item[];
  /** Everything currently picked; shift-click adds to it. */
  selectedIds: string[];
  /** The most recent pick, which the detail editor acts on. */
  selectedId: string | null;
  selected: Item | null;
  select: (id: string | null, additive?: boolean) => void;
  /** Links the current selection so the pieces move and turn together. */
  groupSelected: () => void;
  /** Breaks up the assembly the given item belongs to. */
  ungroup: (id: string) => void;
  /**
   * Fixes an item to another in the same assembly, which then positions it.
   * The piece keeps where it already stands along the axes the relation
   * leaves free. Refuses a host outside the assembly, or one that would close
   * a loop.
   */
  attach: (id: string, toId: string, relation: AttachmentRelation) => void;
  /** Releases an item from its host; it keeps the position it was left in. */
  detach: (id: string) => void;
  /**
   * Makes an item the piece its assembly is arranged around: the default host
   * for the others, the point the set turns about, and the only member that
   * carries the whole group when dragged.
   */
  setAnchor: (id: string) => void;
  /** Drops the choice, so the group travels as one again. */
  clearAnchor: (id: string) => void;
  addFromCollected: (collected: CollectedProduct) => Item;
  addManual: (input: {name: string; dimensions: ItemDimensions; category?: ItemCategory; url?: string}) => Item;
  /**
   * Sets a plant in a pot: a new piece inside it, in one assembly with it so
   * the two travel together, in place of whatever plant grew there. Null when
   * the pot is gone.
   */
  plantIn: (potId: string, input: PlantInput) => Item | null;
  /**
   * Puts a new pot, read off its product page, in place of one or two others:
   * at `placement`, with their plants inside it at `plants`' offsets, in the
   * old pots' group. The old pots go, and the saucers named in `remove` with
   * them; a new saucer, if given, goes under the new pot. Null when none of the
   * old pots is there any more.
   */
  swapPots: (request: SwapRequest) => Item | null;
  remove: (id: string) => void;
  /** Adds one more copy of an item, placed beside it. Returns the new copy. */
  duplicate: (id: string) => Item | null;
  /** Removes the most recently added copy sharing this item's groupId and room. */
  removeCopy: (id: string) => void;
  /**
   * Applies a re-read price to every item pointing at the same URL.
   * Touches nothing else, so a hand-corrected footprint survives a refresh,
   * and skips prices set by hand.
   *
   * @returns whether the amount actually moved
   */
  recordPriceCheck: (url: string, price: ItemPrice | null, priceSource: string | null) => boolean;
  /**
   * Sets the lighting data re-read from a lamp's product page on every light pointing at that URL, and
   * nothing else on them: size, price, place, model and name stay as they were. A value the user
   * has typed in stays, as the page does not get to overrule it. A reading that carries no lighting
   * (an older reader) changes nothing.
   */
  recordLighting: (url: string, collected: CollectedLighting | undefined | null) => void;
  /**
   * Sets a product's price by hand, zero included; null clears it. Copies
   * share one card and one price, so this applies to every item with the
   * same groupId. A price set this way outranks the product page on refresh;
   * clearing it hands the price back to the page.
   */
  setPrice: (id: string, price: ItemPrice | null) => void;
  clear: () => void;
  update: (id: string, patch: Partial<Item>) => void;
  /**
   * A change asked for by an assistant through the MCP server
   * (src/mcp/changes.ts), applied as the file would have it applied; the item
   * as it now is, null once removed. Throws for an item that is not here.
   */
  applyChange: (change: ItemChange) => Item | null;
  /**
   * Sets what was made from a product photo, its reading or its 3D model, on
   * every item showing that photo: copies share them.
   */
  applyToPhoto: (imageFile: string, patch: Pick<Partial<Item>, 'appearance' | 'model' | 'builtInModelOff'>) => void;
  /**
   * Renames a product. Copies share one card and one name, so this applies to
   * every item with the same groupId rather than splitting the stack.
   */
  rename: (id: string, name: string) => void;
  /**
   * Puts a planter on top of the terrace's outer wall or at its foot, snapped
   * to the nearest stretch of it; null lets it stand freely again. A placed
   * planter slides along the wall when it is dragged.
   */
  setParapetPlacement: (id: string, placement: ParapetPlacement | null) => void;
  move: (id: string, position: {x: number; y: number}) => void;
  /**
   * Turns a piece by `degrees`. A piece in a group turns the whole group, as
   * one, about its main element; `alone` turns just the piece.
   */
  rotate: (id: string, degrees: number, options?: TurnOptions) => void;
  /** Turns a piece to face `degrees`, its group with it unless `alone`. */
  setRotation: (id: string, degrees: number, options?: TurnOptions) => void;
}

export interface TurnOptions {
  /** Turn only this piece, not the group it is in. */
  alone?: boolean;
}

/**
 * Whether turning this piece turns its group. Any member does: a group is
 * turned as one, whichever piece the turn starts from, which is what a
 * soundbar on its cabinet or doors on a bookcase need. Moving is different,
 * since a member slides on its own once the group has a main element.
 */
function turnsTogether(source: Item, options?: TurnOptions): boolean {
  return Boolean(source.assemblyId) && !options?.alone;
}

/**
 * The point a piece turns about: its own centre, or, when its group turns
 * with it, the group's main element, or the middle of the group when it has
 * none. The rotation handle measures its angle about this, so the drag stays
 * steady while the piece itself swings round it.
 */
export function rotationPivot(items: Item[], id: string, options?: TurnOptions): {x: number; y: number} | null {
  const source = items.find((item) => item.id === id);
  if (!source) return null;
  if (!turnsTogether(source, options)) return {x: source.placement.x, y: source.placement.y};
  const anchor = anchorOf(items, source.assemblyId);
  if (anchor) return {x: anchor.placement.x, y: anchor.placement.y};
  const members = assemblyOf(items, source);
  return {
    x: members.reduce((sum, item) => sum + item.placement.x, 0) / members.length,
    y: members.reduce((sum, item) => sum + item.placement.y, 0) / members.length,
  };
}

/** Every item that moves when `source` does — its assembly, or just itself. */
function assemblyOf(items: Item[], source: Item): Item[] {
  if (!source.assemblyId) return [source];
  return items.filter((item) => item.assemblyId === source.assemblyId);
}

/**
 * Whether dragging this piece takes the whole assembly with it. (Turning
 * always does; see turnsTogether.)
 *
 * Once a main element has been chosen it carries the set and every other
 * member is a moving part, placed on its own — so a speaker can be slid along
 * the unit it stands on without the unit coming with it. Until then the group
 * travels as a unit from any member, which is what grouping alone has always
 * meant. A piece positioned by another never carries anything, and a piece in
 * no group is only ever itself.
 */
export function carriesAssembly(items: Item[], source: Item): boolean {
  if (!source.assemblyId || source.attachment) return false;
  const anchor = anchorOf(items, source.assemblyId);
  return anchor === null || anchor.id === source.id;
}

/** Turns one piece on the spot, leaving everything around it alone. */
function rotateOne(items: Item[], source: Item, deltaDegrees: number): Item[] {
  return items.map((item) =>
    item.id === source.id
      ? {
          ...item,
          placement: {
            ...item.placement,
            rotation: Number(normaliseAngle(item.placement.rotation + deltaDegrees).toFixed(1)),
          },
        }
      : item,
  );
}

/**
 * Turns an assembly, so the pieces keep their arrangement. Each member also
 * spins on the spot by the same angle, which is what makes a grouped
 * TV-and-soundbar read as one object.
 *
 * It turns about the main element where one is known, rather than the
 * average of the members: angling a shelf unit into a corner should pivot
 * the unit, not send it swinging around a point between it and its speakers.
 */
function rotateAssembly(items: Item[], source: Item, deltaDegrees: number): Item[] {
  const members = assemblyOf(items, source);
  const ids = new Set(members.map((item) => item.id));

  const anchor = anchorOf(items, source.assemblyId);
  const cx = anchor
    ? anchor.placement.x
    : members.reduce((sum, item) => sum + item.placement.x, 0) / members.length;
  const cy = anchor
    ? anchor.placement.y
    : members.reduce((sum, item) => sum + item.placement.y, 0) / members.length;
  const radians = (deltaDegrees * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);

  return items.map((item) => {
    if (!ids.has(item.id)) return item;
    const dx = item.placement.x - cx;
    const dy = item.placement.y - cy;
    // To a tenth of a millimetre: a drag turns the group a degree at a time,
    // and rounding each step to the millimetre would let it creep.
    return {
      ...item,
      placement: {
        x: Number((cx + dx * cos - dy * sin).toFixed(4)),
        y: Number((cy + dx * sin + dy * cos).toFixed(4)),
        rotation: Number(normaliseAngle(item.placement.rotation + deltaDegrees).toFixed(1)),
      },
    };
  });
}

function normaliseAngle(degrees: number): number {
  return ((degrees % 360) + 360) % 360;
}

/**
 * A new item read off a product page, its type recognised against the
 * project's list first and its size the page's or its type's, staged in the
 * row beside `current`. Shared with the MCP server (src/mcp/core.ts).
 */
export function itemFromCollected(collected: CollectedProduct, mode: ItemMode, current: Item[]): Item {
  const name = collected.name?.trim() || 'Untitled item';
  const category = classifyItem(name, mode, collected.dimensions);
  const {dimensions, estimated} = resolveDimensions(category, collected.dimensions);
  const id = newId();
  // What the page says about its light is kept for a lamp only; a bookcase has no use for it.
  const lighting = isLight(category) ? lightingFromCollected(collected.lighting, collected.collectedAt) : undefined;
  return {
    id,
    groupId: id,
    url: collected.finalUrl || collected.url,
    name,
    category,
    dimensions,
    dimensionsEstimated: estimated,
    dimensionConfidence: collected.dimensionConfidence,
    dimensionEvidence: collected.dimensionEvidence,
    price: collected.price,
    priceSource: collected.sources?.price ?? null,
    imageUrl: collected.imageUrl,
    imageFile: collected.imageFile,
    placement: nextPlacement(current, dimensions),
    ...(lighting ? {lighting} : {}),
    collectedAt: collected.collectedAt,
  };
}

/** A new item entered by hand, as itemFromCollected makes one off a page. */
export function itemFromManual(input: {name: string; dimensions: ItemDimensions; category?: ItemCategory; url?: string}, mode: ItemMode, current: Item[]): Item {
  const category = input.category ?? classifyItem(input.name, mode, input.dimensions);
  const {dimensions, estimated} = resolveDimensions(category, input.dimensions);
  const id = newId();
  return {
    id,
    groupId: id,
    url: input.url ?? '',
    name: input.name.trim() || getCategory(category).label,
    category,
    dimensions,
    dimensionsEstimated: estimated,
    dimensionConfidence: estimated ? 'none' : 'high',
    price: null,
    priceSource: null,
    imageUrl: null,
    imageFile: null,
    placement: nextPlacement(current, dimensions),
    collectedAt: new Date().toISOString(),
  };
}

/** Every write's last step, out of the hook: see commit. */
export function settleItems(items: Item[]): Item[] {
  return commit(dissolveSingletons(items));
}

/**
 * What every write passes through: stale constraints are dropped, then the
 * attached pieces are re-derived from their hosts.
 *
 * Doing it once at the boundary rather than in each operation is what makes a
 * constraint hold: however the layout was changed — dragged, turned, resized,
 * ungrouped — the doors are still on the front of the cabinet afterwards.
 */
function commit(items: Item[]): Item[] {
  return settleAttachments(pruneAttachments(items));
}

/** An assembly needs at least two members; a lone survivor is released. */
function dissolveSingletons(items: Item[]): Item[] {
  const counts = new Map<string, number>();
  for (const item of items) {
    if (item.assemblyId) counts.set(item.assemblyId, (counts.get(item.assemblyId) ?? 0) + 1);
  }
  if (![...counts.values()].some((count) => count < 2)) return items;

  return items.map((item) =>
    item.assemblyId && (counts.get(item.assemblyId) ?? 0) < 2 ? {...item, assemblyId: null} : item,
  );
}

/**
 * `initial` is the open project's items, already revived; `mode` is the list
 * of types a new item is recognised against first.
 */
export function useItems(initial: Item[], mode: ItemMode = 'domestic'): UseItemsResult {
  const [items, setRawItems] = useState<Item[]>(() => commit(initial));
  // The list as last drawn, for what is made outside an update.
  const latest = useRef(items);
  latest.current = items;
  const setItems = useCallback(
    (updater: Item[] | ((current: Item[]) => Item[])) =>
      setRawItems((current) => commit(typeof updater === 'function' ? updater(current) : updater)),
    [],
  );
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const selectedId = selectedIds.length > 0 ? selectedIds[selectedIds.length - 1] : null;

  const addFromCollected = useCallback((collected: CollectedProduct): Item => {
    // Made here rather than in the update, which React may run only later: the caller uses it straight away.
    const created = itemFromCollected(collected, mode, latest.current);
    setItems((current) => {
      // Placed beside what is there when it lands.
      created.placement = nextPlacement(current, created.dimensions);
      return [...current, created];
    });
    return created;
  }, [mode]);

  const addManual = useCallback<UseItemsResult['addManual']>((input) => {
    const created = itemFromManual(input, mode, latest.current);
    setItems((current) => {
      created.placement = nextPlacement(current, created.dimensions);
      return [...current, created];
    });
    return created;
  }, [mode]);

  const plantIn = useCallback<UseItemsResult['plantIn']>((potId, input) => {
    let created: Item | null = null;
    setItems((current) => {
      const pot = current.find((item) => item.id === potId);
      if (!pot) return current;
      const kept = current.filter((item) => !isPlantIn(item, potId));
      const assemblyId = pot.assemblyId ?? newId();
      // A pot on its own leads the pair; one already in a set leaves the set as it is.
      const anchor = !pot.attachment && !kept.some((item) => item.assemblyId === assemblyId && item.assemblyAnchor);
      const id = newId();
      created = {
        id,
        groupId: id,
        assemblyId,
        attachment: {toId: potId, relation: 'inside', offset: {x: 0, y: 0}},
        assemblyAnchor: false,
        url: input.url ?? '',
        name: input.name,
        category: 'plant',
        dimensions: input.dimensions,
        dimensionsEstimated: false,
        dimensionConfidence: 'medium',
        price: null,
        priceSource: null,
        imageUrl: null,
        imageFile: input.imageFile ?? null,
        placement: {...pot.placement},
        description: input.description,
        plant: input.plant,
        collectedAt: new Date().toISOString(),
        notes: input.notes,
      };
      return [
        ...kept.map((item) => (item.id === potId ? {...item, assemblyId, assemblyAnchor: anchor || item.assemblyAnchor} : item)),
        created,
      ];
    });
    return created;
  }, []);

  const swapPots = useCallback<UseItemsResult['swapPots']>((request) => {
    let created: Item | null = null;
    setItems((current) => {
      const old = current.filter((item) => request.pots.includes(item.id));
      if (old.length === 0) return current;
      const fromPage = (collected: CollectedProduct, placement: ItemPlacement, assemblyId: string, judged?: ItemDimensions): Item => {
        const name = collected.name?.trim() || 'Untitled item';
        const category = classifyItem(name, mode, judged ?? collected.dimensions);
        const {dimensions, estimated} = judged ? {dimensions: judged, estimated: false} : resolveDimensions(category, collected.dimensions);
        // A planter is laid along its length, as the layout's rotation assumes.
        const long = dimensions.width >= dimensions.depth ? dimensions : {...dimensions, width: dimensions.depth, depth: dimensions.width};
        const id = newId();
        return {
          id,
          groupId: id,
          assemblyId,
          attachment: null,
          assemblyAnchor: false,
          url: collected.finalUrl || collected.url,
          name,
          category,
          dimensions: long,
          dimensionsEstimated: estimated,
          dimensionConfidence: collected.dimensionConfidence,
          dimensionEvidence: collected.dimensionEvidence,
          price: collected.price,
          priceSource: collected.sources?.price ?? null,
          imageUrl: collected.imageUrl,
          imageFile: collected.imageFile,
          placement,
          // A pot on the terrace edge stays there; two that stood apart do not climb onto it.
          parapetPlacement: old.every((pot) => pot.parapetPlacement === old[0].parapetPlacement) ? old[0].parapetPlacement ?? null : null,
          collectedAt: collected.collectedAt,
        };
      };
      // The new pot joins the first old pot's group; the others' groups join it.
      const assemblyId = old[0].assemblyId ?? newId();
      const groups = new Set(old.map((pot) => pot.assemblyId).filter(Boolean) as string[]);
      const pot = {...fromPage(request.pot, request.placement, assemblyId, request.potDimensions), assemblyAnchor: old.some((entry) => entry.assemblyAnchor)};
      const saucer = request.saucer ? fromPage(request.saucer, request.placement, assemblyId, request.saucerDimensions) : null;
      const gone = new Set([...request.pots, ...request.remove]);
      const plants = new Map(request.plants.map((entry) => [entry.id, entry.offset]));
      const kept = current
        .filter((item) => !gone.has(item.id))
        .map((item) => {
          const offset = plants.get(item.id);
          if (offset) return {...item, assemblyId, attachment: {toId: pot.id, relation: 'inside' as const, offset}};
          // Whatever else stood with the old pots now stands with the new one.
          if (item.assemblyId && groups.has(item.assemblyId)) return {...item, assemblyId};
          // A piece attached to an old pot keeps its place, loose.
          if (item.attachment && request.pots.includes(item.attachment.toId)) return {...item, attachment: null};
          return item;
        });
      created = pot;
      return dissolveSingletons([...kept, ...(saucer ? [saucer] : []), pot]);
    });
    return created;
  }, [mode]);

  const select = useCallback((id: string | null, additive = false) => {
    if (id === null) {
      setSelectedIds([]);
      return;
    }
    setSelectedIds((current) => {
      if (!additive) return current.length === 1 && current[0] === id ? [] : [id];
      return current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id];
    });
  }, []);

  const groupSelected = useCallback(() => {
    setItems((current) => {
      const chosen = current.filter((item) => selectedIds.includes(item.id));
      if (chosen.length < 2) return current;

      // Absorb any assemblies the selection already touches, so linking a new
      // piece to a group extends it rather than splitting it.
      const absorbed = new Set(chosen.map((item) => item.assemblyId).filter(Boolean) as string[]);
      const assemblyId = [...absorbed][0] ?? newId();
      const ids = new Set(chosen.map((item) => item.id));

      return current.map((item) =>
        ids.has(item.id) || (item.assemblyId && absorbed.has(item.assemblyId))
          ? {...item, assemblyId}
          : item,
      );
    });
  }, [selectedIds]);

  const ungroup = useCallback((id: string) => {
    setItems((current) => {
      const source = current.find((item) => item.id === id);
      if (!source?.assemblyId) return current;
      return current.map((item) =>
        item.assemblyId === source.assemblyId ? {...item, assemblyId: null} : item,
      );
    });
  }, []);

  const attach = useCallback((id: string, toId: string, relation: AttachmentRelation) => {
    setItems((current) => {
      const item = current.find((entry) => entry.id === id);
      const host = current.find((entry) => entry.id === toId);
      if (!item || !host) return current;

      // A constraint only means anything between pieces that already travel
      // together, and a loop would have no fixed point to resolve from.
      if (!item.assemblyId || item.assemblyId !== host.assemblyId) return current;
      if (wouldCycle(id, toId, current)) return current;

      // Take the piece from where it already stands rather than dropping it
      // on the host's centre: two speakers on the ends of a shelf unit are
      // both on top of it, and they should stay at the ends.
      const offset = clampOffset(relation, host, offsetInHostFrame(item, host));

      // Positioned by its host from now on, not by the terrace wall.
      return current.map((entry) =>
        entry.id === id
          ? {...entry, assemblyAnchor: false, parapetPlacement: null, attachment: {toId, relation, offset}}
          : entry,
      );
    });
  }, []);

  const detach = useCallback((id: string) => {
    setItems((current) =>
      current.map((item) => (item.id === id && item.attachment ? {...item, attachment: null} : item)),
    );
  }, []);

  const setAnchor = useCallback((id: string) => {
    setItems((current) => {
      const source = current.find((item) => item.id === id);
      if (!source?.assemblyId) return current;

      return current.map((item) => {
        if (item.assemblyId !== source.assemblyId) return item;
        // The main element is positioned by nothing, so taking the role drops
        // whatever was positioning it.
        if (item.id === id) return {...item, assemblyAnchor: true, attachment: null};
        return item.assemblyAnchor ? {...item, assemblyAnchor: false} : item;
      });
    });
  }, []);

  const clearAnchor = useCallback((id: string) => {
    setItems((current) => {
      const source = current.find((item) => item.id === id);
      if (!source?.assemblyId) return current;
      return current.map((item) =>
        item.assemblyId === source.assemblyId && item.assemblyAnchor
          ? {...item, assemblyAnchor: false}
          : item,
      );
    });
  }, []);

  const remove = useCallback((id: string) => {
    setItems((current) => dissolveSingletons(current.filter((item) => item.id !== id)));
    setSelectedIds((current) => current.filter((entry) => entry !== id));
  }, []);

  const duplicate = useCallback((id: string): Item | null => {
    let created: Item | null = null;

    setItems((current) => {
      const source = current.find((item) => item.id === id);
      if (!source) return current;

      // A new copy stands on its own; it does not inherit the original's
      // assembly, which would silently make it move with things it was never
      // linked to.
      created = {...source, id: newId(), assemblyId: null, placement: placeCopy(source)};
      if (source.parapetPlacement) {
        // A copy of a planter on the wall goes beside it along the wall, not
        // off it: the next spot along the width it was turned to lie along.
        const radians = (source.placement.rotation * Math.PI) / 180;
        const step = source.dimensions.width + 0.12;
        const beside = {
          x: source.placement.x + Math.cos(radians) * step,
          y: source.placement.y + Math.sin(radians) * step,
        };
        created.placement =
          snapToParapet(beside, source.parapetPlacement, source.dimensions) ?? created.placement;
      }
      // Keep copies adjacent in the list so the registry reads in order.
      const at = current.indexOf(source);
      return [...current.slice(0, at + 1), created, ...current.slice(at + 1)];
    });

    return created;
  }, []);

  const removeCopy = useCallback((id: string) => {
    setItems((current) => {
      const source = current.find((item) => item.id === id);
      if (!source) return current;

      // Drop the last copy of this product standing in the same room, so the
      // count shown on that room's card is what actually changes.
      const room = findRoomAt(source.placement)?.id ?? null;
      const siblings = current.filter(
        (item) => item.groupId === source.groupId && (findRoomAt(item.placement)?.id ?? null) === room,
      );
      if (siblings.length <= 1) return current;

      const doomed = siblings[siblings.length - 1];
      setSelectedIds((selected) => selected.map((entry) => (entry === doomed.id ? source.id : entry)));
      return dissolveSingletons(current.filter((item) => item.id !== doomed.id));
    });
  }, []);

  const recordPriceCheck = useCallback(
    (url: string, price: ItemPrice | null, priceSource: string | null): boolean => {
      let moved = false;
      const checkedAt = new Date().toISOString();

      setItems((current) =>
        current.map((item) => {
          // A price typed in by hand is the user's word on it, and the page
          // does not get to overrule it.
          if (item.url !== url || item.priceSource === 'manual') return item;

          const before = item.price ?? null;
          const changed =
            (before?.amount ?? null) !== (price?.amount ?? null) ||
            (before?.currency ?? null) !== (price?.currency ?? null);
          if (changed) moved = true;

          return {
            ...item,
            // A page that stops publishing a price should not wipe the one we
            // already have; only a real reading replaces it.
            price: price ?? item.price ?? null,
            priceSource: price ? priceSource : item.priceSource ?? null,
            priceCheckedAt: checkedAt,
            previousPrice: changed && price ? before : item.previousPrice ?? null,
          };
        }),
      );

      return moved;
    },
    [],
  );

  const recordLighting = useCallback((url: string, collected: CollectedLighting | undefined | null) => {
    const readAt = new Date().toISOString();
    // Only the lighting data: the size, the price, the place and the model are as they were.
    setItems((current) => withLighting(current, url, collected, readAt));
  }, []);

  const setPrice = useCallback((id: string, price: ItemPrice | null) => {
    setItems((current) => {
      const source = current.find((item) => item.id === id);
      if (!source) return current;
      return current.map((item) =>
        item.groupId === source.groupId
          ? {
              ...item,
              price,
              priceSource: price ? 'manual' : null,
              // A change the user made is not news to them.
              previousPrice: null,
            }
          : item,
      );
    });
  }, []);

  const clear = useCallback(() => {
    setItems([]);
    setSelectedIds([]);
  }, []);

  const update = useCallback((id: string, patch: Partial<Item>) => {
    setItems((current) => current.map((item) => (item.id === id ? {...item, ...patch} : item)));
  }, []);

  const applyChange = useCallback((change: ItemChange): Item | null => {
    // Checked, and answered, against the list as drawn; applied to the list as it is when the update runs.
    const {item} = applyItemChange(latest.current, change);
    setItems((current) => {
      try {
        return applyItemChange(current, change).items;
      } catch {
        return current;
      }
    });
    return item;
  }, []);

  const applyToPhoto = useCallback<UseItemsResult['applyToPhoto']>((imageFile, patch) => {
    setItems((current) => current.map((item) => (item.imageFile === imageFile ? {...item, ...patch} : item)));
  }, []);

  const rename = useCallback((id: string, name: string) => {
    setItems((current) => {
      const source = current.find((item) => item.id === id);
      if (!source) return current;
      return current.map((item) => (item.groupId === source.groupId ? {...item, name} : item));
    });
  }, []);

  const setParapetPlacement = useCallback((id: string, placement: ParapetPlacement | null) => {
    setItems((current) =>
      current.map((item) => {
        if (item.id !== id) return item;
        if (!placement) return {...item, parapetPlacement: null};
        const snapped = snapToParapet(item.placement, placement, item.dimensions);
        if (!snapped) return item;
        // The wall positions it now, so nothing else may: not a host, and not
        // a wall or ceiling it was hung on.
        return {
          ...item,
          parapetPlacement: placement,
          attachment: null,
          wallMounted: false,
          ceilingMounted: false,
          placement: snapped,
        };
      }),
    );
  }, []);

  const move = useCallback((id: string, position: {x: number; y: number}) => {
    setItems((current) => {
      const source = current.find((item) => item.id === id);
      if (!source) return current;

      // A planter on the terrace wall stays on it, sliding along wherever it
      // is dragged, and turns at a corner to lie along the next stretch.
      const onWall = source.parapetPlacement
        ? snapToParapet(position, source.parapetPlacement, source.dimensions)
        : null;
      if (onWall) {
        const dx = onWall.x - source.placement.x;
        const dy = onWall.y - source.placement.y;
        if (dx === 0 && dy === 0 && onWall.rotation === source.placement.rotation) return current;
        const ids = carriesAssembly(current, source)
          ? new Set(assemblyOf(current, source).map((item) => item.id))
          : new Set([id]);
        return current.map((item) =>
          item.id === id
            ? {...item, placement: onWall}
            : ids.has(item.id)
              ? {
                  ...item,
                  placement: {
                    ...item.placement,
                    x: Number((item.placement.x + dx).toFixed(3)),
                    y: Number((item.placement.y + dy).toFixed(3)),
                  },
                }
              : item,
        );
      }

      // Both ends are quantised to the millimetre, so repeated drag events
      // cannot accumulate drift.
      const targetX = Number(position.x.toFixed(3));
      const targetY = Number(position.y.toFixed(3));

      // An attached piece is positioned relative to its host, so dragging it
      // moves it along the host rather than dragging the whole set: this is
      // how a speaker is slid from the middle of a shelf unit to its end.
      // The relation still holds the axis it is about.
      const host = source.attachment
        ? current.find((item) => item.id === source.attachment!.toId)
        : undefined;
      if (source.attachment && host) {
        const offset = clampOffset(
          source.attachment.relation,
          host,
          offsetInHostFrame({placement: {x: targetX, y: targetY}}, host),
        );
        return current.map((item) =>
          item.id === id ? {...item, attachment: {...item.attachment!, offset}} : item,
        );
      }

      const dx = targetX - source.placement.x;
      const dy = targetY - source.placement.y;
      if (dx === 0 && dy === 0) return current;

      // A moving part that is merely grouped, rather than attached to
      // anything, still moves by itself. Only the main element carries the
      // set, which is what makes the parts individually placeable.
      if (!carriesAssembly(current, source)) {
        return current.map((item) =>
          item.id === id ? {...item, placement: {...item.placement, x: targetX, y: targetY}} : item,
        );
      }

      // Otherwise shift the whole assembly by the same amount, so the
      // arrangement is preserved.
      const ids = new Set(assemblyOf(current, source).map((item) => item.id));
      return current.map((item) =>
        ids.has(item.id)
          ? {
              ...item,
              placement: {
                ...item.placement,
                x: Number((item.placement.x + dx).toFixed(3)),
                y: Number((item.placement.y + dy).toFixed(3)),
              },
            }
          : item,
      );
    });
  }, []);

  const setRotation = useCallback((id: string, degrees: number, options?: TurnOptions) => {
    setItems((current) => {
      const source = current.find((item) => item.id === id);
      if (!source) return current;
      const delta = normaliseAngle(degrees) - source.placement.rotation;
      if (Math.abs(delta) < 1e-9) return current;
      return turnsTogether(source, options) ? rotateAssembly(current, source, delta) : rotateOne(current, source, delta);
    });
  }, []);

  const rotate = useCallback((id: string, degrees: number, options?: TurnOptions) => {
    setItems((current) => {
      const source = current.find((item) => item.id === id);
      if (!source || degrees === 0) return current;
      return turnsTogether(source, options) ? rotateAssembly(current, source, degrees) : rotateOne(current, source, degrees);
    });
  }, []);

  return {
    items,
    selectedIds,
    selectedId,
    selected: items.find((item) => item.id === selectedId) ?? null,
    select,
    groupSelected,
    ungroup,
    attach,
    detach,
    setAnchor,
    clearAnchor,
    addFromCollected,
    addManual,
    plantIn,
    swapPots,
    remove,
    duplicate,
    removeCopy,
    recordPriceCheck,
    recordLighting,
    setPrice,
    clear,
    update,
    applyChange,
    applyToPhoto,
    rename,
    setParapetPlacement,
    move,
    rotate,
    setRotation,
  };
}
