/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * First run with projects: the workspace that used to live in this page's
 * own storage becomes a project.
 *
 * The installed app and the dev build load the page from different origins,
 * so each has its own old storage. Each is migrated once, into its own
 * project. The old keys are left exactly as they were: if anything goes wrong
 * here, nothing has been lost.
 */

import {startingItemMode} from '../app/itemModes';
import {reviveFlooring} from '../ui/hooks/useFlooring';
import {reviveItems} from '../ui/hooks/useItems';
import {Item} from '../types/items';
import {ProjectStore} from './store';

// The keys the app used before projects, as Apartment Planner, when the items were called furniture.
const LEGACY_ITEMS = 'apartment-planner:furniture:v1';
const LEGACY_FLOORING = 'apartment-planner:flooring:v1';
/** Set once this origin's old storage has been dealt with. */
const MIGRATED_MARKER = 'apartment-planner:migrated-v1';

/** What a migrated project is called. */
const LEGACY_NAME = 'Layout from before projects';
/** A first run with nothing to bring over starts on the shipped plan, named after it. */
const STARTING_NAME = 'Sample flat';

/**
 * The old storage placed items on a flat this build no longer ships, so they
 * are brought over as they stood, onto the sample plan: nothing is lost, and
 * they are there to move.
 */
function ontoStartingPlan(items: Item[]): Item[] {
  return items;
}

function readLegacy(key: string): unknown {
  try {
    const stored = window.localStorage.getItem(key);
    return stored === null ? null : JSON.parse(stored);
  } catch {
    return null;
  }
}

/** The dev build is named as such, so its test data is not mistaken for the real layout. */
function migratedName(): string {
  const devBuild = window.location.protocol.startsWith('http') && Boolean(window.desktop);
  return devBuild ? `${LEGACY_NAME} (dev build)` : LEGACY_NAME;
}

async function run(store: ProjectStore): Promise<void> {
  if (window.localStorage.getItem(MIGRATED_MARKER) !== null) return;

  const items = reviveItems(readLegacy(LEGACY_ITEMS));
  const flooring = reviveFlooring(readLegacy(LEGACY_FLOORING));
  const hasLegacy = items.length > 0 || Object.keys(flooring).length > 0;

  const origin = window.location.origin;
  const entries = await store.list();
  // Chromium writes storage to disk lazily, so the marker can be lost if the
  // app is killed straight after a migration. The project remembers where it
  // came from, which is what stops a second copy.
  const alreadyMigrated = entries.some((entry) => entry.ok && entry.summary.migratedFrom === origin);

  if (hasLegacy && !alreadyMigrated) {
    // The old storage held a home's items: domestic, unless the app offers no such kind.
    await store.create({name: migratedName(), content: {items: ontoStartingPlan(items), itemMode: startingItemMode(), flooring}, migratedFrom: origin});
  } else if (!hasLegacy && entries.length === 0) {
    // A first run with nothing to bring over still starts somewhere.
    await store.create({name: STARTING_NAME, content: {items: [], itemMode: startingItemMode(), flooring: {}}});
  }

  window.localStorage.setItem(
    MIGRATED_MARKER,
    JSON.stringify({at: new Date().toISOString(), origin, pieces: items.length}),
  );
}

let pending: Promise<void> | null = null;

/**
 * Runs once per page load, however often it is called: StrictMode mounts
 * twice in development, and two runs would migrate twice. A failure can be
 * retried.
 */
export function bootstrapProjects(store: ProjectStore): Promise<void> {
  pending ??= run(store).catch((error) => {
    pending = null;
    throw error;
  });
  return pending;
}
