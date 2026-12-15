/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * SVG units per metre for the 2D plan.
 *
 * Shared so the item symbols stay in the same scale as the architecture;
 * a glyph sized in metres must land on the plan at exactly the wall scale.
 */
export const METERS_TO_SVG = 80;

/** Converts a length in metres to SVG units at plan scale. */
export function metresToUnits(metres: number): number {
  return metres * METERS_TO_SVG;
}
