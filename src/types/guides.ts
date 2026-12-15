/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * A guide: a straight stretch of line over the plan to place items by.
 * Positions are in metres, in the plan's own frame.
 */
export interface Guide {
  id: string;
  /** Its middle, which it turns about. */
  x: number;
  y: number;
  /**
   * Which way it runs from its middle, in degrees within [0, 360): 0 along
   * the plan's x axis, 90 down it. A turn past 180 keeps its sense, so its
   * handle stays on the side it was on.
   */
  angle: number;
  /** End to end, in metres. */
  length: number;
  label?: string;
}
