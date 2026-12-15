/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Ceiling heights per project. The plan states one for the whole flat; a
 * project can change it and give single rooms their own.
 */

import {CeilingHeights} from '../types/ceilings';
import {FloorPlanModel, Point2D} from '../types/floorplan';
import {Item} from '../types/items';
import {APARTMENT_DATA, findRoomAt, terraceOf} from './floorplanData';

/** Lowest that can be set: a suspended ceiling over a bath or a store. */
export const MIN_CEILING_HEIGHT = 2;
/** Highest: a double-height living room. */
export const MAX_CEILING_HEIGHT = 6;

/** A plan's own: one height everywhere. The open plan's unless another is given. */
export function defaultCeilings(plan: FloorPlanModel = APARTMENT_DATA): CeilingHeights {
  return {height: plan.ceilingHeight, byRoom: {}};
}

const clamp = (value: number) =>
  Number(Math.min(MAX_CEILING_HEIGHT, Math.max(MIN_CEILING_HEIGHT, value)).toFixed(2));
const isNumber = (input: unknown): input is number => typeof input === 'number' && Number.isFinite(input);

/**
 * Stored heights, checked against the project's own plan, which is not the
 * open one while the project list is read. Projects from before heights could
 * be set have the plan's own. Rooms the plan does not have, and its terrace,
 * which has no ceiling, are dropped.
 */
export function reviveCeilings(raw: unknown, plan: FloorPlanModel = APARTMENT_DATA): CeilingHeights {
  if (!raw || typeof raw !== 'object') return defaultCeilings(plan);
  const terrace = terraceOf(plan);
  const covered = new Set(plan.rooms.filter((room) => room.id !== terrace).map((room) => room.id));
  const value = raw as Record<string, unknown>;
  const height = isNumber(value.height) ? clamp(value.height) : plan.ceilingHeight;
  const byRoom: Record<string, number> = {};
  if (value.byRoom && typeof value.byRoom === 'object') {
    for (const [roomId, roomHeight] of Object.entries(value.byRoom as Record<string, unknown>)) {
      if (covered.has(roomId) && isNumber(roomHeight)) byRoom[roomId] = clamp(roomHeight);
    }
  }
  return {height, byRoom};
}

/** A room's ceiling height. The terrace has none; it gets the flat's, for the walls it stands against. */
export function ceilingFor(ceilings: CeilingHeights, roomId: string): number {
  return ceilings.byRoom[roomId] ?? ceilings.height;
}

/** The ceiling over a point: its room's, or the flat's where it is in none. */
export function ceilingOver(point: Point2D, ceilings: CeilingHeights): number {
  const room = findRoomAt(point);
  return room ? ceilingFor(ceilings, room.id) : ceilings.height;
}

/** How tall a piece is taken to be when its height is not known, as the scenes draw it. */
const UNKNOWN_HEIGHT = 0.5;

/**
 * Where a ceiling light's bottom edge is: flush against its room's ceiling,
 * or as set when it hangs lower. Never so high that it would go through the
 * ceiling, nor below the floor.
 */
export function ceilingMountHeight(item: Item, ceilings: CeilingHeights): number {
  const flush = Math.max(0, ceilingOver(item.placement, ceilings) - (item.dimensions.height ?? UNKNOWN_HEIGHT));
  return typeof item.mountHeight === 'number' ? Math.min(Math.max(0, item.mountHeight), flush) : flush;
}

/** How far below the ceiling a ceiling light's top hangs: the length of its cord, 0 when flush. */
export function hangsBelow(item: Item, ceilings: CeilingHeights): number {
  const top = ceilingMountHeight(item, ceilings) + (item.dimensions.height ?? UNKNOWN_HEIGHT);
  return Math.max(0, ceilingOver(item.placement, ceilings) - top);
}

/** The highest ceiling anywhere in the flat, which is how tall its walls are. */
export function tallestCeiling(ceilings: CeilingHeights): number {
  return Math.max(ceilings.height, ...Object.values(ceilings.byRoom));
}

/** Sets the flat's height, keeping the rooms that differ. */
export function withFlatHeight(ceilings: CeilingHeights, height: number): CeilingHeights {
  const next = clamp(height);
  // A room set to what the flat now is no longer differs.
  const byRoom = Object.fromEntries(Object.entries(ceilings.byRoom).filter(([, own]) => own !== next));
  return {height: next, byRoom};
}

/** Gives one room its own height; null, or the flat's height, puts it back. */
export function withRoomHeight(ceilings: CeilingHeights, roomId: string, height: number | null): CeilingHeights {
  const byRoom = {...ceilings.byRoom};
  if (height === null || clamp(height) === ceilings.height) delete byRoom[roomId];
  else byRoom[roomId] = clamp(height);
  return {height: ceilings.height, byRoom};
}

/** "2.65 m", or "2.65 m, 2.40 m in the bathroom" when rooms differ. */
export function describeCeilings(ceilings: CeilingHeights): string {
  const rooms = Object.entries(ceilings.byRoom)
    .map(([roomId, height]) => {
      const room = APARTMENT_DATA.rooms.find((entry) => entry.id === roomId);
      return room ? `${height.toFixed(2)} m in the ${room.englishName.toLowerCase()}` : null;
    })
    .filter(Boolean);
  return `${ceilings.height.toFixed(2)} m${rooms.length ? `, ${rooms.join(', ')}` : ''}`;
}
