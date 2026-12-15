/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * How much of one view another shows, 0 to 1: so a Blender still rendered from
 * near where you stand, turned a little, stands for your view until you render
 * one from exactly there. Seen from the still's camera: how far the heading has
 * turned against the picture's width, and how far the camera has moved across
 * its line of sight and along it, against a room's depth; in another room,
 * nothing. A dollhouse view by its turn and tilt.
 */

import {BlenderSceneCamera} from '../../types/items';

/** A kept still stands for a view it overlaps by this much: about three quarters of it. */
export const NEAR_ENOUGH = 0.75;

/** The depth a room's view reaches, in metres, that a step is weighed against. */
const DEPTH = 3;

const share = (value: number) => Math.max(0, Math.min(1, value));
const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** The turn from one heading to another, 0 to 180 degrees. */
export function turnBetween(a: number, b: number): number {
  return Math.abs(((((a - b) % 360) + 540) % 360) - 180);
}

export function viewOverlap(kept: BlenderSceneCamera, wanted: BlenderSceneCamera, horizontalFov = 84): number {
  if (Boolean(kept.ortho) !== Boolean(wanted.ortho)) return 0;
  const turn = turnBetween(kept.heading, wanted.heading);
  const tilt = Math.abs((kept.pitch ?? 0) - (wanted.pitch ?? 0));
  if (kept.ortho && wanted.ortho) {
    return share(1 - turn / 60) * share(1 - tilt / 40) * share(1 - Math.abs(kept.ortho - wanted.ortho) / kept.ortho);
  }
  if ((kept.room ?? null) !== (wanted.room ?? null)) return 0;
  const verticalFov = horizontalFov * (9 / 16);
  const angular = share(1 - turn / horizontalFov) * share(1 - tilt / verticalFov);
  // The step, in the kept camera's frame: heading 0 looks north, plan -y; its right is plan +x.
  const h = radians(kept.heading);
  const dx = wanted.x - kept.x;
  const dy = wanted.y - kept.y;
  const along = dx * Math.sin(h) - dy * Math.cos(h);
  const across = dx * Math.cos(h) + dy * Math.sin(h);
  const width = 2 * DEPTH * Math.tan(radians(horizontalFov / 2));
  const lateral = share(1 - Math.abs(across) / width);
  const forward = share(1 - Math.abs(along) / (DEPTH * 1.5));
  const eye = share(1 - Math.abs((kept.eye ?? 1.6) - (wanted.eye ?? 1.6)));
  return angular * lateral * forward * eye;
}

/** How a near still's camera stands to yours, in words: "40 cm away, turned 8° to the left". */
export function describeOffset(kept: BlenderSceneCamera, wanted: BlenderSceneCamera): string {
  const distance = Math.hypot(wanted.x - kept.x, wanted.y - kept.y);
  const turn = turnBetween(kept.heading, wanted.heading);
  const parts: string[] = [];
  if (distance >= 0.05) parts.push(`${Math.round(distance * 100)} cm away`);
  if (turn >= 1) {
    // Turned which way, from you to it: a positive turn of the compass is to the right.
    const signed = ((((kept.heading - wanted.heading) % 360) + 540) % 360) - 180;
    parts.push(`turned ${Math.round(turn)}° to the ${signed > 0 ? 'right' : 'left'}`);
  }
  return parts.length ? parts.join(', ') : 'from here';
}
