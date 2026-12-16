/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Per-room flooring choices, keyed by room id and saved in the project
 * alongside the item registry.
 *
 * Kept separate from the item list because a room has at most one floor,
 * and because flooring is an attribute of the room rather than an object
 * standing in it.
 */

import {useCallback, useState} from 'react';
import {CollectedProduct, ItemPrice} from '../../types/items';
import {RoomFlooring} from '../../types/flooring';

function reviveEntry(roomId: string, raw: unknown): RoomFlooring | null {
  if (!raw || typeof raw !== 'object') return null;
  const entry = raw as {[K in keyof RoomFlooring]?: unknown} & {price?: {amount?: unknown; currency?: string | null} | null};
  const name = typeof entry.name === 'string' && entry.name.trim() ? entry.name : null;
  const url = typeof entry.url === 'string' ? entry.url : '';
  const imageUrl = typeof entry.imageUrl === 'string' ? entry.imageUrl : null;

  // An entry with nothing identifying in it is not worth keeping.
  if (!name && !url && !imageUrl) return null;

  return {
    roomId,
    url,
    name: name ?? 'Unnamed flooring',
    imageUrl,
    imageFile: typeof entry.imageFile === 'string' ? entry.imageFile : null,
    price:
      entry.price && typeof entry.price.amount === 'number' && Number.isFinite(entry.price.amount)
        ? {amount: entry.price.amount, currency: entry.price.currency ?? null}
        : null,
    priceSource: typeof entry.priceSource === 'string' ? entry.priceSource : null,
    priceCheckedAt: typeof entry.priceCheckedAt === 'string' ? entry.priceCheckedAt : null,
    collectedAt: typeof entry.collectedAt === 'string' ? entry.collectedAt : new Date().toISOString(),
    notes: typeof entry.notes === 'string' ? entry.notes : undefined,
  };
}

/** A stored room-to-flooring map, keeping every entry worth showing. */
export function reviveFlooring(raw: unknown): Record<string, RoomFlooring> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};

  const out: Record<string, RoomFlooring> = {};
  for (const [roomId, value] of Object.entries(raw)) {
    const entry = reviveEntry(roomId, value);
    if (entry) out[roomId] = entry;
  }
  return out;
}

export interface UseFlooringResult {
  byRoom: Record<string, RoomFlooring>;
  get(roomId: string): RoomFlooring | null;
  /** All rooms that have a flooring product assigned. */
  all(): RoomFlooring[];
  setFromCollected(roomId: string, collected: CollectedProduct): RoomFlooring;
  setManual(roomId: string, input: {name: string; url?: string; imageUrl?: string}): RoomFlooring;
  /** Applies a re-read price without disturbing the rest of the record; skips prices set by hand. */
  recordPriceCheck(url: string, price: ItemPrice | null, priceSource: string | null): boolean;
  /**
   * Sets a room's flooring price by hand, zero included; null clears it. A
   * price set this way outranks the product page on refresh; clearing it
   * hands the price back to the page.
   */
  setPrice(roomId: string, price: ItemPrice | null): void;
  clear(roomId: string): void;
}

/** `initial` is the open project's flooring, already revived. */
export function useFlooring(initial: Record<string, RoomFlooring>): UseFlooringResult {
  const [byRoom, setByRoom] = useState<Record<string, RoomFlooring>>(initial);

  const setFromCollected = useCallback((roomId: string, collected: CollectedProduct): RoomFlooring => {
    const entry: RoomFlooring = {
      roomId,
      url: collected.finalUrl || collected.url,
      name: collected.name?.trim() || 'Unnamed flooring',
      imageUrl: collected.imageUrl,
      imageFile: collected.imageFile,
      price: collected.price,
      priceSource: collected.sources?.price ?? null,
      priceCheckedAt: collected.price ? collected.collectedAt : null,
      collectedAt: collected.collectedAt,
    };
    setByRoom((current) => ({...current, [roomId]: entry}));
    return entry;
  }, []);

  const setManual = useCallback(
    (roomId: string, input: {name: string; url?: string; imageUrl?: string}): RoomFlooring => {
      const entry: RoomFlooring = {
        roomId,
        url: input.url?.trim() ?? '',
        name: input.name.trim() || 'Unnamed flooring',
        imageUrl: input.imageUrl?.trim() || null,
        imageFile: null,
        price: null,
        priceSource: null,
        priceCheckedAt: null,
        collectedAt: new Date().toISOString(),
      };
      setByRoom((current) => ({...current, [roomId]: entry}));
      return entry;
    },
    [],
  );

  const recordPriceCheck = useCallback(
    (url: string, price: ItemPrice | null, priceSource: string | null): boolean => {
      let moved = false;
      const checkedAt = new Date().toISOString();

      setByRoom((current) => {
        const next: Record<string, RoomFlooring> = {};
        for (const [roomId, entry] of Object.entries(current)) {
          // A price typed in by hand is the user's word on it.
          if (entry.url !== url || entry.priceSource === 'manual') {
            next[roomId] = entry;
            continue;
          }
          if ((entry.price?.amount ?? null) !== (price?.amount ?? null)) moved = true;
          next[roomId] = {
            ...entry,
            price: price ?? entry.price,
            priceSource: price ? priceSource : entry.priceSource,
            priceCheckedAt: checkedAt,
          };
        }
        return next;
      });

      return moved;
    },
    [],
  );

  const setPrice = useCallback((roomId: string, price: ItemPrice | null) => {
    setByRoom((current) => {
      const entry = current[roomId];
      if (!entry) return current;
      return {...current, [roomId]: {...entry, price, priceSource: price ? 'manual' : null}};
    });
  }, []);

  const clear = useCallback((roomId: string) => {
    setByRoom((current) => {
      if (!(roomId in current)) return current;
      const next = {...current};
      delete next[roomId];
      return next;
    });
  }, []);

  return {
    byRoom,
    get: (roomId: string) => byRoom[roomId] ?? null,
    all: () => Object.values(byRoom),
    setFromCollected,
    setManual,
    recordPriceCheck,
    setPrice,
    clear,
  };
}
