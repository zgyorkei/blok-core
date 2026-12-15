/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * What the terrace's outer edge is made of.
 *
 * - `glass`: frameless glass panels with a slim handrail.
 * - `bars`: a metal railing of slim vertical bars under a handrail.
 * - `solid`: a solid parapet wall with a flat top.
 * - `solidRailing`: a low solid wall with a bar railing on top of it.
 */
export type BalustradeKind = 'glass' | 'bars' | 'solid' | 'solidRailing';

export interface Balustrade {
  kind: BalustradeKind;
  /**
   * Metres from the terrace floor: the whole balustrade, or for
   * `solidRailing` just the solid wall.
   */
  height: number;
  /**
   * Metres of railing standing on the solid wall. Only `solidRailing` uses
   * it, but it is kept for every kind so switching back restores it.
   */
  railingHeight: number;
}

/**
 * Where a planter stands relative to the terrace's outer edge.
 *
 * - `top`: on top of it. On a solid wall it stands on the flat top; on glass
 *   or a railing it straddles the handrail, the way a two-way rail planter
 *   does, with soil on both sides.
 * - `foot`: on the terrace floor, against the inner face.
 */
export type ParapetPlacement = 'top' | 'foot';
