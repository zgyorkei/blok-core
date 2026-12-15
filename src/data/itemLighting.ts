/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * What a lamp's product page says about its light (BLOK.LIGHTS.SPECS), kept on the item.
 *
 * The page is read in the desktop app (electron/scraper/lighting.cjs) and handed over as
 * `CollectedProduct.lighting`; here it is checked and shaped for the item, and read back from a stored
 * file with the same checks (a half-written or hand-edited entry costs one field, not the item). A figure
 * the page did not state is not kept at all, and is shown as "not given": it is never guessed.
 */

import type {CollectedLighting, Item, ItemLighting, LightingValue, LightThrow} from '../types/items';
import {isLight} from './itemCategories';

const THROWS: ReadonlySet<string> = new Set<LightThrow>(['down', 'up', 'up-down', 'all-round', 'diffuse']);

/** The numeric fields, with the span a figure may have to be believed (a page's typo is not kept). */
const NUMERIC = {
  lumen: {min: 1, max: 1_000_000},
  kelvin: {min: 1000, max: 20_000},
  watt: {min: 0.01, max: 10_000},
  lightSources: {min: 1, max: 1000},
  beamAngle: {min: 1, max: 360},
} as const;

type NumericField = keyof typeof NUMERIC;

const NUMERIC_FIELDS = Object.keys(NUMERIC) as NumericField[];
const FLAG_FIELDS = ['dimmable', 'smart'] as const;

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** Where a value was read from, as a short readable text; null when there is none. */
function sourceOf(raw: Record<string, unknown>): string | null {
  return typeof raw.source === 'string' && raw.source.trim() ? raw.source.trim().slice(0, 200) : null;
}

function objectOf(raw: unknown): Record<string, unknown> | null {
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
}

function numberValue(raw: unknown, field: NumericField): LightingValue<number> | null {
  const entry = objectOf(raw);
  const source = entry && sourceOf(entry);
  if (!entry || !source || !isNumber(entry.value)) return null;
  const {min, max} = NUMERIC[field];
  if (entry.value < min || entry.value > max) return null;
  const top = isNumber(entry.max) && entry.max > entry.value && entry.max <= max ? entry.max : undefined;
  return {value: entry.value, source, ...(top !== undefined ? {max: top} : {})};
}

function flagValue(raw: unknown): LightingValue<boolean> | null {
  const entry = objectOf(raw);
  const source = entry && sourceOf(entry);
  if (!entry || !source || typeof entry.value !== 'boolean') return null;
  return {value: entry.value, source};
}

function throwValue(raw: unknown): LightingValue<LightThrow> | null {
  const entry = objectOf(raw);
  const source = entry && sourceOf(entry);
  if (!entry || !source || typeof entry.value !== 'string' || !THROWS.has(entry.value)) return null;
  return {value: entry.value as LightThrow, source};
}

/**
 * The lighting data from a stored or freshly read record, keeping each field that is well formed and
 * dropping the rest. Undefined when the record is not an object at all (nothing was ever read); an object
 * with no fields when a page was read and gave nothing.
 */
export function parseLighting(raw: unknown): ItemLighting | undefined {
  const record = objectOf(raw);
  if (!record) return undefined;
  const out: ItemLighting = {};
  for (const field of NUMERIC_FIELDS) {
    const value = numberValue(record[field], field);
    if (value) out[field] = value;
  }
  for (const field of FLAG_FIELDS) {
    const value = flagValue(record[field]);
    if (value) out[field] = value;
  }
  const distribution = throwValue(record.distribution);
  if (distribution) out.distribution = distribution;
  if (typeof record.readAt === 'string' && record.readAt) out.readAt = record.readAt.slice(0, 40);
  return out;
}

/**
 * The lighting data a collected page gave, stamped with when it was read. Undefined when the reading
 * carries no lighting at all (an older reader), so the lamp is read again rather than marked as "read, nothing".
 */
export function lightingFromCollected(collected: CollectedLighting | undefined | null, readAt: string): ItemLighting | undefined {
  const parsed = parseLighting(collected);
  return parsed ? {...parsed, readAt} : undefined;
}

/** The source a value typed in by hand carries (a later step lets the user type them); a re-read leaves it alone. */
export const MANUAL_SOURCE = 'manual';

/**
 * The lighting data after the page was read again: what the page gives now, with any value the user typed
 * in kept as it is. Undefined when the new reading carries no lighting (nothing to put in the place of what
 * is there).
 */
export function rereadLighting(
  existing: ItemLighting | undefined,
  collected: CollectedLighting | undefined | null,
  readAt: string,
): ItemLighting | undefined {
  const fresh = lightingFromCollected(collected, readAt);
  if (!fresh) return undefined;
  if (!existing) return fresh;
  const merged: ItemLighting = {...fresh};
  for (const field of [...NUMERIC_FIELDS, ...FLAG_FIELDS, 'distribution' as const]) {
    const kept = existing[field];
    if (kept && kept.source === MANUAL_SOURCE) (merged as Record<string, unknown>)[field] = kept;
  }
  return merged;
}

/**
 * The items with the lighting data of a page read again set on every light that points at that page, and
 * nothing else on them changed: the size, price, place, model and name are as they were. Every other item,
 * a piece that is not a light and one with another page, is the very same object.
 */
export function withLighting<T extends {url: string; category: Item['category']; lighting?: ItemLighting}>(
  items: readonly T[],
  url: string,
  collected: CollectedLighting | undefined | null,
  readAt: string,
): T[] {
  return items.map((item) => {
    if (item.url !== url || !isLight(item.category)) return item;
    const lighting = rereadLighting(item.lighting, collected, readAt);
    return lighting ? {...item, lighting} : item;
  });
}

/**
 * The page of the next lamp that has never had its page read for lighting data (and was not tried already
 * in this session), or null. A lamp read once, whatever the page gave, has an object and is not read again by itself.
 */
export function nextUnreadLightUrl(
  items: readonly {url: string; category: Item['category']; lighting?: ItemLighting}[],
  tried: ReadonlySet<string>,
): string | null {
  for (const item of items) {
    if (isLight(item.category) && item.lighting === undefined && /^https?:\/\//i.test(item.url) && !tried.has(item.url)) return item.url;
  }
  return null;
}

/** True when a page was read for the lamp and gave at least one value. */
export function hasLightingValues(lighting: ItemLighting | undefined): boolean {
  if (!lighting) return false;
  return [...NUMERIC_FIELDS, ...FLAG_FIELDS, 'distribution' as const].some((field) => lighting[field] !== undefined);
}

export type LightingRowKey = NumericField | (typeof FLAG_FIELDS)[number] | 'distribution';

export interface LightingRow {
  key: LightingRowKey;
  label: string;
  /** The value as shown, or null when the page did not give it ("not given"). */
  text: string | null;
  /** Where the value was read from; null with it. */
  source: string | null;
}

const LABELS: Record<LightingRowKey, string> = {
  lumen: 'Luminous flux',
  kelvin: 'Colour temperature',
  watt: 'Power',
  dimmable: 'Dimmable',
  smart: 'Smart',
  lightSources: 'Light sources',
  distribution: 'Light thrown',
  beamAngle: 'Beam angle',
};

const THROW_TEXT: Record<LightThrow, string> = {
  down: 'Down',
  up: 'Up',
  'up-down': 'Up and down',
  'all-round': 'All round',
  diffuse: 'Diffused',
};

const NUMBER_FORMAT = new Intl.NumberFormat('en', {maximumFractionDigits: 2});

function numberText(value: LightingValue<number>, unit: string): string {
  const base = NUMBER_FORMAT.format(value.value);
  const top = value.max !== undefined ? `${base} to ${NUMBER_FORMAT.format(value.max)}` : base;
  // A degree sign sits against its figure ("36°"), the other units stand apart ("16.5 W").
  if (unit === '°') return `${top}${unit}`;
  return unit ? `${top} ${unit}` : top;
}

const UNIT: Record<NumericField, string> = {lumen: 'lm', kelvin: 'K', watt: 'W', lightSources: '', beamAngle: '°'};

/** Every lighting field of a lamp in a fixed order, each as shown or as "not given" (text null). */
export function lightingRows(lighting: ItemLighting | undefined): LightingRow[] {
  const order: LightingRowKey[] = ['lumen', 'kelvin', 'watt', 'dimmable', 'smart', 'lightSources', 'distribution', 'beamAngle'];
  return order.map((key): LightingRow => {
    const label = LABELS[key];
    const entry = lighting?.[key];
    if (!entry) return {key, label, text: null, source: null};
    if (key === 'dimmable' || key === 'smart') {
      const flag = entry as LightingValue<boolean>;
      return {key, label, text: flag.value ? 'Yes' : 'No', source: flag.source};
    }
    if (key === 'distribution') {
      const thrown = entry as LightingValue<LightThrow>;
      return {key, label, text: THROW_TEXT[thrown.value], source: thrown.source};
    }
    const numeric = entry as LightingValue<number>;
    return {key, label, text: numberText(numeric, UNIT[key]), source: numeric.source};
  });
}
