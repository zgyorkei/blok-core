/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * How high the rooms are: the clear height from the finished floor to the
 * ceiling, in metres.
 */
export interface CeilingHeights {
  /** Every room's, unless it has its own. */
  height: number;
  /**
   * Rooms that differ, by room id: a bathroom or hall with a suspended
   * ceiling, say. A room not listed has `height`.
   */
  byRoom: Record<string, number>;
}
