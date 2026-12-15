/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {ItemPrice} from './items';

/**
 * The flooring product chosen for a room.
 *
 * Distinct from `RoomData.floorFinish`, which is the material class read off
 * the original blueprint ("SPC", "kerámia"). This is the specific product a
 * person picked, with the page it came from and — the point of the exercise —
 * a durable link to its tile image.
 */
export interface RoomFlooring {
  roomId: string;
  /** Product page; empty when entered by hand. */
  url: string;
  name: string;

  /**
   * Link to the tile image. Always retained: it is the record of what the
   * floor actually looks like, and the input to the planned room render.
   */
  imageUrl: string | null;
  /** Locally cached copy, served from app://local/media/ in the desktop app. */
  imageFile: string | null;

  price: ItemPrice | null;
  /** As on an item; 'manual' is typed in and survives a price refresh. */
  priceSource: string | null;
  priceCheckedAt: string | null;

  collectedAt: string;
  notes?: string;
}
