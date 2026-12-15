/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { FloorPlanModel, Point2D, RoomData } from '../types/floorplan';
import { Balustrade } from '../types/terrace';
import { STARTING_PLAN } from './startingPlan';

/**
 * The terrace balustrade as built: glass panels. A project can change it;
 * this is what a project on this plan starts with.
 *
 * The drawings do not give its height, so it is the 1.10 m minimum current
 * regulations require for a fall of this height. The railing height only
 * applies to a solid wall with a railing on top, should one be chosen.
 */
export const DEFAULT_BALUSTRADE: Balustrade = { kind: 'glass', height: 1.1, railingHeight: 0.5 };

/**
 * The terrace of the plan open now, which is outdoors and has no ceiling: on
 * the sample flat, the balcony. Follows the active plan; see setActivePlan.
 */
export let BALCONY_ROOM_ID = terraceOf(STARTING_PLAN);

// Polygon area calculation using the Shoelace formula (Surveyor's formula)
export function calculatePolygonArea(polygon: Point2D[]): number {
  let total = 0;
  for (let i = 0; i < polygon.length; i++) {
    const addX = polygon[i].x;
    const addY = polygon[i === polygon.length - 1 ? 0 : i + 1].y;
    const subX = polygon[i === polygon.length - 1 ? 0 : i + 1].x;
    const subY = polygon[i].y;
    total += addX * addY * 0.5;
    total -= subX * subY * 0.5;
  }
  return Math.abs(total);
}

export function calculatePerimeter(polygon: Point2D[]): number {
  let perimeter = 0;
  for (let i = 0; i < polygon.length; i++) {
    const p1 = polygon[i];
    const p2 = polygon[(i + 1) % polygon.length];
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    perimeter += Math.sqrt(dx * dx + dy * dy);
  }
  return perimeter;
}

/**
 * The plan of the project open now, which every view draws and every
 * calculation reads. The app sets it before a project's workspace mounts;
 * the workspace remounts per project, so nothing holds on to the old one.
 *
 * A live binding, so every importer sees the plan as it is set. Anything that
 * caches what it works out from the plan keys the cache on this object. Until
 * a project is open it is the plan the app ships.
 */
export let APARTMENT_DATA: FloorPlanModel = STARTING_PLAN;

/** The outdoor room of a plan: its code is E and a number, as on the drawings. */
export function terraceOf(plan: FloorPlanModel): string {
  return plan.rooms.find((room) => /^E\d+$/i.test(room.code))?.id ?? '';
}

export function setActivePlan(plan: FloorPlanModel): void {
  APARTMENT_DATA = plan;
  BALCONY_ROOM_ID = terraceOf(plan);
}

/**
 * Standard ray-casting test: counts how many polygon edges a ray cast from the
 * point crosses. An odd number means the point is inside.
 */
export function isPointInPolygon(point: Point2D, polygon: Point2D[]): boolean {
  let inside = false;

  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const {x: xi, y: yi} = polygon[i];
    const {x: xj, y: yj} = polygon[j];

    const straddlesRay = yi > point.y !== yj > point.y;
    if (straddlesRay && point.x < ((xj - xi) * (point.y - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }

  return inside;
}

/**
 * The room a plan coordinate falls in, or null when it lands on a wall or
 * outside the flat entirely.
 *
 * Room polygons are the usable floor areas, so they do not tile the plan — the
 * gaps between them are the walls.
 */
export function findRoomAt(point: Point2D): RoomData | null {
  return APARTMENT_DATA.rooms.find((room) => isPointInPolygon(point, room.polygon)) ?? null;
}
