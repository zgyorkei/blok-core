/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Projects in the browser's own storage, for the app running without the
 * desktop shell. One key per project, found by prefix, so there is no index
 * to drift out of step with what is actually stored.
 *
 * Every write happens before the method's first await, so saves land in the
 * order they were made, as they do on the desktop.
 */

import {
  PROJECT_EXPORT_FORMAT,
  PROJECT_FORMAT,
  PROJECT_VERSION,
  ProjectContent,
  ProjectDocument,
} from '../types/project';
import {startingItemMode} from '../app/itemModes';
import {defaultCeilings} from '../data/ceilings';
import {DEFAULT_SURROUNDINGS} from '../data/environments';
import {newParts, pickParts} from './parts';
import {DEFAULT_BALUSTRADE} from '../data/floorplanData';
import {withPlan} from './store';
import {
  cleanProjectName,
  isProjectFormat,
  listEntryFor,
  NEWER_VERSION_MESSAGE,
  NOT_A_PROJECT_MESSAGE,
  optionalMedia,
  parseProjectDocument,
  referencedMedia,
  safeFileName,
  unwrapImport,
} from './format';
import {CreateProjectInput, ProjectStore} from './store';

const PREFIX = 'blok-ai:project:';
// Where the app kept projects as BluePrAInt and as Apartment Planner, newest
// first: copied over once, and left as they were.
const LEGACY_PREFIXES = ['bluepraint:project:', 'apartment-planner:project:'];

function adoptLegacy(): void {
  const keys: {key: string; prefix: string}[] = [];
  for (let index = 0; index < window.localStorage.length; index++) {
    const key = window.localStorage.key(index);
    const prefix = LEGACY_PREFIXES.find((candidate) => key?.startsWith(candidate));
    if (key && prefix) keys.push({key, prefix});
  }
  // The newer name's copy first, so it wins over an older one of the same project.
  keys.sort((a, b) => LEGACY_PREFIXES.indexOf(a.prefix) - LEGACY_PREFIXES.indexOf(b.prefix));
  for (const {key, prefix} of keys) {
    const id = key.slice(prefix.length);
    if (window.localStorage.getItem(PREFIX + id) !== null) continue;
    try {
      window.localStorage.setItem(PREFIX + id, window.localStorage.getItem(key) ?? 'null');
    } catch {
      // Full: the project stays where it was, and is listed once there is room.
    }
  }
}

/** A stored document in this build's shape: the format's own name, and an Apartment Planner project's furniture as its domestic items. */
function upgrade(document: Record<string, unknown>): Record<string, unknown> {
  const {furniture, ...rest} = document;
  return {
    ...rest,
    format: PROJECT_FORMAT,
    items: Array.isArray(rest.items) ? rest.items : Array.isArray(furniture) ? furniture : [],
    itemMode: rest.itemMode === 'industrial' ? 'industrial' : 'domestic',
  };
}

function newId(): string {
  // randomUUID needs a secure context, which a LAN address served by the dev
  // server is not.
  return (
    globalThis.crypto?.randomUUID?.() ??
    'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
    })
  );
}

function readRaw(id: string): Record<string, unknown> {
  const stored = window.localStorage.getItem(PREFIX + id);
  if (stored === null) throw new Error('That project no longer exists.');
  return JSON.parse(stored) as Record<string, unknown>;
}

function write(document: {id: string}): void {
  try {
    window.localStorage.setItem(PREFIX + document.id, JSON.stringify(document));
  } catch (error) {
    if (error instanceof DOMException && error.name === 'QuotaExceededError') {
      throw new Error("The browser's storage for this site is full. Export or delete a project to make room.", {cause: error});
    }
    throw error;
  }
}

function assertWritable(document: Record<string, unknown>): void {
  if (!isProjectFormat(document.format) || typeof document.version !== 'number') {
    throw new Error(NOT_A_PROJECT_MESSAGE);
  }
  if (document.version > PROJECT_VERSION) throw new Error(NEWER_VERSION_MESSAGE);
}

/** Applies a change, keeping every other field of the stored document. */
function update(id: string, patch: Partial<Pick<ProjectDocument, 'name'> & ProjectContent>): void {
  const current = readRaw(id);
  assertWritable(current);
  // A field the patch leaves undefined is left as it was, as on the desktop: a
  // part the page does not hold (an app's switches) must not be written away.
  const given = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined));
  // Written by this build, so marked as needing at least this build to read it.
  const next = {...upgrade(current), ...given, id, version: PROJECT_VERSION, updatedAt: new Date().toISOString()};
  write(next);
}

function create(input: CreateProjectInput): ProjectDocument {
  const now = new Date().toISOString();
  const {floorplan, plan} = withPlan(input);
  // Domestic when nothing says; the one kind an app offers, when it offers one.
  const itemMode = input.content?.itemMode ?? startingItemMode();
  const document: ProjectDocument = {
    format: PROJECT_FORMAT,
    version: PROJECT_VERSION,
    id: newId(),
    name: cleanProjectName(input.name) ?? 'Untitled project',
    createdAt: now,
    updatedAt: now,
    floorplan,
    plan,
    items: input.content?.items ?? [],
    itemMode,
    flooring: input.content?.flooring ?? {},
    balustrade: input.content?.balustrade ?? DEFAULT_BALUSTRADE,
    surroundings: input.content?.surroundings ?? DEFAULT_SURROUNDINGS,
    ceilings: input.content?.ceilings ?? defaultCeilings(plan),
    guides: input.content?.guides ?? [],
    editedWalls: input.content?.editedWalls ?? null,
    vendorChoice: input.content?.vendorChoice ?? {ids: null, basis: itemMode === 'industrial' ? 'net' : 'gross'},
    ...newParts(input.content),
    ...(input.migratedFrom ? {migratedFrom: input.migratedFrom} : {}),
  };
  write(document);
  return document;
}

function download(name: string, body: string): void {
  const url = URL.createObjectURL(new Blob([body], {type: 'application/json'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

/** Opens the file picker; resolves with the chosen file's text, or null if cancelled. */
function pickFile(): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (!file) {
        resolve(null);
        return;
      }
      file.text().then(resolve, reject);
    });
    input.addEventListener('cancel', () => resolve(null));
    // Called synchronously from the click that asked for it, or the browser
    // treats it as an unrequested popup and ignores it.
    input.click();
  });
}

// ProjectStore is asynchronous so the desktop store can reach the disk. These
// methods work on localStorage and have nothing to await; they stay `async` so
// that a failure is a rejected promise, as the interface promises, not a throw.
/* eslint-disable @typescript-eslint/require-await */
export const browserStore: ProjectStore = {
  kind: 'browser',

  async list() {
    adoptLegacy();
    const entries = [];
    for (let index = 0; index < window.localStorage.length; index++) {
      const key = window.localStorage.key(index);
      if (!key?.startsWith(PREFIX)) continue;
      const id = key.slice(PREFIX.length);
      try {
        entries.push(listEntryFor(id, JSON.parse(window.localStorage.getItem(key) ?? 'null')));
      } catch {
        entries.push(listEntryFor(id, null, 'Its stored data cannot be read.'));
      }
    }
    return entries;
  },

  async open(id) {
    const parsed = parseProjectDocument(readRaw(id), id);
    if (!parsed.ok) throw new Error(parsed.message);
    return parsed.document;
  },

  async create(input) {
    return create(input);
  },

  async rename(id, name) {
    const cleaned = cleanProjectName(name);
    if (!cleaned) throw new Error('A project needs a name.');
    update(id, {name: cleaned});
  },

  async setItemMode(id, mode) {
    update(id, {itemMode: mode === 'industrial' ? 'industrial' : 'domestic'});
  },

  async save(id, content) {
    update(id, content);
  },

  saveSync(id, content) {
    update(id, content);
  },

  async duplicate(id) {
    const current = readRaw(id);
    assertWritable(current);
    const now = new Date().toISOString();
    const rest = {...current};
    delete rest.migratedFrom;
    const copy = {
      ...upgrade(rest),
      version: PROJECT_VERSION,
      id: newId(),
      name: `${typeof current.name === 'string' ? current.name : 'Untitled project'} (copy)`.slice(0, 120),
      createdAt: now,
      updatedAt: now,
    };
    write(copy);
  },

  async remove(id) {
    window.localStorage.removeItem(PREFIX + id);
  },

  async exportToFile(id) {
    const raw = readRaw(id);
    const parsed = parseProjectDocument(raw, id);
    // Images are cached only by the desktop app; here the file names are
    // listed so the gap is visible rather than silent. A placed design's
    // blueprints are not: they are made on request, so not having them is no
    // lost file (optionalMedia).
    const optional = parsed.ok ? optionalMedia(parsed.document) : new Set<string>();
    const missingMedia = parsed.ok ? referencedMedia(parsed.document).filter((file) => !optional.has(file)) : [];
    download(
      `${safeFileName(typeof raw.name === 'string' ? raw.name : 'project')}.blokai.json`,
      JSON.stringify({
        format: PROJECT_EXPORT_FORMAT,
        version: 1,
        exportedAt: new Date().toISOString(),
        exportedFrom: 'browser',
        project: {...upgrade(raw), version: Math.max(typeof raw.version === 'number' ? raw.version : 0, PROJECT_VERSION)},
        media: {},
        missingMedia,
      }),
    );
    return {saved: true, missingMedia: missingMedia.length};
  },

  async importFromFile() {
    const picked = await pickFile();
    if (picked === null) return null;

    let raw: unknown;
    try {
      raw = JSON.parse(picked);
    } catch {
      throw new Error(NOT_A_PROJECT_MESSAGE.replace('This is', 'That file is'));
    }
    const parsed = parseProjectDocument(unwrapImport(raw), 'import');
    if (!parsed.ok) throw new Error(parsed.message);

    const {name, items, itemMode, flooring, balustrade, surroundings, ceilings, guides, floorplan, plan} = parsed.document;
    return create({name, content: {items, itemMode, flooring, balustrade, surroundings, ceilings, guides, ...pickParts(parsed.document)}, floorplan, plan});
  },
};
/* eslint-enable @typescript-eslint/require-await */
