/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {attachmentBase} from '../data/attachments';
import {ceilingMountHeight, ceilingOver} from '../data/ceilings';
import {insideFootprint} from '../data/renderPrompt';
import {parapetBase} from '../data/terrace';
import {CeilingHeights} from '../types/ceilings';
import {Item} from '../types/items';
import {Balustrade} from '../types/terrace';

/** Clearance left between a wall-mounted piece and whatever is below it. */
const CLEARANCE = 0.12;
/** Where a wall-mounted piece sits when there is nothing beneath it. */
const DEFAULT_MOUNT_HEIGHT = 1.0;
/** How tall a piece is taken to be when its height is not known, as the scenes draw it. */
const UNKNOWN_HEIGHT = 0.5;
/** A cord shorter than this is a fitting's own canopy, not worth drawing. */
const MIN_CORD = 0.02;

/**
 * Height of the underside of a piece.
 *
 * A stated attachment wins: if you have said the soundbar is on top of the
 * cabinet, that is where it goes, whatever the footprints happen to overlap.
 * A planter put on the terrace wall sits on it, at whatever height the wall
 * is. Otherwise normally zero — things stand on the floor — except that a
 * ceiling light hangs from its room's ceiling, and a wall-mounted piece hangs
 * where its height is set, or, when it is not set, floats just above whatever
 * stands under it, so a TV clears its cabinet, or at a sensible default when
 * the wall below is empty.
 */
export function mountingHeight(
  item: Item,
  all: Item[],
  balustrade: Balustrade,
  ceilings: CeilingHeights,
): number {
  const attached = attachmentBase(item, all, (root) => parapetBase(root, balustrade));
  if (attached !== null) return attached;

  if (item.parapetPlacement) return parapetBase(item, balustrade);

  if (item.ceilingMounted) return ceilingMountHeight(item, ceilings);

  if (!item.wallMounted) return 0;

  if (typeof item.mountHeight === 'number') return item.mountHeight;
  return automaticMountHeight(item, all);
}

/** Where a wall-mounted piece hangs when its height is left to the default. */
export function automaticMountHeight(item: Item, all: Item[]): number {
  let below = 0;
  for (const other of all) {
    // Nothing hung up stands under anything.
    if (other.id === item.id || other.wallMounted || other.ceilingMounted || other.hidden) continue;
    if (!insideFootprint(item.placement, other)) continue;
    below = Math.max(below, other.dimensions.height ?? 0);
  }

  return below > 0 ? below + CLEARANCE : DEFAULT_MOUNT_HEIGHT;
}

/**
 * The cord a ceiling light hangs on, from its top up to the ceiling, or null
 * when it sits flush, or is not on the ceiling at all.
 */
export function hangingCord(
  item: Item,
  bottom: number,
  ceilings: CeilingHeights,
): {from: number; to: number} | null {
  if (!item.ceilingMounted) return null;
  const top = bottom + (item.dimensions.height ?? UNKNOWN_HEIGHT);
  const ceiling = ceilingOver(item.placement, ceilings);
  return ceiling - top >= MIN_CORD ? {from: top, to: ceiling} : null;
}
