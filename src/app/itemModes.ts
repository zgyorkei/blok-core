/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Which kinds of project the app offers, from its identity's `itemModes`
 * (blok-core/app/identity): domestic, industrial or both. The views ask here
 * whether to show the Domestic or Industrial switch and which kind a new
 * project starts as. Nothing set, or both, is what the library always did.
 * Plain data, without React or the page.
 */

import type {ItemMode} from '../types/items';
import {appIdentity, hasAppIdentity} from './identity';

/** Both kinds, in the order the switch shows them. */
export const ALL_ITEM_MODES: readonly ItemMode[] = ['domestic', 'industrial'];

/** The kinds the app offers; both when its identity names none, or none is registered. */
export function allowedItemModes(): readonly ItemMode[] {
  const named = hasAppIdentity() ? appIdentity().itemModes : undefined;
  if (!named?.length) return ALL_ITEM_MODES;
  return ALL_ITEM_MODES.filter((mode) => named.includes(mode));
}

/** Whether the app offers this kind. */
export function offersItemMode(mode: ItemMode): boolean {
  return allowedItemModes().includes(mode);
}

/** The one kind the app offers, or null when it offers both (the switch is shown). */
export function fixedItemMode(): ItemMode | null {
  const allowed = allowedItemModes();
  return allowed.length === 1 ? allowed[0] : null;
}

/** Whether there is a kind to choose: the Domestic or Industrial switch is shown only then. */
export function choosesItemMode(): boolean {
  return fixedItemMode() === null;
}

/** What a new project starts as: the one kind the app offers, else domestic. */
export function startingItemMode(): ItemMode {
  return fixedItemMode() ?? 'domestic';
}
