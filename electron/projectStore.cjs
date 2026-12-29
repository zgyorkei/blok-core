/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Project storage in the app's data folder, one folder per project:
 *
 *   projects/<uuid>/project.json
 *
 * A folder rather than a single file so a project can later carry the floor
 * plan drawings it was generated from. The installed app and the dev build
 * share this directory, which is why every write checks the format version:
 * an older build must not open a newer project and save away what it does
 * not understand.
 *
 * Writes are synchronous throughout. One renderer sends its saves in order,
 * so this guarantees a late save can never land after the flush made while
 * the window closes.
 *
 * No Electron here (BLOK.CORE.PROJECTS-NO-ELECTRON): what the store needs of
 * its host is given to createProjectStore (the data folder, the save and open
 * dialogs, the Recycle Bin, how a document opens), so a service of the app's
 * (BLOK.AI's Chrome app, through desktop-kit's local service) writes the same
 * files with the same code. electron/projects.cjs is the desktop app's store,
 * this one over Electron; a host without Electron gives its store first
 * (provideProjectStore), and every require of projects.cjs then gets it.
 *
 * Two writers, one set of files (the desktop app and such a service): a save
 * may name the updatedAt its page last had (expect) and the page's own id
 * (writer). One that finds the file changed since by another is refused, with
 * the error's code CHANGED_ELSEWHERE, rather than written over that change; a
 * rename or the item mode alone is taken and answered `behind`.
 */

'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {appIdentity, hasAppIdentity} = require('./identity.cjs');

const PROJECT_FORMAT = 'blok-ai/project';
// Kept in step with PROJECT_VERSION in blok-core/src/types/project.ts, which says what
// each version added.
const PROJECT_VERSION = 8;
const BALUSTRADE_KINDS = new Set(['glass', 'bars', 'solid', 'solidRailing']);
const STREET_SIDES = new Set(['west', 'north', 'east', 'south']);
const ITEM_MODES = new Set(['domestic', 'industrial']);
const EXPORT_FORMAT = 'blok-ai/project-export';
const EXPORT_VERSION = 1;
// What the app wrote as BluePrAInt and as Apartment Planner, still read, and upgraded when written.
const LEGACY_PROJECT_FORMATS = new Set(['bluepraint/project', 'apartment-planner/project']);
const LEGACY_EXPORT_FORMATS = new Set(['bluepraint/project-export', 'apartment-planner/project-export']);
const isProjectFormat = (format) => format === PROJECT_FORMAT || LEGACY_PROJECT_FORMATS.has(format);

// Ids are only ever generated here, so anything else is not one of ours.
const ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// What the scraper and the renderer name their files: a hash or "render-<uuid>",
// plus an image extension (".img" is the scraper's fallback for an unknown type),
// or ".glb" for a 3D model made from a product photo.
const MEDIA_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,100}\.(jpg|jpeg|png|webp|avif|gif|img|glb)$/i;
const RESERVED_NAME = /^(con|prn|aux|nul|com\d|lpt\d)$/i;
// A design's id as the item designer makes it (a name and six hex digits): never a path.
const DESIGN_ID = /^[a-z0-9][a-z0-9-]{0,40}$/;

// The plan documents a project was derived from, kept in its folder under the
// names they were given there: letters of any script, digits and a few marks.
const DOCUMENT_NAME = /^[\p{L}\p{N}][\p{L}\p{N} ._()'+,&-]{0,150}\.(pdf|png|jpe?g|tiff?)$/iu;
const DOCUMENT_MIME = {'.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.tif': 'image/tiff', '.tiff': 'image/tiff'};
const DOCUMENT_ROLES = new Set(['floorPlan', 'revision', 'electrical', 'mechanical', 'unused']);
const MAX_DOCUMENTS = 20;

const MB = 1024 * 1024;
const MAX_MEDIA_BYTES = 25 * MB;
const MAX_DOCUMENT_BYTES = 100 * MB;
const MAX_EXPORT_BYTES = 250 * MB;
// An export's files are written in base64, a third larger than they are.
const MAX_IMPORT_BYTES = 360 * MB;
const MAX_ITEMS = 5000;
const MAX_PLAN_BYTES = 4 * 1024 * 1024;
const MAX_NAME = 120;
const STALE_TMP_MS = 60 * 60 * 1000;

const MIME_BY_EXTENSION = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.glb': 'model/gltf-binary',
  // A placed design's blueprints (designBlueprintNames).
  '.pdf': 'application/pdf',
  '.csv': 'text/csv',
};

/** The app's name in what a person is told: its identity's title, or "the app" where none is registered (a test). */
const appTitle = () => (hasAppIdentity() ? appIdentity().title : 'the app');
const newerVersion = () => `This project was saved by a newer version of ${appTitle()}. Update the app to open it.`;
const notAProject = () => `That file is not a project of ${appTitle()}.`;
/** An exported project's file name ends in .<the data folder's letters>.json: flat.blokai.json for BLOK.AI. */
const exportSuffix = () => `.${(hasAppIdentity() ? appIdentity().dataFolder : 'project').replace(/[^a-z0-9]/gi, '').toLowerCase()}.json`;

function isSafeDocumentName(name) {
  return typeof name === 'string' && DOCUMENT_NAME.test(name) && !RESERVED_NAME.test(path.parse(name).name) && !name.includes('..');
}

/** Refuses a document this build would damage by saving. */
function assertWritable(document) {
  if (!document || !isProjectFormat(document.format) || typeof document.version !== 'number') {
    throw new Error(`This is not a project of ${appTitle()}.`);
  }
  if (document.version > PROJECT_VERSION) throw new Error(newerVersion());
}

/**
 * A document in this build's shape, for writing: the format's own name, and
 * what an Apartment Planner project called furniture as its items, in the
 * domestic mode that list was.
 */
function upgrade(document) {
  const next = {...document, format: PROJECT_FORMAT};
  if (!Array.isArray(next.items)) next.items = Array.isArray(next.furniture) ? next.furniture : [];
  delete next.furniture;
  if (!ITEM_MODES.has(next.itemMode)) next.itemMode = 'domestic';
  return next;
}

// --- an app's own parts -----------------------------------------------------

/**
 * What this file writes itself, field by field, each cleaned. Any other field
 * of a project is one of an app's own parts (registerProjectPart in
 * src/projects/parts.ts, such as BLOK.AI's switches): this process cannot see
 * the registry, so it carries them as they are, in every path that makes a
 * project from another (create, import), as update() and duplicate() already
 * do for the file they are given.
 */
const OWN_FIELDS = new Set([
  'format', 'version', 'id', 'name', 'createdAt', 'updatedAt', 'floorplan', 'plan', 'items', 'furniture', 'itemMode', 'flooring',
  'balustrade', 'surroundings', 'ceilings', 'guides', 'editedWalls', 'vendorChoice', 'kitchen', 'doors', 'lamps', 'documents', 'migratedFrom',
]);
// A part's key is a name in code: letters and digits, and not one that means something to an object.
const PART_KEY = /^[A-Za-z][A-Za-z0-9]{0,39}$/;
const PART_KEY_RESERVED = new Set(['constructor', 'prototype', 'toString', 'valueOf', 'hasOwnProperty']);
const MAX_PART_BYTES = 2 * MB;
const MAX_PARTS_BYTES = 8 * MB;

/**
 * The own parts of `source` (a project's fields, or the bag a create is given),
 * as plain JSON, and the keys left out: one that is not a part's name, or too
 * large, or what would take the parts past the total allowed.
 */
function carriedParts(source) {
  const parts = {};
  const skipped = [];
  if (!source || typeof source !== 'object' || Array.isArray(source)) return {parts, skipped};

  let total = 0;
  for (const key of Object.keys(source)) {
    if (OWN_FIELDS.has(key) || source[key] === undefined) continue;
    let json;
    try {
      json = JSON.stringify(source[key]);
    } catch {
      json = undefined;
    }
    if (!PART_KEY.test(key) || PART_KEY_RESERVED.has(key) || json === undefined || json.length > MAX_PART_BYTES || total + json.length > MAX_PARTS_BYTES) {
      skipped.push(key);
      continue;
    }
    total += json.length;
    parts[key] = JSON.parse(json);
  }
  return {parts, skipped};
}

// --- writing ----------------------------------------------------------------

let tmpSequence = 0;

function pause(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function unlinkQuietly(file) {
  try {
    fs.unlinkSync(file);
  } catch {
    /* already gone */
  }
}

/**
 * Writes beside the target and renames into place, so a crash mid-write
 * leaves the previous version rather than half a file.
 *
 * On Windows the rename can be refused for a moment while Defender or the
 * search indexer has the target open; it is retried, and as a last resort the
 * file is copied over, which needs only write access to it.
 */
function writeAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), {recursive: true});
  const tmp = `${file}.${process.pid}.${++tmpSequence}.tmp`;

  const fd = fs.openSync(tmp, 'w');
  try {
    fs.writeFileSync(fd, JSON.stringify(data, null, 2));
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }

  for (let attempt = 0; ; attempt++) {
    try {
      fs.renameSync(tmp, file);
      return;
    } catch (error) {
      if (!['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) {
        unlinkQuietly(tmp);
        throw error;
      }
      if (attempt < 5) {
        pause(20);
        continue;
      }
      fs.copyFileSync(tmp, file);
      unlinkQuietly(tmp);
      return;
    }
  }
}

/** Temp files left by a write that never finished. */
function sweepTmp(dir) {
  let names;
  try {
    names = fs.readdirSync(dir);
  } catch {
    return;
  }
  const cutoff = Date.now() - STALE_TMP_MS;
  for (const name of names) {
    if (!name.endsWith('.tmp')) continue;
    const file = path.join(dir, name);
    try {
      if (fs.statSync(file).mtimeMs < cutoff) fs.unlinkSync(file);
    } catch {
      /* in use or already gone */
    }
  }
}

// --- validation -------------------------------------------------------------

function cleanName(value) {
  if (typeof value !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const name = value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, MAX_NAME);
  return name || null;
}

/**
 * Which plan a project is drawn on: one derived from a drawing, which the
 * project carries itself. The hand-drawn plan older builds had built in is
 * no longer one.
 */
function cleanFloorplan(value) {
  if (value && value.source === 'generated' && typeof value.id === 'string' && /^[\w.-]{1,40}$/.test(value.id)) {
    const label = typeof value.label === 'string' ? value.label.trim().slice(0, 60) : '';
    return {source: 'generated', id: value.id, label: label || value.id};
  }
  throw new Error(`This project is drawn on a floor plan this version of ${appTitle()} does not have.`);
}

/**
 * A project's plan. Its shape is the renderer's to check, as with the
 * items; here only that it is an object with rooms, and not unreasonably
 * large.
 */
function cleanPlan(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !Array.isArray(value.rooms) || value.rooms.length === 0) {
    throw new Error('A derived floor plan needs its rooms.');
  }
  if (JSON.stringify(value).length > MAX_PLAN_BYTES) throw new Error('That floor plan is too large to store.');
  return value;
}

function cleanItems(value) {
  if (!Array.isArray(value)) throw new Error('Items must be a list.');
  if (value.length > MAX_ITEMS) throw new Error(`A project holds at most ${MAX_ITEMS} items.`);
  return value;
}

function cleanItemMode(value) {
  if (!ITEM_MODES.has(value)) throw new Error('A project is in domestic or industrial mode.');
  return value;
}

function cleanFlooring(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Flooring must be an object.');
  return value;
}

function cleanBalustrade(value) {
  const height = (number) => typeof number === 'number' && Number.isFinite(number) && number >= 0.2 && number <= 2;
  if (
    !value ||
    typeof value !== 'object' ||
    !BALUSTRADE_KINDS.has(value.kind) ||
    !height(value.height) ||
    !height(value.railingHeight)
  ) {
    throw new Error('The terrace balustrade is not one this version understands.');
  }
  return {kind: value.kind, height: value.height, railingHeight: value.railingHeight};
}

function cleanSurroundings(value) {
  const within = (number, min, max) =>
    typeof number === 'number' && Number.isFinite(number) && number >= min && number <= max;
  if (
    !value ||
    typeof value !== 'object' ||
    !(value.environment === null || (typeof value.environment === 'string' && value.environment.length <= 80)) ||
    !within(value.floor, 0, 40) ||
    !within(value.storeyHeight, 2.5, 6) ||
    !within(value.groundRaise, 0, 6) ||
    !within(value.heading, 0, 360) ||
    // Added after version 2 shipped, so a project may not have them yet.
    !(value.streetView === undefined || typeof value.streetView === 'boolean') ||
    !(value.address === undefined || (typeof value.address === 'string' && value.address.length <= 300)) ||
    !(value.streetSide === undefined || STREET_SIDES.has(value.streetSide)) ||
    !(value.streetDistance === undefined || within(value.streetDistance, 0, 60)) ||
    !(value.streetSwap === undefined || typeof value.streetSwap === 'boolean')
  ) {
    throw new Error('The surroundings are not ones this version understands.');
  }
  // Which environments exist is the renderer's business; an unknown one is
  // simply shown as none there.
  return {
    environment: value.environment,
    floor: Math.round(value.floor),
    storeyHeight: value.storeyHeight,
    groundRaise: value.groundRaise,
    heading: value.heading,
    streetView: value.streetView === true,
    address: typeof value.address === 'string' ? value.address.trim() : '',
    streetSide: value.streetSide ?? 'west',
    streetDistance: value.streetDistance ?? 10,
    streetSwap: value.streetSwap === true,
    ...(cleanSunlight(value.sunlight) ? {sunlight: cleanSunlight(value.sunlight)} : {}),
  };
}

/**
 * The sunlight (blok-core/src/data/sunlight.ts): set by a day and an hour, or by hand, and the sky. Added after the
 * surroundings were, so a project may not have it; one this version cannot read is left out, and the page gives
 * the default in its place.
 */
function cleanSunlight(value) {
  const within = (number, min, max) => typeof number === 'number' && Number.isFinite(number) && number >= min && number <= max;
  if (
    !value ||
    typeof value !== 'object' ||
    !(value.mode === 'time' || value.mode === 'manual') ||
    !(typeof value.date === 'string' && /^\d{2}-\d{2}$/.test(value.date)) ||
    !within(value.minutes, 0, 24 * 60 - 1) ||
    !within(value.azimuth, 0, 360) ||
    !within(value.elevation, -90, 90) ||
    !['clear', 'hazy', 'overcast'].includes(value.sky)
  ) {
    return null;
  }
  return {mode: value.mode, date: value.date, minutes: Math.round(value.minutes), azimuth: value.azimuth, elevation: value.elevation, sky: value.sky};
}

const MAX_GUIDES = 200;

/**
 * Stretches of line over the plan to place by: a middle, a direction, a
 * length, perhaps a label. A bad entry is dropped rather than refused, as the
 * renderer does on open, so one stray guide can never stop the rest of the
 * project saving. Kept in step with reviveGuides in blok-core/src/data/guides.ts.
 */
const WALL_TYPES = new Set(['exterior', 'interior_partition', 'party_wall', 'balcony_parapet']);
const WALL_MATERIALS = new Set(['concrete', 'masonry', 'partition']);
const MAX_WALLS = 2000;

/**
 * The plan's walls as changed in the project, or null for those read from the
 * drawing, which stay in `plan` as they were. Each wall needs its ends, a
 * thickness and a known type; an outline is kept only where it is a polygon.
 */
function cleanEditedWalls(value) {
  if (value === null) return null;
  if (!Array.isArray(value)) throw new Error('The walls are not ones this version understands.');
  const finite = (number) => typeof number === 'number' && Number.isFinite(number) && Math.abs(number) < 1000;
  const point = (p) => (p && typeof p === 'object' && finite(p.x) && finite(p.y) ? {x: p.x, y: p.y} : null);
  const seen = new Set();
  const walls = [];
  for (const wall of value.slice(0, MAX_WALLS)) {
    if (!wall || typeof wall !== 'object' || typeof wall.id !== 'string' || wall.id.length > 80 || seen.has(wall.id)) continue;
    const start = point(wall.start);
    const end = point(wall.end);
    if (!start || !end || !finite(wall.thickness) || wall.thickness <= 0 || wall.thickness > 2 || !WALL_TYPES.has(wall.type)) continue;
    seen.add(wall.id);
    const outline = Array.isArray(wall.outline) ? wall.outline.map(point) : null;
    walls.push({
      id: wall.id,
      start,
      end,
      thickness: wall.thickness,
      type: wall.type,
      isLoadBearing: wall.isLoadBearing === true,
      ...(WALL_MATERIALS.has(wall.material) ? {material: wall.material} : {}),
      ...(typeof wall.piece === 'string' && wall.piece.length <= 80 ? {piece: wall.piece} : {}),
      ...(outline && outline.length >= 3 && outline.every(Boolean) ? {outline} : {}),
    });
  }
  return walls;
}

function cleanGuides(value) {
  if (!Array.isArray(value)) throw new Error('The guides are not ones this version understands.');
  const finite = (number) => typeof number === 'number' && Number.isFinite(number);
  const seen = new Set();
  const guides = [];
  for (const guide of value.slice(0, MAX_GUIDES)) {
    if (!guide || typeof guide !== 'object' || typeof guide.id !== 'string' || guide.id.length > 80 || seen.has(guide.id)) continue;
    if (![guide.x, guide.y, guide.angle].every(finite) || Math.abs(guide.x) > 1000 || Math.abs(guide.y) > 1000) continue;
    seen.add(guide.id);
    const label = typeof guide.label === 'string' ? guide.label.trim().slice(0, 60) : '';
    let angle = Number((((guide.angle % 360) + 360) % 360).toFixed(2));
    if (angle === 360) angle = 0;
    // A guide from before they had lengths gets the one a new guide outside a room has.
    const length = finite(guide.length) ? Number(Math.max(0.05, Math.min(100, guide.length)).toFixed(3)) : 3;
    guides.push({id: guide.id, x: guide.x, y: guide.y, angle, length, ...(label ? {label} : {})});
  }
  return guides;
}

function cleanCeilings(value) {
  const height = (number) => typeof number === 'number' && Number.isFinite(number) && number >= 2 && number <= 6;
  if (
    !value ||
    typeof value !== 'object' ||
    !height(value.height) ||
    !value.byRoom ||
    typeof value.byRoom !== 'object' ||
    Array.isArray(value.byRoom)
  ) {
    throw new Error('The ceiling heights are not ones this version understands.');
  }
  const byRoom = {};
  for (const [roomId, roomHeight] of Object.entries(value.byRoom)) {
    // Which rooms exist is the plan's business, as with the environments.
    if (typeof roomId !== 'string' || roomId.length > 80 || !height(roomHeight)) {
      throw new Error('The ceiling heights are not ones this version understands.');
    }
    byRoom[roomId] = roomHeight;
  }
  return {height: value.height, byRoom};
}

/** Which vendors a project searches (their ids, or null for all of its kind's) and the price it compares by. */
/**
 * Which lamps are on (src/types/lamps.ts): the 'all lamps' switch, each lamp's own and the saved
 * scenes; anything not well formed is dropped. Read back with reviveLampStates in src/data/lightSources.ts.
 */
function cleanLamps(value) {
  const switches = (raw) => {
    const on = {};
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) for (const [id, state] of Object.entries(raw)) if (id && typeof state === 'boolean') on[id] = state;
    return on;
  };
  const angle = (number) => (typeof number === 'number' && Number.isFinite(number) ? Math.min(180, Math.max(0, Math.round(number))) : null);
  const angles = (raw) => {
    const each = {};
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) for (const [id, number] of Object.entries(raw)) if (id && angle(number) !== null) each[id] = angle(number);
    return each;
  };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {all: false, on: {}, scenes: []};
  const scenes = (Array.isArray(value.scenes) ? value.scenes : [])
    .filter((scene) => scene && typeof scene.id === 'string' && scene.id && typeof scene.name === 'string')
    .map((scene) => {
      const kept = {
        id: scene.id,
        name: scene.name,
        minutes: typeof scene.minutes === 'number' && Number.isFinite(scene.minutes) ? Math.min(1439, Math.max(0, Math.round(scene.minutes))) : null,
        all: scene.all === true,
        on: switches(scene.on),
      };
      // The day, the sky and the doors a scene sets (BLOK.LIGHTS-DOORS.MAKE); an older scene has none.
      if (typeof scene.date === 'string' && /^\d{2}-\d{2}$/.test(scene.date)) kept.date = scene.date;
      if (scene.sky === 'clear' || scene.sky === 'hazy' || scene.sky === 'overcast') kept.sky = scene.sky;
      if (scene.doors && typeof scene.doors === 'object' && !Array.isArray(scene.doors)) kept.doors = angles(scene.doors);
      if (angle(scene.allDoors) !== null) kept.allDoors = angle(scene.allDoors);
      return kept;
    });
  return {all: value.all === true, on: switches(value.on), scenes};
}

function cleanVendorChoice(value) {
  if (!value || typeof value !== 'object') throw new Error('The vendor choice is not one this version understands.');
  const ids = value.ids === null ? null : Array.isArray(value.ids) ? value.ids.filter((id) => typeof id === 'string' && id.length <= 80).slice(0, 100) : null;
  return {ids, basis: value.basis === 'gross' ? 'gross' : 'net'};
}

function isSafeMediaName(name) {
  return typeof name === 'string' && MEDIA_NAME.test(name) && !RESERVED_NAME.test(path.parse(name).name);
}

const KITCHEN_FINISHES = ['base', 'wall', 'tall', 'top', 'splash', 'lining'];
const KITCHEN_ELEMENTS = new Set(['sink', 'hob', 'fridge']);
const KITCHEN_TILES = new Set(['blank', 'sink', 'hob', 'fridge', 'none']);
const KITCHEN_PICTURE = /\.(jpg|jpeg|png|webp)$/i;
const HEX_COLOUR = /^#[0-9a-f]{6}$/i;
const MAX_KITCHEN_DESIGNS = 60;
const MAX_KITCHEN_MARKS = 200;
const MAX_KITCHEN_TILES = 500;

/** What the plan's small kitchen footprints are, by fixture id; anything that is not a kind is dropped. */
function cleanKitchenMarks(value) {
  const marks = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return marks;
  for (const [id, kind] of Object.entries(value).slice(0, MAX_KITCHEN_MARKS)) {
    if (id.length > 0 && id.length <= 80 && KITCHEN_ELEMENTS.has(kind)) marks[id] = kind;
  }
  return marks;
}

/** What stands in each tile of the kitchen, by tile id, or null for the plan's own arrangement. */
function cleanKitchenLayout(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const layout = {};
  for (const [id, kind] of Object.entries(value).slice(0, MAX_KITCHEN_TILES)) {
    if (id.length > 0 && id.length <= 120 && KITCHEN_TILES.has(kind)) layout[id] = kind;
  }
  return layout;
}

/** The tiles of each run in their order along it, by run id, or null for the plan's own order. Whether the ids are the run's tiles is the page's to check. */
function cleanKitchenOrder(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const order = {};
  for (const [run, ids] of Object.entries(value).slice(0, MAX_KITCHEN_MARKS)) {
    if (run.length === 0 || run.length > 80 || !Array.isArray(ids) || ids.length === 0 || ids.length > MAX_KITCHEN_TILES) continue;
    if (ids.every((id) => typeof id === 'string' && id.length > 0 && id.length <= 120)) order[run] = [...ids];
  }
  return Object.keys(order).length ? order : null;
}

/** A top row of units with every design (true), with none (false), or as each design has it (null). */
const cleanKitchenTopRow = (value) => (typeof value === 'boolean' ? value : null);

/**
 * How many of the plan's tiles each wide unit stands over, by the id of its first tile (Kitchen.span): only a whole number
 * of tiles above one, for a tile that is named, and null where none is left (every unit one tile wide). Whether the ids are
 * tiles of the plan, and whether the units fit, is the page's to check. Kept in step with reviveSpan in src/data/kitchen.ts.
 */
function cleanKitchenSpan(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const span = {};
  for (const [id, tiles] of Object.entries(value).slice(0, MAX_KITCHEN_TILES)) {
    if (id.length > 0 && id.length <= 120 && typeof tiles === 'number' && Number.isInteger(tiles) && tiles > 1 && tiles <= MAX_KITCHEN_TILES) span[id] = tiles;
  }
  return Object.keys(span).length ? span : null;
}

/**
 * A project's fitted kitchen (src/types/kitchen.ts): its designs, the one
 * chosen, what the plan's footprints are, the layout, the tiles' order, how
 * wide each unit is (span) and whether it has a top row. A design that
 * cannot be read is dropped, not refused, as the renderer does on open; a
 * picture's name that is not a plain one in the media folder is dropped from
 * its design. `landed` says where an imported picture ended up. Kept in step
 * with reviveKitchen in src/data/kitchen.ts.
 */
function cleanKitchen(value, landed = (file) => file) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('The kitchen is not one this version understands.');
  const share = (number, fallback) => (typeof number === 'number' && Number.isFinite(number) ? Math.min(1, Math.max(0, number)) : fallback);
  const size = (number) => (typeof number === 'number' && Number.isFinite(number) && number > 0.01 && number <= 100 ? number : 1);
  const picture = (name) => (isSafeMediaName(name) && KITCHEN_PICTURE.test(name) ? landed(name) : null);
  const finish = (f) =>
    f && typeof f === 'object' && typeof f.colour === 'string' && HEX_COLOUR.test(f.colour)
      ? {colour: f.colour.toLowerCase(), roughness: share(f.roughness, 0.5), metallic: share(f.metallic, 0), texture: picture(f.texture), across: size(f.across), up: size(f.up)}
      : null;

  const seen = new Set();
  const designs = [];
  for (const d of (Array.isArray(value.designs) ? value.designs : []).slice(0, MAX_KITCHEN_DESIGNS)) {
    if (!d || typeof d !== 'object' || typeof d.id !== 'string' || !d.id || d.id.length > 80 || seen.has(d.id)) continue;
    if (typeof d.name !== 'string' || !d.name || d.name.length > 200 || !d.finishes || typeof d.finishes !== 'object') continue;
    const finishes = {};
    for (const name of KITCHEN_FINISHES) finishes[name] = finish(d.finishes[name]);
    if (KITCHEN_FINISHES.some((name) => !finishes[name])) continue;
    seen.add(d.id);
    const handles = d.handles && typeof d.handles === 'object' ? d.handles : {};
    designs.push({
      id: d.id,
      name: d.name,
      finishes,
      uppers: d.uppers === 'niche' ? 'niche' : 'plain',
      handles: {
        style: handles.style === 'bar' || handles.style === 'profile' ? handles.style : 'none',
        colour: typeof handles.colour === 'string' && HEX_COLOUR.test(handles.colour) ? handles.colour.toLowerCase() : '#3a3835',
        metallic: share(handles.metallic, 0.9),
        wall: handles.wall === true,
      },
      plinth: d.plinth === 'steel' ? 'steel' : typeof d.plinth === 'string' && HEX_COLOUR.test(d.plinth) ? d.plinth.toLowerCase() : null,
      sink: d.sink === 'black' || d.sink === 'white' ? d.sink : 'steel',
      led: d.led === 'warm' || d.led === 'cool' ? d.led : null,
      preview: picture(d.preview),
      photo: picture(d.photo),
      page: typeof d.page === 'string' && d.page.length <= 500 && /^https?:\/\//i.test(d.page) ? d.page : null,
    });
  }
  return {
    designs,
    chosen: typeof value.chosen === 'string' && seen.has(value.chosen) ? value.chosen : null,
    marks: cleanKitchenMarks(value.marks),
    layout: cleanKitchenLayout(value.layout),
    order: cleanKitchenOrder(value.order),
    span: cleanKitchenSpan(value.span),
    topRow: cleanKitchenTopRow(value.topRow),
  };
}

/**
 * The kitchen after a save from the page, which says only which design is
 * chosen, how the units are arranged (what stands in each tile, the
 * tiles' order, and how wide each unit is), whether it has a top row, and which designs it still has
 * (`keep`, a list of ids): the designs and the marks stay as the file has them,
 * except that a stored design whose id is not in `keep` is dropped, which is how
 * the page deletes one. A save with no `keep`, as an older page sends, drops
 * none, so it cannot delete by accident; an empty `keep` drops them all. A
 * chosen design that is dropped is not chosen. Undefined where there is nothing
 * to keep, so a project that has no kitchen designs and never changed its
 * kitchen stores none.
 */
function kitchenAfter(stored, change) {
  if (!change || typeof change !== 'object' || Array.isArray(change)) throw new Error('The kitchen is not one this version understands.');
  let kept = {designs: [], chosen: null, marks: {}, layout: null, order: null, span: null, topRow: null};
  try {
    if (stored !== undefined) kept = cleanKitchen(stored);
  } catch {
    // What was stored cannot be read: the save starts it again.
  }
  const keep = Array.isArray(change.keep) ? new Set(change.keep.filter((id) => typeof id === 'string')) : null;
  const designs = keep ? kept.designs.filter((design) => keep.has(design.id)) : kept.designs;
  const chosen = typeof change.chosen === 'string' && designs.some((design) => design.id === change.chosen) ? change.chosen : null;
  const layout = cleanKitchenLayout(change.layout);
  const order = cleanKitchenOrder(change.order);
  // A save from a page that does not know widths (an older one) has no span: the stored widths stay, as the designs do.
  // A page that does send one says the whole span, null included (every unit one tile wide).
  const span = change.span === undefined ? kept.span : cleanKitchenSpan(change.span);
  const topRow = cleanKitchenTopRow(change.topRow);
  if (stored === undefined && !chosen && !layout && !order && !span && topRow === null) return undefined;
  return {...kept, designs, chosen, layout, order, span, topRow};
}

const DOOR_FINISHES = ['leaf', 'frame', 'handle'];
const DOOR_MODEL = /\.glb$/i;
const MAX_DOOR_TYPES = 40;
const MAX_DOORS = 200;

/** An exact door model (src/types/doors.ts DoorModel): a GLB in the media folder for its leaf, its frame, or both; null for none. */
function cleanDoorModel(value, landed = (file) => file) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const glb = (name) => (isSafeMediaName(name) && DOOR_MODEL.test(name) ? landed(name) : null);
  const model = {leaf: glb(value.leaf), frame: glb(value.frame)};
  return model.leaf || model.frame ? model : null;
}

/** Each door's state by its opening's id: how far it stands open (0 to 180 degrees), and a type or model of its own. */
function cleanDoorStates(value, types, landed = (file) => file) {
  const each = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return each;
  for (const [id, state] of Object.entries(value).slice(0, MAX_DOORS)) {
    if (id.length === 0 || id.length > 80 || !state || typeof state !== 'object' || Array.isArray(state)) continue;
    const angle = typeof state.angle === 'number' && Number.isFinite(state.angle) ? Math.min(180, Math.max(0, state.angle)) : 0;
    const clean = {angle};
    if (typeof state.type === 'string' && types.has(state.type)) clean.type = state.type;
    const model = cleanDoorModel(state.model, landed);
    if (model) clean.model = model;
    each[id] = clean;
  }
  return each;
}

/**
 * A project's doors (src/types/doors.ts): the types they can be shown as, put
 * in the file from outside the page (scripts/install-door-types.mjs), the type
 * each use is, and each door's state. `landed` gives a picture or a model's
 * name in the media folder after an import. Read the same way by the page,
 * with reviveDoors in src/data/doors.ts.
 */
function cleanDoors(value, landed = (file) => file) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('The doors are not ones this version understands.');
  const share = (number, fallback) => (typeof number === 'number' && Number.isFinite(number) ? Math.min(1, Math.max(0, number)) : fallback);
  const size = (number) => (typeof number === 'number' && Number.isFinite(number) && number > 0.01 && number <= 100 ? number : 1);
  const picture = (name) => (isSafeMediaName(name) && KITCHEN_PICTURE.test(name) ? landed(name) : null);
  const finish = (f) =>
    f && typeof f === 'object' && typeof f.colour === 'string' && HEX_COLOUR.test(f.colour)
      ? {colour: f.colour.toLowerCase(), roughness: share(f.roughness, 0.5), metallic: share(f.metallic, 0), texture: picture(f.texture), across: size(f.across), up: size(f.up)}
      : null;
  const text = (s, limit) => (typeof s === 'string' && s.length > 0 && s.length <= limit ? s : null);
  const product = (p) => {
    if (!p || typeof p !== 'object' || !text(p.maker, 120) || !text(p.name, 200) || !text(p.page, 500) || !/^https?:\/\//i.test(p.page)) return null;
    const f = p.finish && typeof p.finish === 'object' ? p.finish : {};
    const number = (n) => typeof n === 'number' && Number.isFinite(n) && n > 0;
    return {
      maker: p.maker,
      name: p.name,
      page: p.page,
      finish: {value: text(f.value, 120) ?? '', source: text(f.source, 300) ?? '', assumed: f.assumed !== false},
      finishes: (Array.isArray(p.finishes) ? p.finishes : []).filter((name) => text(name, 120)).slice(0, 60),
      sizes: (Array.isArray(p.sizes) ? p.sizes : []).filter((s) => s && number(s.width) && number(s.height)).slice(0, 60).map((s) => ({width: s.width, height: s.height})),
      readAt: text(p.readAt, 40) ?? '',
    };
  };

  const seen = new Set();
  const types = [];
  for (const t of (Array.isArray(value.types) ? value.types : []).slice(0, MAX_DOOR_TYPES)) {
    if (!t || typeof t !== 'object' || !text(t.id, 80) || seen.has(t.id) || !text(t.name, 200) || !t.finishes || typeof t.finishes !== 'object') continue;
    const finishes = {};
    for (const name of DOOR_FINISHES) finishes[name] = finish(t.finishes[name]);
    if (DOOR_FINISHES.some((name) => !finishes[name])) continue;
    seen.add(t.id);
    types.push({
      id: t.id,
      name: t.name,
      use: t.use === 'balcony' ? 'balcony' : 'interior',
      standIn: t.standIn === true,
      leaf: t.leaf === 'glazed' ? 'glazed' : 'flush',
      finishes,
      handle: t.handle === 'lever' ? 'lever' : 'lever-rose',
      product: product(t.product),
      model: cleanDoorModel(t.model, landed),
    });
  }
  const pick = (id) => (typeof id === 'string' && seen.has(id) ? id : null);
  return {types, interior: pick(value.interior), balcony: pick(value.balcony), each: cleanDoorStates(value.each, seen, landed)};
}

/**
 * The doors after a save from the page, which says which type each use is
 * and each door's state: the types stay as the file has them. Undefined where
 * there is nothing to keep, so a project whose doors were never opened and has
 * no door types stores none.
 */
function doorsAfter(stored, change) {
  if (!change || typeof change !== 'object' || Array.isArray(change)) throw new Error('The doors are not ones this version understands.');
  let kept = {types: [], interior: null, balcony: null, each: {}};
  try {
    if (stored !== undefined) kept = cleanDoors(stored);
  } catch {
    // What was stored cannot be read: the save starts it again.
  }
  const ids = new Set(kept.types.map((type) => type.id));
  const pick = (id) => (typeof id === 'string' && ids.has(id) ? id : null);
  const each = cleanDoorStates(change.each, ids);
  const interior = pick(change.interior);
  const balcony = pick(change.balcony);
  if (stored === undefined && !interior && !balcony && Object.values(each).every((state) => state.angle === 0 && !state.type && !state.model)) return undefined;
  return {types: kept.types, interior, balcony, each};
}

/**
 * The plan documents a project was derived from: each PDF's stored name, the
 * name it had, its size and hash, and what each of its pages was taken as.
 * An entry this version cannot read is dropped, not refused.
 */
function cleanDocuments(value) {
  if (!Array.isArray(value)) throw new Error('The plan documents are not ones this version understands.');
  const seen = new Set();
  const documents = [];
  for (const entry of value.slice(0, MAX_DOCUMENTS)) {
    if (!entry || typeof entry !== 'object' || !isSafeDocumentName(entry.file) || seen.has(entry.file.toLowerCase())) continue;
    if (typeof entry.bytes !== 'number' || !Number.isInteger(entry.bytes) || entry.bytes <= 0 || entry.bytes > MAX_DOCUMENT_BYTES) continue;
    if (typeof entry.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(entry.sha256)) continue;
    seen.add(entry.file.toLowerCase());
    const pages = (Array.isArray(entry.pages) ? entry.pages : [])
      .slice(0, 500)
      .filter((p) => p && Number.isInteger(p.page) && p.page >= 1 && p.page <= 9999 && DOCUMENT_ROLES.has(p.role))
      .map((p) => ({
        page: p.page,
        role: p.role,
        ...(typeof p.title === 'string' && p.title.trim() ? {title: p.title.trim().slice(0, 120)} : {}),
        // A floor plan sheet prepared by hand, or traced from a scan.
        ...(p.prepared === 'by hand' || p.prepared === 'traced' ? {prepared: p.prepared} : {}),
      }));
    documents.push({
      file: entry.file,
      name: typeof entry.name === 'string' && entry.name.trim() ? entry.name.trim().slice(0, 200) : entry.file,
      bytes: entry.bytes,
      sha256: entry.sha256,
      pages,
    });
  }
  return documents;
}

/** A project's items: an Apartment Planner project called them furniture. */
const itemsOf = (document) => (Array.isArray(document?.items) ? document.items : Array.isArray(document?.furniture) ? document.furniture : []);

/**
 * A design's version's blueprints in the media folder, the PDF of its sheets and its CSV cut list, as the item
 * designer names them (blok.ai electron/designer/blueprint.cjs blueprintNames); none for an id or a version the
 * designer never makes, so nothing odd is ever named as a file. The main process's copy of designBlueprintFiles in
 * src/data/designModel.ts, which the page uses: a spec checks that the two give the same names.
 */
function designBlueprintNames(design) {
  if (!design || typeof design !== 'object' || typeof design.id !== 'string' || !DESIGN_ID.test(design.id)) return [];
  if (typeof design.version !== 'number' || !Number.isSafeInteger(design.version) || design.version < 1) return [];
  return [`design-${design.id}-v${design.version}-blueprint.pdf`, `design-${design.id}-v${design.version}-cutlist.csv`];
}

/**
 * The media files referencedMedia names that an export carries when they are there and does not count as lost when
 * they are not: a placed design's blueprints, made with a version and on request, so a design never opened has none.
 */
function optionalMedia(document) {
  return new Set(itemsOf(document).flatMap((item) => designBlueprintNames(item?.design)));
}

/**
 * Media files the project points at, each once: photos, their cut-outs, 3D models, a placed design's blueprints (see
 * optionalMedia), the plan's derivation pictures, the kitchen's and the doors'. The page's referencedMedia
 * (src/projects/format.ts) gives the same list in the same order for the same items, flooring and plan.
 */
function referencedMedia(document) {
  const files = new Set();
  for (const item of itemsOf(document)) {
    if (typeof item?.imageFile === 'string') files.add(item.imageFile);
    if (typeof item?.appearance?.cutoutFile === 'string') files.add(item.appearance.cutoutFile);
    if (typeof item?.model?.file === 'string') files.add(item.model.file);
    // A piece placed from a design names its version's blueprints, by the design's id and version.
    for (const file of designBlueprintNames(item?.design)) files.add(file);
  }
  for (const entry of Object.values(document.flooring && typeof document.flooring === 'object' ? document.flooring : {})) {
    if (typeof entry?.imageFile === 'string') files.add(entry.imageFile);
  }
  // The pictures of how the plan was derived.
  for (const stage of planStages(document.plan)) {
    if (typeof stage?.imageFile === 'string') files.add(stage.imageFile);
  }
  // Its kitchen designs' textures, previews and photos.
  for (const design of Array.isArray(document.kitchen?.designs) ? document.kitchen.designs : []) {
    for (const name of KITCHEN_FINISHES) {
      if (typeof design?.finishes?.[name]?.texture === 'string') files.add(design.finishes[name].texture);
    }
    if (typeof design?.preview === 'string') files.add(design.preview);
    if (typeof design?.photo === 'string') files.add(design.photo);
  }
  // Its door types' textures and the doors' exact models.
  const models = (model) => {
    if (typeof model?.leaf === 'string') files.add(model.leaf);
    if (typeof model?.frame === 'string') files.add(model.frame);
  };
  for (const type of Array.isArray(document.doors?.types) ? document.doors.types : []) {
    for (const name of DOOR_FINISHES) {
      if (typeof type?.finishes?.[name]?.texture === 'string') files.add(type.finishes[name].texture);
    }
    models(type?.model);
  }
  for (const state of document.doors?.each && typeof document.doors.each === 'object' ? Object.values(document.doors.each) : []) models(state?.model);
  return [...files];
}

function planStages(plan) {
  const stages = plan?.source?.stages;
  return Array.isArray(stages) ? stages : [];
}

function safeFileName(name) {
  // eslint-disable-next-line no-control-regex
  const cleaned = String(name ?? '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '').trim();
  return cleaned.slice(0, 80) || 'project';
}

/** The project inside an export file, or a bare project.json. */
function unwrapImport(raw) {
  let project;
  let media = {};
  let documents = {};

  if (raw?.format === EXPORT_FORMAT || LEGACY_EXPORT_FORMATS.has(raw?.format)) {
    if (typeof raw.version !== 'number' || raw.version > EXPORT_VERSION) throw new Error(newerVersion());
    project = raw.project;
    if (raw.media && typeof raw.media === 'object' && !Array.isArray(raw.media)) media = raw.media;
    if (raw.documents && typeof raw.documents === 'object' && !Array.isArray(raw.documents)) documents = raw.documents;
  } else if (isProjectFormat(raw?.format)) {
    project = raw;
  } else {
    throw new Error(notAProject());
  }

  assertWritable(project);
  return {project, media, documents};
}

const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');

/**
 * Puts an imported image into the media folder without ever overwriting one.
 * The same name with the same bytes is the same image and is reused; the same
 * name with different bytes is stored under a new name. A blueprint (`keep`)
 * is named by its design's id and version, not by a record that could be
 * pointed elsewhere, so a copy under a new name would be named by nothing: the
 * one this computer has, made from that same version, is used instead.
 */
function placeMedia(mediaDir, name, bytes, {keep = false} = {}) {
  fs.mkdirSync(mediaDir, {recursive: true});
  try {
    fs.writeFileSync(path.join(mediaDir, name), bytes, {flag: 'wx'});
    return {name, outcome: 'written'};
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }

  if (keep || fs.readFileSync(path.join(mediaDir, name)).equals(bytes)) return {name, outcome: 'reused'};

  const {name: stem, ext} = path.parse(name);
  const renamed = `${stem.slice(0, 90)}-${crypto.randomBytes(4).toString('hex')}${ext}`;
  fs.writeFileSync(path.join(mediaDir, renamed), bytes, {flag: 'wx'});
  return {name: renamed, outcome: 'renamed'};
}

// --- two writers ---------------------------------------------------------------

/**
 * What a save that finds the project changed elsewhere is told, where its host names no sentence of its own: in the
 * desktop app the other writer is another window or the app in a browser (BLOK.AI's Chrome app).
 */
const CHANGED_ELSEWHERE =
  'This project was changed in another window or in the browser since it was opened here, so this change is not saved over it. Go back to the project list and open the project again.';

/**
 * The fields a save may carry and still never be refused: one small field each (a rename, the item mode), merged into
 * the file alone, so it writes over nothing another writer changed. A field sent as undefined is not sent.
 */
const LIGHT_FIELDS = new Set(['name', 'itemMode']);
const isLightPatch = (patch) => Object.keys(patch ?? {}).every((key) => patch[key] === undefined || LIGHT_FIELDS.has(key));

/** An expect or a writer as a save names it: a string with something in it, else none (the save is not guarded). */
const named = (value) => (typeof value === 'string' && value ? value : undefined);

// --- the store ---------------------------------------------------------------

/**
 * A project store over a host's own ways:
 *   dataFolder()                    the app's data folder; the projects are in its projects folder
 *   documentsFolder()               where an export's save dialog starts (optional: the person's home folder)
 *   showSaveDialog(win, options)    an export's file: {canceled, filePath}, as Electron's dialog answers (optional:
 *                                   without it an export is canceled)
 *   showOpenDialog(win, options)    an import's file: {canceled, filePaths} (optional: without it an import is canceled)
 *   trashItem(dir)                  moves a project's folder to the Recycle Bin, or throws; never deletes it outright
 *   openPath(file)                  opens a plan document in its own app: '' when it did, else why not, as Electron's
 *                                   shell answers (optional: without it a document is not opened)
 *   changedElsewhere                the sentence a refused save is told (optional: CHANGED_ELSEWHERE)
 * `win` is the host's own: Electron's window, or whatever a service's dialogs read (the file a request names).
 */
function createProjectStore(host) {
  if (!host || typeof host.dataFolder !== 'function') throw new TypeError('A project store needs its data folder (dataFolder).');
  if (typeof host.trashItem !== 'function') throw new TypeError('A project store needs a Recycle Bin (trashItem): a project is never deleted outright.');
  const projectsDir = () => path.join(host.dataFolder(), 'projects');
  const documentsFolder = () => (typeof host.documentsFolder === 'function' ? host.documentsFolder() : os.homedir());
  const showSaveDialog = (win, options) => (typeof host.showSaveDialog === 'function' ? host.showSaveDialog(win, options) : Promise.resolve({canceled: true}));
  const showOpenDialog = (win, options) => (typeof host.showOpenDialog === 'function' ? host.showOpenDialog(win, options) : Promise.resolve({canceled: true, filePaths: []}));
  const openPath = (file) => (typeof host.openPath === 'function' ? host.openPath(file) : Promise.resolve('This app opens no documents here.'));

  /**
   * The guard on two writers: the updatedAt each project had when this store last wrote it for a writer that named
   * itself, and for which. A save naming the updatedAt its page last had (expect) is based on the file when the file
   * still has it, or has the one this store wrote last for that same writer (a save of the page's landed between its
   * read and this one: the save at close, sent while the one before was on its way). Anything else was written by another
   * (the other app, another window) and is not written over.
   */
  /** @type {Map<string, {updatedAt: string, writer: string}>} */
  const written = new Map();
  const based = (id, current, expect, writer) => {
    if (!expect) return true;
    const now = typeof current?.updatedAt === 'string' ? current.updatedAt : '';
    if (now === expect) return true;
    const mine = written.get(id);
    return Boolean(mine && writer && mine.writer === writer && mine.updatedAt === now);
  };
  const changedElsewhere = () =>
    Object.assign(new Error(typeof host.changedElsewhere === 'string' && host.changedElsewhere ? host.changedElsewhere : CHANGED_ELSEWHERE), {code: 'CHANGED_ELSEWHERE'});

  function dirFor(id) {
    if (typeof id !== 'string' || !ID_PATTERN.test(id)) throw new Error('Not a project id.');
    const root = projectsDir();
    const dir = path.join(root, id);
    const relative = path.relative(root, dir);
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('Not a project id.');
    return dir;
  }

  const fileFor = (id) => path.join(dirFor(id), 'project.json');
  const documentsDirFor = (id) => path.join(dirFor(id), 'documents');

  function readDocument(id) {
    return JSON.parse(fs.readFileSync(fileFor(id), 'utf8'));
  }

  // --- operations -------------------------------------------------------------

  /** Every project folder, read or reported as unreadable. Never throws. */
  function list() {
    let entries;
    try {
      entries = fs.readdirSync(projectsDir(), {withFileTypes: true});
    } catch {
      return [];
    }

    const out = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || !ID_PATTERN.test(entry.name)) continue;
      const dir = path.join(projectsDir(), entry.name);
      sweepTmp(dir);
      try {
        out.push({id: entry.name, document: JSON.parse(fs.readFileSync(path.join(dir, 'project.json'), 'utf8'))});
      } catch (error) {
        out.push({
          id: entry.name,
          error: error.code === 'ENOENT' ? 'Its project.json is missing.' : `Its project.json cannot be read: ${error.message}`,
        });
      }
    }
    return out;
  }

  function read(id) {
    return readDocument(id);
  }

  function create(input) {
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const document = {
      format: PROJECT_FORMAT,
      version: PROJECT_VERSION,
      id,
      name: cleanName(input?.name) ?? 'Untitled project',
      createdAt: now,
      updatedAt: now,
      floorplan: cleanFloorplan(input?.floorplan),
      plan: cleanPlan(input?.plan),
      items: cleanItems(input?.items ?? []),
      itemMode: cleanItemMode(input?.itemMode ?? 'domestic'),
      flooring: cleanFlooring(input?.flooring ?? {}),
    };
    // Left out, the reader uses the plan's own.
    if (input?.balustrade !== undefined) document.balustrade = cleanBalustrade(input.balustrade);
    if (input?.surroundings !== undefined) document.surroundings = cleanSurroundings(input.surroundings);
    if (input?.ceilings !== undefined) document.ceilings = cleanCeilings(input.ceilings);
    if (input?.guides !== undefined) document.guides = cleanGuides(input.guides);
    if (input?.editedWalls !== undefined && input.editedWalls !== null) document.editedWalls = cleanEditedWalls(input.editedWalls);
    if (input?.vendorChoice !== undefined) document.vendorChoice = cleanVendorChoice(input.vendorChoice);
    if (input?.kitchen !== undefined) document.kitchen = cleanKitchen(input.kitchen);
    if (input?.doors !== undefined) document.doors = cleanDoors(input.doors);
    if (input?.lamps !== undefined) document.lamps = cleanLamps(input.lamps);
    // Only named here; the files themselves are put in the folder by whoever
    // creates the project with them, the plan documents' import or an import.
    if (input?.documents !== undefined) document.documents = cleanDocuments(input.documents);
    if (typeof input?.migratedFrom === 'string') document.migratedFrom = input.migratedFrom.slice(0, 200);
    // An app's own parts that are not sent as named fields (sentOnCreate: false), as they are.
    Object.assign(document, carriedParts(input?.carried).parts);

    writeAtomic(fileFor(id), document);
    return document;
  }

  /** Where a project's plan document is on disk, or null when it is not one of its own. */
  function documentPath(id, file) {
    const document = readDocument(id);
    const listed = (Array.isArray(document.documents) ? document.documents : []).some((d) => d?.file === file);
    if (!listed || !isSafeDocumentName(file)) return null;
    const target = path.join(documentsDirFor(id), file);
    return fs.existsSync(target) ? target : null;
  }

  /** Opens a project's plan document in the system's PDF viewer. */
  async function openDocument(id, file) {
    const target = documentPath(id, file);
    if (!target) throw new Error('That document is not with this project any more.');
    const failure = await openPath(target);
    if (failure) throw new Error(failure);
  }

  /**
   * Applies a name or content change. Everything else in the file is kept as it
   * is, including fields this build does not know about.
   *
   * `guard` ({expect, writer}, both optional) is the guard on two writers: a
   * save whose writer last had the project at `expect`, and finds the file
   * changed since by another, is refused (code CHANGED_ELSEWHERE) unless it is a
   * rename or the item mode alone, which is written and answered `behind: true`
   * (the page's copy is still the older one, so its next save of the content is
   * refused too). Without an expect the save is taken, as before.
   */
  function update(id, patch, guard) {
    const file = fileFor(id);
    const current = JSON.parse(fs.readFileSync(file, 'utf8'));
    assertWritable(current);
    const expect = named(guard?.expect);
    const writer = named(guard?.writer);
    const onBase = based(id, current, expect, writer);
    if (!onBase && !isLightPatch(patch)) throw changedElsewhere();

    const next = upgrade(current);
    if (patch?.name !== undefined) {
      const name = cleanName(patch.name);
      if (!name) throw new Error('A project needs a name.');
      next.name = name;
    }
    if (patch?.items !== undefined) next.items = cleanItems(patch.items);
    if (patch?.itemMode !== undefined) next.itemMode = cleanItemMode(patch.itemMode);
    if (patch?.flooring !== undefined) next.flooring = cleanFlooring(patch.flooring);
    if (patch?.balustrade !== undefined) next.balustrade = cleanBalustrade(patch.balustrade);
    if (patch?.surroundings !== undefined) next.surroundings = cleanSurroundings(patch.surroundings);
    if (patch?.ceilings !== undefined) next.ceilings = cleanCeilings(patch.ceilings);
    if (patch?.guides !== undefined) next.guides = cleanGuides(patch.guides);
    if (patch?.editedWalls !== undefined) next.editedWalls = cleanEditedWalls(patch.editedWalls);
    if (patch?.vendorChoice !== undefined) next.vendorChoice = cleanVendorChoice(patch.vendorChoice);
    if (patch?.lamps !== undefined) next.lamps = cleanLamps(patch.lamps);
    if (patch?.kitchen !== undefined) {
      const kitchen = kitchenAfter(next.kitchen, patch.kitchen);
      if (kitchen) next.kitchen = kitchen;
    }
    if (patch?.doors !== undefined) {
      const doors = doorsAfter(next.doors, patch.doors);
      if (doors) next.doors = doors;
    }
    // Written by this build, so it now needs at least this build to be read
    // without loss.
    next.version = PROJECT_VERSION;
    next.updatedAt = new Date().toISOString();

    writeAtomic(file, next);
    if (onBase && writer) written.set(id, {updatedAt: next.updatedAt, writer});
    else written.delete(id);
    changed(id);
    return onBase ? {updatedAt: next.updatedAt} : {updatedAt: next.updatedAt, behind: true};
  }

  /** Who wants to know a project was written: the viewer's publishing (viewer/publish.cjs), which republishes it. */
  const listeners = new Set();
  function onChange(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }
  function changed(id) {
    for (const listener of listeners) {
      try {
        listener(id);
      } catch {
        /* a listener's trouble is not the save's */
      }
    }
  }

  /**
   * Replaces the derived plan a project carries, say after the drawing is read
   * again with more in it, keeping everything else. Not on the renderer's
   * bridge: a plan is only ever replaced deliberately, from the main process.
   */
  function replacePlan(id, plan) {
    const file = fileFor(id);
    const current = JSON.parse(fs.readFileSync(file, 'utf8'));
    assertWritable(current);
    if (current.floorplan?.source !== 'generated') throw new Error('Only a project on a derived floor plan carries its plan.');

    const next = {...upgrade(current), plan: cleanPlan(plan), version: PROJECT_VERSION, updatedAt: new Date().toISOString()};
    writeAtomic(file, next);
    written.delete(id);
    changed(id);
    return {updatedAt: next.updatedAt};
  }

  /** Copies the whole folder, so anything stored beside the project travels too. */
  function duplicate(id) {
    const source = dirFor(id);
    const current = JSON.parse(fs.readFileSync(path.join(source, 'project.json'), 'utf8'));
    assertWritable(current);

    const copyId = crypto.randomUUID();
    const target = dirFor(copyId);
    fs.cpSync(source, target, {recursive: true, errorOnExist: true, force: false, filter: (from) => !from.endsWith('.tmp')});

    const now = new Date().toISOString();
    const copy = {
      ...upgrade(current),
      version: PROJECT_VERSION,
      id: copyId,
      name: `${current.name ?? 'Untitled project'} (copy)`.slice(0, MAX_NAME),
      createdAt: now,
      updatedAt: now,
    };
    delete copy.migratedFrom;

    writeAtomic(path.join(target, 'project.json'), copy);
    return copy;
  }

  /** To the Recycle Bin, never deleted outright. */
  async function remove(id) {
    await host.trashItem(dirFor(id));
    written.delete(id);
  }

  /**
   * Writes the project and the images it uses to one file, so it can be moved
   * to another machine or kept as a backup: on its own a project only names its
   * images, and they live in the shared media folder.
   */
  async function exportProject(win, id, {mediaDir}) {
    const document = readDocument(id);

    const result = await showSaveDialog(win, {
      title: 'Export project',
      defaultPath: path.join(documentsFolder(), `${safeFileName(document.name)}${exportSuffix()}`),
      filters: [{name: `${appTitle()} project`, extensions: ['json']}],
    });
    if (result.canceled || !result.filePath) return {canceled: true};

    const media = {};
    const missingMedia = [];
    let total = 0;
    // A placed design's blueprints travel when they have been made; one not made yet is no lost file.
    const optional = optionalMedia(document);

    for (const file of referencedMedia(document)) {
      if (!isSafeMediaName(file) && !optional.has(file)) {
        missingMedia.push(file);
        continue;
      }
      let bytes;
      try {
        bytes = await fs.promises.readFile(path.join(mediaDir, file));
      } catch {
        if (!optional.has(file)) missingMedia.push(file);
        continue;
      }
      if (bytes.length > MAX_MEDIA_BYTES) {
        missingMedia.push(file);
        continue;
      }
      total += bytes.length;
      if (total > MAX_EXPORT_BYTES) {
        throw new Error('The images in this project come to more than 250 MB, too much for one export file.');
      }
      media[file] = {
        mimeType: MIME_BY_EXTENSION[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
        data: bytes.toString('base64'),
      };
    }

    // The plan documents it was derived from travel with it, so it can be
    // derived again wherever it is opened.
    const documents = {};
    const missingDocuments = [];
    for (const entry of Array.isArray(document.documents) ? document.documents : []) {
      const file = entry?.file;
      if (!isSafeDocumentName(file)) {
        missingDocuments.push(String(file));
        continue;
      }
      let bytes;
      try {
        bytes = await fs.promises.readFile(path.join(documentsDirFor(id), file));
      } catch {
        missingDocuments.push(file);
        continue;
      }
      if (bytes.length > MAX_DOCUMENT_BYTES) {
        missingDocuments.push(file);
        continue;
      }
      total += bytes.length;
      if (total > MAX_EXPORT_BYTES) {
        throw new Error('The images and plan documents of this project come to more than 250 MB, too much for one export file.');
      }
      documents[file] = {mimeType: DOCUMENT_MIME[path.extname(file).toLowerCase()] ?? 'application/pdf', data: bytes.toString('base64')};
    }

    const payload = {
      format: EXPORT_FORMAT,
      version: EXPORT_VERSION,
      exportedAt: new Date().toISOString(),
      exportedFrom: 'desktop',
      project: {...upgrade(document), version: Math.max(document.version, PROJECT_VERSION)},
      media,
      missingMedia,
      documents,
      missingDocuments,
    };
    await fs.promises.writeFile(result.filePath, JSON.stringify(payload));
    return {
      canceled: false,
      filePath: result.filePath,
      mediaCount: Object.keys(media).length,
      missingMedia,
      documentCount: Object.keys(documents).length,
      missingDocuments,
    };
  }

  /**
   * Creates the project and puts its plan documents in its folder, or neither:
   * a project naming documents it does not have is taken apart again.
   */
  function createWithDocuments(input, files) {
    const document = create({...input, documents: files.map((f) => f.meta)});
    if (!files.length) return document;
    try {
      const dir = documentsDirFor(document.id);
      fs.mkdirSync(dir, {recursive: true});
      for (const {meta, bytes, from} of files) {
        const target = path.join(dir, meta.file);
        if (bytes) fs.writeFileSync(target, bytes, {flag: 'wx'});
        else fs.copyFileSync(from, target, fs.constants.COPYFILE_EXCL);
      }
    } catch (error) {
      fs.rmSync(dirFor(document.id), {recursive: true, force: true});
      throw new Error(`The plan documents could not be stored with the project: ${error.message}`, {cause: error});
    }
    return document;
  }

  async function importProject(win, {mediaDir}) {
    const result = await showOpenDialog(win, {
      title: 'Import project',
      properties: ['openFile'],
      filters: [{name: `${appTitle()} project`, extensions: ['json']}],
    });
    if (result.canceled || !result.filePaths?.[0]) return {canceled: true};

    const file = result.filePaths[0];
    const {size} = await fs.promises.stat(file);
    if (size > MAX_IMPORT_BYTES) throw new Error('That file is larger than 300 MB, too large to be a project export.');

    let raw;
    try {
      raw = JSON.parse(await fs.promises.readFile(file, 'utf8'));
    } catch {
      throw new Error(notAProject());
    }

    const {project: given, media, documents} = unwrapImport(raw);
    const project = upgrade(given);
    // Checked before any image is written, so a project that cannot be created
    // leaves nothing behind.
    const floorplan = cleanFloorplan(project.floorplan);
    const items = cleanItems(project.items);
    const itemMode = cleanItemMode(project.itemMode);
    const flooring = cleanFlooring(
      project.flooring && typeof project.flooring === 'object' && !Array.isArray(project.flooring) ? project.flooring : {},
    );

    const counts = {mediaWritten: 0, mediaReused: 0, mediaRenamed: 0, mediaSkipped: 0};
    const names = new Map();
    // A placed design's blueprints come with it, under the names its pieces give them and no others.
    const blueprints = optionalMedia({items});

    for (const [name, entry] of Object.entries(media)) {
      const blueprint = blueprints.has(name);
      if ((!isSafeMediaName(name) && !blueprint) || typeof entry?.data !== 'string') {
        counts.mediaSkipped++;
        continue;
      }
      const bytes = Buffer.from(entry.data, 'base64');
      if (bytes.length === 0 || bytes.length > MAX_MEDIA_BYTES) {
        counts.mediaSkipped++;
        continue;
      }
      const placed = placeMedia(mediaDir, name, bytes, {keep: blueprint});
      names.set(name, placed.name);
      if (placed.outcome === 'written') counts.mediaWritten++;
      else if (placed.outcome === 'reused') counts.mediaReused++;
      else counts.mediaRenamed++;
    }

    // Point each record at where its image actually landed; a name that could
    // reach outside the media folder is dropped rather than trusted.
    const relink = (record) => {
      if (!record || typeof record !== 'object' || typeof record.imageFile !== 'string') return record;
      if (!isSafeMediaName(record.imageFile)) return {...record, imageFile: null};
      return names.has(record.imageFile) ? {...record, imageFile: names.get(record.imageFile)} : record;
    };
    /** A file named inside a record: kept where it landed, dropped when it is not safe. */
    const landed = (file) => (typeof file === 'string' && isSafeMediaName(file) ? names.get(file) ?? file : null);
    // An item's photo, and what was made from it: its cut-out and its 3D model.
    const relinkItem = (item) => {
      const next = relink(item);
      if (!next || typeof next !== 'object') return next;
      const appearance =
        next.appearance && typeof next.appearance === 'object'
          ? {...next.appearance, source: names.get(next.appearance.source) ?? next.appearance.source, cutoutFile: landed(next.appearance.cutoutFile)}
          : next.appearance;
      const model =
        next.model && typeof next.model === 'object'
          ? landed(next.model.file)
            ? {...next.model, file: landed(next.model.file), source: names.get(next.model.source) ?? next.model.source}
            : null
          : next.model;
      return {...next, ...(appearance !== undefined ? {appearance} : {}), ...(model !== undefined ? {model} : {})};
    };

    // A balustrade this version cannot read is dropped for the plan's own
    // rather than refusing the whole project over it.
    let balustrade;
    try {
      balustrade = project.balustrade === undefined ? undefined : cleanBalustrade(project.balustrade);
    } catch {
      balustrade = undefined;
    }
    let surroundings;
    try {
      surroundings = project.surroundings === undefined ? undefined : cleanSurroundings(project.surroundings);
    } catch {
      surroundings = undefined;
    }
    let ceilings;
    try {
      ceilings = project.ceilings === undefined ? undefined : cleanCeilings(project.ceilings);
    } catch {
      ceilings = undefined;
    }
    let guides;
    try {
      guides = project.guides === undefined ? undefined : cleanGuides(project.guides);
    } catch {
      guides = undefined;
    }
    let editedWalls;
    try {
      editedWalls = project.editedWalls === undefined ? undefined : cleanEditedWalls(project.editedWalls);
    } catch {
      editedWalls = undefined;
    }
    // Its kitchen designs come with it, their pictures where they landed.
    let kitchen;
    try {
      kitchen = project.kitchen === undefined ? undefined : cleanKitchen(project.kitchen, (file) => names.get(file) ?? file);
    } catch {
      kitchen = undefined;
    }
    // Its doors come with it, their pictures and models where they landed.
    let doors;
    try {
      doors = project.doors === undefined ? undefined : cleanDoors(project.doors, (file) => names.get(file) ?? file);
    } catch {
      doors = undefined;
    }
    // Its lamp switches and saved scenes (their doors, date and sky) come with it.
    let lamps;
    try {
      lamps = project.lamps === undefined ? undefined : cleanLamps(project.lamps);
    } catch {
      lamps = undefined;
    }

    // An app's own parts (its switches, say) come with it as they were written.
    const own = carriedParts(project);
    counts.partsSkipped = own.skipped.length;

    // The plan's derivation pictures land where their files did, too.
    const plan =
      project.plan && typeof project.plan === 'object' && planStages(project.plan).length
        ? {...project.plan, source: {...project.plan.source, stages: planStages(project.plan).map(relink)}}
        : project.plan;

    // Its plan documents: each as listed, with exactly the bytes it was listed
    // with. One that does not match is left out, and the list says so no more.
    let listed;
    try {
      listed = project.documents === undefined ? [] : cleanDocuments(project.documents);
    } catch {
      listed = [];
    }
    const files = [];
    for (const meta of listed) {
      const entry = documents[meta.file];
      if (!entry || typeof entry.data !== 'string') continue;
      const bytes = Buffer.from(entry.data, 'base64');
      if (bytes.length !== meta.bytes || sha256(bytes) !== meta.sha256) continue;
      files.push({meta, bytes});
    }
    counts.documents = files.length;
    counts.documentsSkipped = listed.length - files.length;

    const document = createWithDocuments(
      {
        name: project.name,
        floorplan,
        plan,
        items: items.map(relinkItem),
        itemMode,
        flooring: Object.fromEntries(Object.entries(flooring).map(([roomId, entry]) => [roomId, relink(entry)])),
        balustrade,
        surroundings,
        ceilings,
        guides,
        editedWalls,
        kitchen,
        doors,
        lamps,
        carried: own.parts,
        // The vendors are this computer's: an imported project searches all of its kind's, by the price it chose.
        ...(project.vendorChoice && typeof project.vendorChoice === 'object' ? {vendorChoice: {ids: null, basis: cleanVendorChoice(project.vendorChoice).basis}} : {}),
      },
      files,
    );

    return {canceled: false, document, ...counts};
  }

  return {
    ...helpers,
    list,
    read,
    create,
    update,
    replacePlan,
    duplicate,
    remove,
    exportProject,
    importProject,
    // For the plan documents' import, in the main process only.
    createWithDocuments,
    documentPath,
    openDocument,
    // Where a project's file is, for the wishlist feed, which reads it as it is on disk.
    projectFile: fileFor,
    // Its folder, for the plan kept as it was derived (planDocuments.cjs).
    projectDir: dirFor,
    onChange,
  };
}

/** What needs no host: the format's own rules, its cleaning and its atomic writes, on every store too. */
const helpers = {
  placeMedia,
  cleanPlan,
  // For putting kitchen designs into a project's file with the app closed (scripts/install-kitchen-designs.mjs).
  cleanKitchen,
  // For putting door types into a project's file with the app closed (scripts/install-door-types.mjs).
  cleanDoors,
  carriedParts,
  doorsAfter,
  assertWritable,
  isSafeMediaName,
  // What an export carries, and which of it may be absent (a spec holds them to the page's src/projects/format.ts).
  referencedMedia,
  optionalMedia,
  designBlueprintNames,
  sha256,
  // For the site projects (electron/sites.cjs), written the same way.
  writeAtomic,
  sweepTmp,
};

// --- the process's store ---------------------------------------------------------

/** The store a host without Electron gave for this process (provideProjectStore), or null. */
let provided = null;

/**
 * Gives this process's project store: what every require of electron/projects.cjs gets from then on, in place of the
 * desktop app's store over Electron (planDocuments.cjs, projectRenders.cjs, the MCP server and the app's own files
 * all reach the projects through projects.cjs). Given before the first require of projects.cjs: one made before keeps
 * the store it had. A second call replaces the first; null takes it away. Returns the store given.
 */
function provideProjectStore(store) {
  if (store !== null && (!store || typeof store.update !== 'function' || typeof store.read !== 'function')) {
    throw new TypeError('A project store is one createProjectStore made.');
  }
  provided = store;
  return store;
}

/** The store a host gave for this process, or null. */
const providedProjectStore = () => provided;

module.exports = {
  createProjectStore,
  provideProjectStore,
  providedProjectStore,
  CHANGED_ELSEWHERE,
  isLightPatch,
  ...helpers,
};
