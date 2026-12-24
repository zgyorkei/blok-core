/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * BLOK.ITEM-DESIGNER: a designed item's own model. The designer builds it in
 * Blender (electron/blender/design.py) and keeps it in the media folder beside
 * the preview as design-<id>-v<n>.glb and .png; placing the design in a plan
 * sets it on the item as its model, the maker's own, as a product page's model
 * is set on a store item.
 *
 * It is the better model, so nothing made from a photo takes its place: not
 * the model queue (src/data/modelQueue.ts), made for product photos, and not
 * the list of types the views draw as their own shape (DRAWN_TYPES), whose
 * photo-made models come out a blob. The pure rules for that are here; this
 * file imports types only, so that the queue, the views and the render
 * prompts can all use it.
 */

import type {Item, ItemModel} from '../types/items';

/** Who made the model, as the item records it: the same as electron/designer/record.cjs MAKER. */
export const DESIGN_MAKER = 'BLOK.AI designer';

/** A design's version's model and preview in the media folder: the same names as electron/designer/store.cjs mediaNames. */
export function designModelFiles(design: {id: string; version: number}): {glb: string; preview: string} {
  return {glb: `design-${design.id}-v${design.version}.glb`, preview: `design-${design.id}-v${design.version}.png`};
}

/** A design's id as the designer makes it (electron/designer/store.cjs ID, a name and six hex digits): never a path. */
const DESIGN_ID = /^[a-z0-9][a-z0-9-]{0,40}$/;

/**
 * A design's version's blueprints in the media folder, the PDF of its sheets and its CSV cut list: the same names as
 * electron/designer/blueprint.cjs blueprintNames. Null for an id or a version the designer never makes, so that nothing
 * odd is ever named as a file. They are made with a version and on request, so a version may have none yet.
 *
 * Kept in step with designBlueprintNames in electron/projects.cjs, the main process's copy (a spec compares them).
 */
export function designBlueprintFiles(design: {id: unknown; version: unknown} | null | undefined): {pdf: string; csv: string} | null {
  if (!design || typeof design.id !== 'string' || !DESIGN_ID.test(design.id)) return null;
  if (typeof design.version !== 'number' || !Number.isSafeInteger(design.version) || design.version < 1) return null;
  return {pdf: `design-${design.id}-v${design.version}-blueprint.pdf`, csv: `design-${design.id}-v${design.version}-cutlist.csv`};
}

/**
 * The blueprint files a plan's designed pieces name, each once, in the order the pieces come: an export carries them
 * when they are there and does not count them as lost when they are not (they are made on request).
 */
export function designBlueprintMedia(items: readonly Pick<Item, 'design'>[]): string[] {
  const files = new Set<string>();
  for (const item of items) {
    const names = designBlueprintFiles(item.design);
    if (names) files.add(names.pdf).add(names.csv);
  }
  return [...files];
}

/** Whether a piece was placed from a design, so that its model is the design's, built in Blender, and not one made from a photo. */
export function isDesigned(item: Pick<Item, 'design'>): boolean {
  return Boolean(item.design);
}

/** Whether a piece's model is its design's own, the one Blender built: a designed piece whose model has not been removed or replaced. */
export function isDesignModel(item: Pick<Item, 'design' | 'model'>): boolean {
  return Boolean(item.design && item.model && item.model.maker === DESIGN_MAKER);
}

/**
 * The model a designed piece is to have, as placing its design's version gives
 * it, drawn and kept at the quarter turn the piece has; null when it has it
 * already (its design's model of that version, switched on or off), or when
 * it is not a designed piece. For a piece placed before models were looked
 * after, whose model was removed, or was replaced by one made from the preview.
 *
 * @param now when the model is taken back, as the item records its making
 */
export function restoredDesignModel(item: Pick<Item, 'design' | 'model'>, now = new Date().toISOString()): ItemModel | null {
  if (!item.design) return null;
  const files = designModelFiles(item.design);
  const model = item.model;
  if (model && model.maker === DESIGN_MAKER && model.file === files.glb && model.source === files.preview && model.style === 'product') return null;
  return {file: files.glb, source: files.preview, turn: model?.turn ?? 0, use: true, maker: DESIGN_MAKER, createdAt: now, style: 'product'};
}
