/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * A change to a project's items asked for from outside the window, by an
 * assistant through the MCP server (electron/mcp/): one item added, changed or
 * removed. The same function applies it to the list the open workspace holds
 * (so the window shows it, and its autosave keeps it) and, when the project is
 * not open, to the list in its file, so either way it comes out the same.
 */

import {Item, ItemPlacement, ItemPrice} from '../types/items';
import {nextPlacement, settleItems} from '../ui/hooks/useItems';

/** What may be changed of an item: its name and price for every copy of it, as the panel does; the rest for this piece. */
export interface ItemPatch {
  name?: string;
  /** Set by hand, as typed in the panel: kept over a refresh. Null leaves it unpriced; 0 is "already have it". */
  price?: ItemPrice | null;
  placement?: Partial<ItemPlacement>;
  hidden?: boolean;
  notes?: string;
}

export type ItemChange =
  /** Made whole by whoever asks (its id among it); without a placement it is staged beside the others. */
  | {kind: 'add'; item: Omit<Item, 'placement'> & {placement?: ItemPlacement | null}}
  | {kind: 'update'; itemId: string; patch: ItemPatch}
  | {kind: 'remove'; itemId: string};

export interface ChangeResult {
  items: Item[];
  /** The item as it now is; null once removed. */
  item: Item | null;
}

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

export function applyItemChange(items: Item[], change: ItemChange): ChangeResult {
  if (change.kind === 'add') {
    if (items.some((entry) => entry.id === change.item.id)) {
      // Asked twice, the same item: the list already has it.
      return {items, item: items.find((entry) => entry.id === change.item.id) ?? null};
    }
    const item: Item = {...change.item, placement: change.item.placement ?? nextPlacement(items, change.item.dimensions)};
    const next = settleItems([...items, item]);
    return {items: next, item: next.find((entry) => entry.id === item.id) ?? item};
  }
  const source = items.find((entry) => entry.id === change.itemId);
  if (!source) throw new Error(`The project has no item ${change.itemId}.`);
  if (change.kind === 'remove') return {items: settleItems(items.filter((entry) => entry.id !== source.id)), item: null};

  const {patch} = change;
  const next = items.map((entry) => {
    let changed = entry;
    if (entry.groupId === source.groupId) {
      if (typeof patch.name === 'string' && patch.name.trim()) changed = {...changed, name: patch.name.trim().slice(0, 200)};
      if (patch.price !== undefined) {
        const price = patch.price && finite(patch.price.amount) && patch.price.amount >= 0 ? {amount: patch.price.amount, currency: patch.price.currency ?? entry.price?.currency ?? null} : null;
        changed = {...changed, price, priceSource: price ? 'manual' : null, previousPrice: null};
      }
    }
    if (entry.id === source.id) {
      if (patch.placement) {
        const {x, y, rotation} = patch.placement;
        changed = {
          ...changed,
          placement: {
            x: finite(x) ? x : changed.placement.x,
            y: finite(y) ? y : changed.placement.y,
            rotation: finite(rotation) ? ((rotation % 360) + 360) % 360 : changed.placement.rotation,
          },
        };
      }
      if (typeof patch.hidden === 'boolean') changed = {...changed, hidden: patch.hidden};
      if (typeof patch.notes === 'string') changed = {...changed, notes: patch.notes.slice(0, 2000) || undefined};
    }
    return changed;
  });
  const settled = settleItems(next);
  return {items: settled, item: settled.find((entry) => entry.id === source.id) ?? null};
}
