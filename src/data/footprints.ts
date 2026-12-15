/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {Point2D} from '../types/floorplan';

/** Rectangle footprint for a wall segment given its centreline and thickness. */
export function wallFootprint(start: Point2D, end: Point2D, thickness: number): Point2D[] {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy) || 1;
  const nx = (-dy / length) * (thickness / 2);
  const ny = (dx / length) * (thickness / 2);

  return [
    {x: start.x + nx, y: start.y + ny},
    {x: end.x + nx, y: end.y + ny},
    {x: end.x - nx, y: end.y - ny},
    {x: start.x - nx, y: start.y - ny},
  ];
}
