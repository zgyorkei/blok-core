/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Assigns placed items to rooms and totals what each room costs.
 *
 * An item belongs to whichever room contains the centre of its footprint.
 * That is the rule a person applies by eye, and unlike measuring polygon
 * overlap it stays stable while a piece is being dragged against a wall.
 *
 * Totals are kept per currency rather than summed blindly: adding a price in
 * HUF to one in EUR would produce a confident, wrong number. Items with no
 * price are counted separately so a total is never quietly understated.
 */

import {APARTMENT_DATA, findRoomAt} from './floorplanData';
import {RoomData} from '../types/floorplan';
import {Item, ItemPrice} from '../types/items';

export interface PriceTotal {
  currency: string | null;
  amount: number;
}

/**
 * Copies of one product standing in one room. The registry shows a stack as a
 * single card with a quantity, while each copy keeps its own placement.
 */
export interface ItemStack {
  groupId: string;
  /** The copy the card acts on — the first one added. */
  lead: Item;
  items: Item[];
}

export interface RoomItemGroup {
  /** null for items sitting on a wall or outside the flat. */
  room: RoomData | null;
  items: Item[];
  /** The same items, collapsed by product. */
  stacks: ItemStack[];
  totals: PriceTotal[];
  /** Items in this group that carry no price, and so are missing from totals. */
  unpricedCount: number;
}

/** Collapses copies of the same product, preserving first-added order. */
export function stackByProduct(items: Item[]): ItemStack[] {
  const byGroup = new Map<string, Item[]>();

  for (const item of items) {
    const bucket = byGroup.get(item.groupId);
    if (bucket) bucket.push(item);
    else byGroup.set(item.groupId, [item]);
  }

  return [...byGroup.entries()].map(([groupId, copies]) => ({
    groupId,
    lead: copies[0],
    items: copies,
  }));
}

/**
 * The pieces that get drawn.
 *
 * Hiding affects appearance only: a hidden item stays in the registry and
 * still counts towards the room's cost, it simply is not drawn on the plan,
 * in 3D, or in a render prompt.
 */
export function visibleOnly(items: Item[]): Item[] {
  return items.filter((item) => !item.hidden);
}

export function sumPrices(items: Item[]): {totals: PriceTotal[]; unpricedCount: number} {
  const byCurrency = new Map<string, number>();
  let unpricedCount = 0;

  for (const item of items) {
    if (!item.price || !Number.isFinite(item.price.amount)) {
      unpricedCount++;
      continue;
    }
    const key = item.price.currency ?? '';
    byCurrency.set(key, (byCurrency.get(key) ?? 0) + item.price.amount);
  }

  const totals = [...byCurrency.entries()]
    .map(([currency, amount]) => ({currency: currency || null, amount}))
    .sort((a, b) => b.amount - a.amount);

  return {totals, unpricedCount};
}

export function itemsInRoom(items: Item[], roomId: string): Item[] {
  return items.filter((item) => findRoomAt(item.placement)?.id === roomId);
}

/**
 * Groups every item by room, in the plan's room order, with anything outside a
 * room last. Rooms holding nothing are omitted.
 */
export function groupItemsByRoom(items: Item[]): RoomItemGroup[] {
  const buckets = new Map<string, Item[]>();
  const OUTSIDE = '__outside__';

  for (const item of items) {
    const room = findRoomAt(item.placement);
    const key = room?.id ?? OUTSIDE;
    const bucket = buckets.get(key);
    if (bucket) bucket.push(item);
    else buckets.set(key, [item]);
  }

  const groups: RoomItemGroup[] = [];

  for (const room of APARTMENT_DATA.rooms) {
    const bucket = buckets.get(room.id);
    if (!bucket || bucket.length === 0) continue;
    groups.push({room, ...sumPrices(bucket), items: bucket, stacks: stackByProduct(bucket)});
  }

  const outside = buckets.get(OUTSIDE);
  if (outside && outside.length > 0) {
    groups.push({room: null, ...sumPrices(outside), items: outside, stacks: stackByProduct(outside)});
  }

  return groups;
}

export function formatPrice(total: PriceTotal): string {
  try {
    if (total.currency) {
      return new Intl.NumberFormat('hu-HU', {
        style: 'currency',
        currency: total.currency,
        maximumFractionDigits: 0,
      }).format(total.amount);
    }
  } catch {
    /* unknown currency code falls through */
  }
  return new Intl.NumberFormat('hu-HU', {maximumFractionDigits: 0}).format(total.amount);
}

export function formatTotals(totals: PriceTotal[]): string | null {
  if (totals.length === 0) return null;
  return totals.map(formatPrice).join(' + ');
}

/**
 * Reads a typed price the way prices are written here, or copied from a shop:
 * "89 990", "89 990 Ft", "89.990", "150 000,-", "12,50", "€12.50", "1.299,50".
 * Spaces and a currency are dropped. A dot or a comma before exactly three
 * digits groups thousands, as Hungarian shops write "149.990"; otherwise it is
 * the decimal point; where both appear, the last one is.
 *
 * @returns the amount, to the cent, null for an empty field (no price), or
 *   undefined when the text is not a price at all
 */
export function parsePrice(text: string): number | null | undefined {
  let clean = text
    .toLowerCase()
    .replace(/huf|forint|ft\.?|eur(o)?|€|usd|\$|gbp|£/g, '')
    .replace(/[,.]-$/, '')
    .replace(/[\s\u00a0\u202f']/g, '');
  // Empty is no price; a currency with no figure is no price at all.
  if (clean === '') return text.trim() === '' ? null : undefined;
  if (!/^\d[\d.,]*$/.test(clean)) return undefined;
  const lastComma = clean.lastIndexOf(',');
  const lastDot = clean.lastIndexOf('.');
  if (lastComma >= 0 && lastDot >= 0) {
    const decimal = lastComma > lastDot ? ',' : '.';
    const thousands = decimal === ',' ? '.' : ',';
    clean = clean.split(thousands).join('').replace(decimal, '.');
  } else {
    const mark = lastComma >= 0 ? ',' : lastDot >= 0 ? '.' : null;
    if (mark) {
      const grouped = new RegExp(`^\\d{1,3}(\\${mark}\\d{3})+$`);
      if (grouped.test(clean)) clean = clean.split(mark).join('');
      else if (clean.split(mark).length > 2) return undefined;
      else clean = clean.replace(mark, '.');
    }
  }
  if (!/^\d+(\.\d+)?$/.test(clean)) return undefined;
  return Math.round(Number(clean) * 100) / 100;
}

/**
 * What a typed price changes a stored one to: the new price, null to clear
 * it, or undefined when it changes nothing. Unreadable text changes nothing,
 * and neither does retyping the same figure, so a click in and out never
 * turns a page price into a manual one.
 */
export function typedPrice(
  stored: ItemPrice | null | undefined,
  text: string,
  fallbackCurrency: string | null,
): ItemPrice | null | undefined {
  const amount = parsePrice(text);
  if (amount === undefined) return undefined;
  if (amount === null) return stored ? null : undefined;
  if (stored?.amount === amount) return undefined;
  return {amount, currency: stored?.currency ?? fallbackCurrency};
}

/**
 * The currency most of these prices are in, for a price typed where there
 * was none: it then joins the same total instead of starting a separate one.
 */
export function usualCurrency(prices: (ItemPrice | null | undefined)[]): string | null {
  const counts = new Map<string, number>();
  for (const price of prices) {
    if (price?.currency) counts.set(price.currency, (counts.get(price.currency) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}
