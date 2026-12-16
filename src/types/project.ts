/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * A project: one floor plan and everything placed on it.
 *
 * Stored as `projects/<id>/project.json` in the desktop app's data folder, and
 * under a per-project key in the browser build. Never inside the repository.
 */

import {PriceTotal} from '../data/itemGrouping';
import {CeilingHeights} from './ceilings';
import {FloorPlanModel, WallSegment} from './floorplan';
import {RoomFlooring} from './flooring';
import {Item, ItemMode} from './items';
import {Guide} from './guides';
import {PlanDocumentRef} from './planDocuments';
import {Surroundings} from './surroundings';
import {Balustrade} from './terrace';
import {VendorChoice} from './vendors';

export const PROJECT_FORMAT = 'blok-ai/project';
export const PROJECT_EXPORT_FORMAT = 'blok-ai/project-export';
/** What the app wrote as BluePrAInt and as Apartment Planner: still read, and upgraded when written. */
export const LEGACY_PROJECT_FORMATS: readonly string[] = ['bluepraint/project', 'apartment-planner/project'];
export const LEGACY_PROJECT_EXPORT_FORMATS: readonly string[] = ['bluepraint/project-export', 'apartment-planner/project-export'];

/**
 * The project format this build reads and writes.
 *
 * Bump it whenever a build starts storing something an older build would
 * drop on save. The installed app and the dev build share one data folder,
 * and the reviving on open keeps only the fields it knows, so an older build
 * opening a newer project would silently lose the new data. Builds refuse to
 * open or update a project whose version is higher than this.
 *
 * 2: planters placed on the terrace wall (an older build would put them back
 * on the floor), and the terrace balustrade chosen per project.
 * 3: the height a wall-mounted piece hangs at (an older build would drop it
 * and hang the piece at the default).
 * 4: lights mounted to the ceiling (an older build would drop the flag and
 * stand them on the floor).
 * 5: guides with a length of their own (an older build would drop it and
 * give every guide the same one).
 * 6: the app renamed BluePrAInt, with its format; the furniture became items,
 * stored as `items` with the project's `itemMode` (an older build would find
 * no furniture and save the project empty of it).
 * 7: what each item's product photo shows, its cut-out and colours, and the
 * 3D model made from it (an older build would drop both, and the models would
 * have to be made again).
 * 8: the app renamed BLOK.AI, with its format; the catalogue plant a piece is
 * (an older build would drop it, and the plant would lose its care check).
 */
export const PROJECT_VERSION = 8;

/**
 * Which floor plan a project is drawn on: one derived from an architect's
 * drawing, which the project document carries as `plan`. Projects of older
 * builds on a hand-drawn built-in plan (`source: 'builtin'`) are listed as on a
 * plan this build does not have.
 */
export type FloorplanRef = {source: 'generated'; id: string; label: string};

/**
 * The parts of a project that one app keeps and another does not (a home's
 * fitted kitchen, its doors and lamps): empty here, filled in by each app with
 * a module augmentation of this module, `interface ProjectParts {...}`.
 */
// An empty interface on purpose: only an interface can be merged into by a module augmentation.
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface ProjectParts {}

/** What the workspace edits and the autosave writes back. */
export interface ProjectContent extends ProjectParts {
  items: Item[];
  /** Which list of item types the project offers. */
  itemMode: ItemMode;
  flooring: Record<string, RoomFlooring>;
  /** What the terrace's outer edge is made of, and how tall it is. */
  balustrade: Balustrade;
  /**
   * The environment outside and the flat's height above the street. A new
   * top-level field that an older build keeps as it is on save, so it needed
   * no version bump.
   */
  surroundings: Surroundings;
  /** How high the rooms are. New top-level field, kept as it is by older builds. */
  ceilings: CeilingHeights;
  /** Lines over the plan to place items by. New top-level field, kept as it is by older builds. */
  guides: Guide[];
  /**
   * The plan's walls as changed in the project (src/data/wallEdits.ts); null
   * keeps those read from the drawing, which stay in `plan` as they were, so
   * the change can be undone whole. New top-level field, kept as it is by
   * older builds, which draw the walls as read.
   */
  editedWalls: WallSegment[] | null;
  /**
   * Which of the preferred vendors (kept app-wide) the project's products are
   * looked for at, and which price it compares by. New top-level field, kept
   * as it is by older builds.
   */
  vendorChoice: VendorChoice;
}

export interface ProjectDocument extends ProjectContent {
  format: typeof PROJECT_FORMAT;
  version: number;
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  floorplan: FloorplanRef;
  /** The plan it is drawn on, which the project carries itself. */
  plan: FloorPlanModel;
  /**
   * The plan documents the plan was derived from, kept in the project's
   * folder by the desktop app. Only ever written there, never by a save.
   */
  documents?: PlanDocumentRef[];
  /** The browser origin whose old storage this project was migrated from. */
  migratedFrom?: string;
}

/** What a project card shows, worked out from the document. */
export interface ProjectSummary {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  migratedFrom?: string;
  floorplan: FloorplanRef;
  planLabel: string;
  netArea: number;
  /** Domestic or industrial: which item lists and functions it has. */
  itemMode: ItemMode;
  pieceCount: number;
  flooredRooms: number;
  totals: PriceTotal[];
  unpricedCount: number;
  /** The plan's rooms and extent, for the thumbnail: a derived plan lives in the document, not the build. */
  outline: {
    boundingBox: {minX: number; minY: number; width: number; height: number};
    rooms: {id: string; color: string; polygon: {x: number; y: number}[]}[];
  } | null;
  /** Visible item footprints in plan metres, for the thumbnail. */
  footprints: {x: number; y: number; width: number; depth: number; rotation: number}[];
}

export type BrokenReason = 'unreadable' | 'newer-version' | 'unknown-floorplan';

export type ProjectListEntry =
  | {ok: true; summary: ProjectSummary}
  | {ok: false; id: string; name: string | null; reason: BrokenReason; message: string};
