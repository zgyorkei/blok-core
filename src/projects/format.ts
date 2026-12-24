/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Reading project documents, whichever store they came from.
 *
 * A stored document is checked rather than trusted: the items and
 * flooring go through the same reviving the workspace has always applied, so
 * a damaged entry costs that entry rather than the project.
 */

import {reviveCeilings} from '../data/ceilings';
import {designBlueprintMedia} from '../data/designModel';
import {reviveGuides} from '../data/guides';
import {partsMedia, reviveParts} from './parts';
import {sumPrices} from '../data/itemGrouping';
import {reviveSurroundings} from '../data/environments';
import {reviveBalustrade} from '../data/terrace';
import {reviveFlooring} from '../ui/hooks/useFlooring';
import {reviveItemMode, reviveItems} from '../ui/hooks/useItems';
import {
  BrokenReason,
  LEGACY_PROJECT_EXPORT_FORMATS,
  LEGACY_PROJECT_FORMATS,
  PROJECT_EXPORT_FORMAT,
  PROJECT_FORMAT,
  PROJECT_VERSION,
  ProjectDocument,
  ProjectListEntry,
  ProjectParts,
  ProjectSummary,
} from '../types/project';
import {resolveFloorplan} from './floorplans';
import {reviveEditedWalls} from './planModel';
import {PageRole, PlanDocumentRef} from '../types/planDocuments';
import {ItemMode} from '../types/items';
import {VendorChoice} from '../types/vendors';

export const NEWER_VERSION_MESSAGE =
  'Saved by a newer version of BLOK.AI. Update the app to open it.';
export const NOT_A_PROJECT_MESSAGE = 'This is not a BLOK.AI project.';

export const isProjectFormat = (format: unknown) => format === PROJECT_FORMAT || LEGACY_PROJECT_FORMATS.includes(format as string);

/** Longest name a project may have, as enforced by the desktop store. */
export const MAX_PROJECT_NAME = 120;

export type ParsedProject =
  | {ok: true; document: ProjectDocument}
  | {ok: false; reason: BrokenReason; message: string; name: string | null};

const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value : null);

/**
 * A stored document, checked and revived. `id` is where the store found it,
 * which wins over whatever the file claims.
 */
export function parseProjectDocument(raw: unknown, id: string): ParsedProject {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {ok: false, reason: 'unreadable', message: NOT_A_PROJECT_MESSAGE, name: null};
  }
  const doc = raw as Record<string, unknown>;
  const name = text(doc.name);

  if (!isProjectFormat(doc.format) || typeof doc.version !== 'number') {
    return {ok: false, reason: 'unreadable', message: NOT_A_PROJECT_MESSAGE, name};
  }
  if (doc.version > PROJECT_VERSION) {
    return {ok: false, reason: 'newer-version', message: NEWER_VERSION_MESSAGE, name};
  }
  const plan = resolveFloorplan(doc.floorplan, doc);
  if (!plan) {
    return {
      ok: false,
      reason: 'unknown-floorplan',
      message: 'Drawn on a floor plan this version of BLOK.AI does not have.',
      name,
    };
  }

  const now = new Date().toISOString();
  const createdAt = text(doc.createdAt) ?? now;
  return {
    ok: true,
    document: {
      format: PROJECT_FORMAT,
      version: doc.version,
      id,
      name: name ?? 'Untitled project',
      createdAt,
      updatedAt: text(doc.updatedAt) ?? createdAt,
      floorplan: plan.ref,
      // An Apartment Planner project called its items furniture, all of them domestic.
      items: reviveItems(doc.items ?? doc.furniture),
      itemMode: reviveItemMode(doc.itemMode),
      flooring: reviveFlooring(doc.flooring),
      // Projects from before the balustrade could be chosen have the plan's own.
      balustrade: reviveBalustrade(doc.balustrade, plan.balustrade),
      surroundings: reviveSurroundings(doc.surroundings),
      // Projects from before heights could be set have the plan's one.
      ceilings: reviveCeilings(doc.ceilings, plan.model),
      // Projects from before guides have none.
      guides: reviveGuides(doc.guides),
      // Projects whose walls were never changed draw them as read from the drawing.
      editedWalls: reviveEditedWalls(doc.editedWalls),
      // Projects from before vendors search every vendor of their kind.
      vendorChoice: reviveVendorChoice(doc.vendorChoice, reviveItemMode(doc.itemMode)),
      // The app's own parts (registerProjectPart), each with its stand-in for projects from before it.
      ...reviveParts(doc),
      plan: plan.model,
      ...(reviveDocuments(doc.documents).length ? {documents: reviveDocuments(doc.documents)} : {}),
      ...(typeof doc.migratedFrom === 'string' ? {migratedFrom: doc.migratedFrom} : {}),
    },
  };
}

/**
 * A project's vendor choice: the ids it ticks, or null for every vendor of its
 * kind; and the price it compares by, net for a workplace, gross for a home
 * unless set.
 */
export function reviveVendorChoice(raw: unknown, mode: ItemMode): VendorChoice {
  const choice = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const ids = Array.isArray(choice.ids) ? choice.ids.filter((id): id is string => typeof id === 'string' && id.length <= 80).slice(0, 100) : null;
  const basis = choice.basis === 'net' || choice.basis === 'gross' ? choice.basis : mode === 'industrial' ? 'net' : 'gross';
  return {ids, basis};
}

const ROLES: ReadonlySet<PageRole> = new Set<PageRole>(['floorPlan', 'revision', 'electrical', 'mechanical', 'unused']);

/** The plan documents a project names, as far as they can be read; the desktop app checks them again before any is opened. */
function reviveDocuments(raw: unknown): PlanDocumentRef[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 20).flatMap((entry): PlanDocumentRef[] => {
    const d = entry as Record<string, unknown> | null;
    if (!d || typeof d.file !== 'string' || typeof d.sha256 !== 'string' || typeof d.bytes !== 'number') return [];
    const pages = (Array.isArray(d.pages) ? d.pages : []).flatMap((p) => {
      const page = p as Record<string, unknown> | null;
      return page && typeof page.page === 'number' && ROLES.has(page.role as PageRole)
        ? [{page: page.page, role: page.role as PageRole, ...(typeof page.title === 'string' ? {title: page.title} : {})}]
        : [];
    });
    return [{file: d.file, name: typeof d.name === 'string' ? d.name : d.file, bytes: d.bytes, sha256: d.sha256, pages}];
  });
}

export function summarizeProject(document: ProjectDocument): ProjectSummary {
  const plan = resolveFloorplan(document.floorplan, document);
  // Hidden pieces still count towards the cost, as they do in the registry.
  const {totals, unpricedCount} = sumPrices(document.items);

  return {
    id: document.id,
    name: document.name,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
    migratedFrom: document.migratedFrom,
    floorplan: document.floorplan,
    planLabel: plan?.label ?? document.floorplan.id,
    netArea: plan?.model.netLivingArea ?? 0,
    itemMode: document.itemMode,
    pieceCount: document.items.length,
    flooredRooms: Object.keys(document.flooring).length,
    totals,
    unpricedCount,
    outline: plan
      ? {
          boundingBox: plan.model.boundingBox,
          rooms: plan.model.rooms.map((room) => ({id: room.id, color: room.color, polygon: room.polygon})),
        }
      : null,
    footprints: document.items
      .filter((item) => !item.hidden)
      .map((item) => ({
        x: item.placement.x,
        y: item.placement.y,
        width: item.dimensions.width,
        depth: item.dimensions.depth,
        rotation: item.placement.rotation,
      })),
  };
}

/** One row of the project list, for a document or for the reason it could not be read. */
export function listEntryFor(id: string, raw: unknown, error?: string): ProjectListEntry {
  if (error) return {ok: false, id, name: null, reason: 'unreadable', message: error};
  const parsed = parseProjectDocument(raw, id);
  return parsed.ok
    ? {ok: true, summary: summarizeProject(parsed.document)}
    : {ok: false, id, name: parsed.name, reason: parsed.reason, message: parsed.message};
}

/**
 * The project inside an import: an export file, or a bare project document.
 * Throws a message fit to show when it is neither.
 */
export function unwrapImport(raw: unknown): unknown {
  const file = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
  if (file && (file.format === PROJECT_EXPORT_FORMAT || LEGACY_PROJECT_EXPORT_FORMATS.includes(file.format as string))) {
    if (typeof file.version !== 'number' || file.version > 1) throw new Error(NEWER_VERSION_MESSAGE);
    return file.project;
  }
  if (isProjectFormat(file?.format)) return file;
  throw new Error(NOT_A_PROJECT_MESSAGE.replace('This is', 'That file is'));
}

/**
 * Media files a project points at, each once: photos, their cut-outs, 3D models, a placed design's blueprints (which
 * may not have been made: see optionalMedia), and those of the app's registered parts. The same list, in the same
 * order, as referencedMedia in electron/projects.cjs gives for the main process (a spec compares them).
 */
export function referencedMedia(
  document: Pick<ProjectDocument, 'items' | 'flooring'> & {plan?: ProjectDocument['plan']} & Partial<ProjectParts>,
): string[] {
  const files = new Set<string>();
  for (const item of document.items) {
    if (item.imageFile) files.add(item.imageFile);
    if (item.appearance?.cutoutFile) files.add(item.appearance.cutoutFile);
    if (item.model?.file) files.add(item.model.file);
    // A piece placed from a design names its version's blueprints, by the design's id and version.
    for (const file of designBlueprintMedia([item])) files.add(file);
  }
  for (const entry of Object.values(document.flooring)) if (entry.imageFile) files.add(entry.imageFile);
  // The pictures of how its plan was derived.
  for (const stage of document.plan?.source?.stages ?? []) if (stage.imageFile) files.add(stage.imageFile);
  // Those of the app's parts (a kitchen's textures, the doors' models).
  for (const file of partsMedia(document)) files.add(file);
  return [...files];
}

/**
 * The media files of referencedMedia that an export carries when they are there and does not count as lost when they
 * are not: a placed design's blueprints, made with a version and on request, so a design never opened has none.
 */
export function optionalMedia(document: Pick<ProjectDocument, 'items'>): Set<string> {
  return new Set(designBlueprintMedia(document.items));
}

/** A project name as a file name every platform accepts. */
export function safeFileName(name: string): string {
  // eslint-disable-next-line no-control-regex
  const cleaned = name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '').trim();
  return cleaned.slice(0, 80) || 'project';
}

/** A name as stored: no control characters, trimmed, length-capped; null if nothing is left. */
export function cleanProjectName(name: string): string | null {
  // eslint-disable-next-line no-control-regex
  const cleaned = name.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, MAX_PROJECT_NAME);
  return cleaned || null;
}
