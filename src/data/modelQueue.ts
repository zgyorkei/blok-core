/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Which products a project's 3D models are still to be made for, and how
 * long making them should take. Pure, so it can be checked without the app;
 * src/hooks/useModelQueue.ts makes them, one after another.
 *
 * A model belongs to a product photo: copies of a product, the four doors of
 * a bookcase, share it, so a product is listed once with how many pieces show
 * it. A product needs one when its photo has been read as a product shot and
 * it has no model, or has one made from a photo it no longer shows, or in an
 * earlier style or making, or made from its photo while its product page,
 * which may publish the maker's own model, has not been looked at.
 */

import {formOf, Form} from '../three/itemShapes';
import {Item, ItemModel, MODEL_STYLE, ModelForm} from '../types/items';
import {builtInModelOf} from './brandModels';
import {isDesigned} from './designModel';

export interface ModelProduct {
  /** The product photo in the media folder, which the model belongs to. */
  photo: string;
  /** Its cut-out, which the model is made from. */
  cutout: string;
  /** The first piece showing it: its name, and the size its model is fitted to. */
  name: string;
  width: number;
  depth: number;
  /** What kind of thing it is, for simplifying its model. */
  form: ModelForm;
  /** How many pieces show it. */
  count: number;
  /** Its product page, which may publish the maker's own model; null when it has none. */
  page: string | null;
  /** The model it has now, if any. */
  model: ItemModel | null;
  /**
   * Why it has a model and is still listed: made from an older photo, in an
   * earlier style, by an earlier making of today's (its colours from the
   * reconstruction), or from its photo before its page was looked at for one.
   */
  stale: 'photo' | 'style' | 'outdated' | 'page' | null;
}

const CASES = new Set<Form>(['wardrobe', 'cabinet', 'shelf', 'rack', 'counter']);
// Televisions and speakers are plain boxes: cleaner so than what their outlines allow...
const BOXES = new Set<Form>(['tv', 'speaker']);
// ...but a surround speaker's rounded profile, and a console's curves, are what make it.
const SHAPED_TYPES = new Set<string>(['surroundSpeaker', 'gameConsole']);
const ROUND = new Set<Form>(['pot', 'bowl', 'bin', 'tank']);

/**
 * Which making of models from photos is today's (tools/model-from-photo/outline.py
 * VERSION): one made before, coloured from the reconstruction, is offered for making again.
 */
export const OUTLINE_VERSION = 2;

/** What the model tool is told a piece is: a case is its box and compartments, a round thing is turned. */
export function modelFormOf(item: Item): ModelForm {
  const form = formOf(item.category);
  if (CASES.has(form)) return 'case';
  if (SHAPED_TYPES.has(item.category)) return 'general';
  if (BOXES.has(form)) return 'box';
  return ROUND.has(form) ? 'round' : 'general';
}

/** Whether a model made from the photo is today's making of today's style. */
export function isTodaysOutline(model: ItemModel | null | undefined): boolean {
  return Boolean(model && model.style === MODEL_STYLE && (model.version ?? 1) >= OUTLINE_VERSION);
}

/**
 * A piece's product page, the one it was collected from, if it has one. A
 * catalogue plant's link is the shop listing its price is from, which has no
 * model of it: its model is made from the catalogue's picture.
 */
export function productPage(item: Item): string | null {
  if (item.plant) return null;
  return /^https?:\/\//i.test(item.url ?? '') ? item.url : null;
}

/**
 * Whether a model is the one its photo should have now: the product page's
 * own, kept beside that photo; or made from that photo in today's style and
 * making, once its page has been looked at for one of its own, if it has a page.
 */
export function isCurrentModel(model: ItemModel | null | undefined, photo: string | null | undefined, page: string | null = null): boolean {
  if (!model || !photo || model.source !== photo) return false;
  if (model.style === 'product') return true;
  return isTodaysOutline(model) && (model.pageChecked === true || !page);
}

/** The product a photo shows, from the pieces showing it, whether or not it needs a model; null when none can be made. */
export function productOf(items: Item[], photo: string): ModelProduct | null {
  const showing = items.filter((item) => item.imageFile === photo);
  // A designed piece's model is built in Blender from its design: its preview is no photo to reconstruct a model from.
  if (showing.some(isDesigned)) return null;
  const first = showing.find((item) => item.appearance?.source === photo && item.appearance.kind === 'cutout' && item.appearance.cutoutFile);
  if (!first || !first.appearance?.cutoutFile) return null;
  const model = first.model ?? null;
  const page = productPage(first);
  return {
    photo,
    cutout: first.appearance.cutoutFile,
    name: first.name,
    width: first.dimensions.width,
    depth: first.dimensions.depth,
    form: modelFormOf(first),
    count: showing.length,
    page,
    model,
    stale: !model
      ? null
      : model.source !== photo
        ? 'photo'
        : model.style === 'product'
          ? null
          : model.style !== MODEL_STYLE
            ? 'style'
            : !isTodaysOutline(model)
              ? 'outdated'
              : page && !model.pageChecked
                ? 'page'
                : null,
  };
}

/**
 * Types whose own drawn shape (itemShapes.ts) is better than a model made from
 * a photo can be: a hanging chair's thin steel stand and open weave come out a
 * blob, or not at all. They are not listed to be modelled; one can still be
 * made from its card.
 */
export const DRAWN_TYPES = new Set<string>([
  'hangingChair', 'birdFeeder',
  // Open frames and living things: their photos make blobs.
  'tree', 'lawn', 'trampoline', 'playStructure', 'swingSet', 'bikeRack', 'streetLight', 'vehicleLift', 'bikeRepairStand', 'platformShelter',
]);

/** The products still to be modelled, by name: without a model, or with one that is not current. One drawn by BLOK's built-in model of it needs none. */
export function productsWithoutModel(items: Item[]): ModelProduct[] {
  const modelled = new Set(items.filter((item) => isCurrentModel(item.model, item.imageFile, productPage(item))).map((item) => item.imageFile));
  const photos = new Set(
    items
      .filter((item) => !DRAWN_TYPES.has(item.category) && !isDesigned(item) && !builtInModelOf(item))
      .map((item) => item.imageFile)
      .filter((photo): photo is string => Boolean(photo) && !modelled.has(photo)),
  );
  return [...photos]
    .map((photo) => productOf(items, photo))
    .filter((product): product is ModelProduct => product !== null)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Pieces no model can be made for, and why: no photo, a photo of more than the product, or a photo not read yet. */
export function piecesWithoutModelSource(items: Item[]): {noPhoto: number; scene: number; reading: number} {
  let noPhoto = 0;
  let scene = 0;
  let reading = 0;
  for (const item of items) {
    // A designed piece's model comes from its design, not from a photo.
    if (isDesigned(item)) continue;
    // Nor does one drawn by BLOK's built-in model of it.
    if (builtInModelOf(item)) continue;
    if (!item.imageFile) noPhoto++;
    else if (item.appearance?.source !== item.imageFile) reading++;
    else if (item.appearance.kind === 'scene' || !item.appearance.cutoutFile) scene++;
  }
  return {noPhoto, scene, reading};
}

/** What a model takes on a laptop CPU before this machine has made any: TripoSR at the app's resolution. */
export const DEFAULT_MODEL_SECONDS = 55;
/** What looking at a product page for its own model takes: loading it in the collector's browser, and the file. */
export const PAGE_SECONDS = 15;

/**
 * Seconds a product should take: its page looked at, where it has one, and a
 * model made from its photo unless it already has one to keep should the
 * page have none. Asked for from the photo, the model alone.
 */
export function productSeconds(product: Pick<ModelProduct, 'page' | 'stale'> & {pageChecked?: boolean}, average: number, fromPhoto = false): number {
  if (fromPhoto || !product.page || product.pageChecked) return average;
  return product.stale === 'page' ? PAGE_SECONDS : PAGE_SECONDS + average;
}

/** The time per model, learnt as models are made: mostly the last few, as a machine's load changes. */
export function nextAverage(average: number, seconds: number): number {
  return Math.round((average * 0.6 + seconds * 0.4) * 10) / 10;
}

/**
 * Seconds left for a batch: the model under way, from how long it has taken
 * so far, the ones waiting, and what is left of a first download at the rate
 * it is coming in.
 */
export function secondsLeft(input: {
  waiting: number;
  average: number;
  /** What the ones waiting should take, when known each; else `waiting` times the average. */
  waitingSeconds?: number;
  /** Seconds the model under way has been reconstructing, or null when none is or it is still downloading. */
  elapsed: number | null;
  /** The first download, while it runs. */
  download?: {bytes: number; total: number; bytesPerSecond: number} | null;
}): number | null {
  const {waiting, average, elapsed, download} = input;
  let left = input.waitingSeconds ?? waiting * average;
  if (download) {
    if (!(download.bytesPerSecond > 0) || !(download.total > 0)) return null;
    left += Math.max(0, download.total - download.bytes) / download.bytesPerSecond + average;
  } else if (elapsed !== null) {
    // A model running long is nearly done, not overdue by the average again.
    left += Math.max(average * 0.1, average - elapsed);
  }
  return Math.round(left);
}

/** A duration as people say it: "under a minute", "about 4 min", "about 1 h 10 min". */
export function describeDuration(seconds: number): string {
  if (seconds < 50) return 'under a minute';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `about ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `about ${hours} h${rest ? ` ${rest} min` : ''}`;
}
