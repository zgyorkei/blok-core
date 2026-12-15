/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Reads what each product's 3D model shows of its form
 * (blok-core/src/three/modelAnatomy.ts) as soon as the model is made or fetched, and
 * stores it with the model on every piece showing that product, for the
 * render prompts to describe the pieces by (blok-core/src/data/itemForm.ts). A model
 * stored without it, made before there was a reading, or one whose piece has
 * been resized or turned since, is read the same way, in the background, one
 * at a time. As the photos are (src/hooks/useProductAppearance.ts).
 *
 * Desktop only, where the models are.
 */

import {useEffect, useMemo, useRef} from 'react';
import {ANATOMY_VERSION, currentAnatomy} from '../../data/itemForm';
import {modelAnatomy} from '../../three/modelAnatomy';
import {usesModel} from '../../three/itemObject';
import {Item} from '../../types/items';
import {UseItemsResult} from './useItems';

/**
 * The products whose models are still to be read, each by the first piece
 * showing it with the model in use: copies share one model, and one reading,
 * at that piece's size.
 */
function modelsToRead(items: Item[]): Item[] {
  const firsts = new Map<string, Item>();
  for (const item of items) {
    if (item.imageFile && usesModel(item) && !firsts.has(item.imageFile)) firsts.set(item.imageFile, item);
  }
  return [...firsts.values()].filter((item) => !currentAnatomy(item));
}

/** Lets the page breathe between models. */
const breathe = () => new Promise((resolve) => setTimeout(resolve, 50));

export function useModelAnatomy(items: Item[], applyToPhoto: UseItemsResult['applyToPhoto']): void {
  const pending = useMemo(() => modelsToRead(items), [items]);
  const key = pending.map((item) => `${item.imageFile}|${item.model!.file}|${item.model!.turn}|${item.dimensions.width}|${item.dimensions.depth}|${item.dimensions.height}`).join('\n');
  // Models that could not be read this session: one is not tried on every render.
  const failed = useRef(new Set<string>());
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const apply = useRef(applyToPhoto);
  apply.current = applyToPhoto;

  useEffect(() => {
    const mediaUrl = typeof window !== 'undefined' ? window.desktop?.items?.mediaUrl : undefined;
    if (!mediaUrl) return undefined;
    const lines = key ? key.split('\n').filter((line) => !failed.current.has(line)) : [];
    if (lines.length === 0) return undefined;

    // Each reading stored changes the list, which starts this again with the rest.
    let cancelled = false;
    (async () => {
      for (const line of lines) {
        if (cancelled) return;
        const item = pending.find((entry) => line.startsWith(`${entry.imageFile}|${entry.model!.file}|`));
        if (!item) continue;
        const form = await modelAnatomy(item, mediaUrl);
        if (cancelled) return;
        // Onto the model it was read from: one made again since is read in its own turn.
        const now = itemsRef.current.find((entry) => entry.id === item.id);
        if (!form || !now?.model || now.model.file !== item.model!.file) {
          if (!form) failed.current.add(line);
          continue;
        }
        const {width, depth, height} = item.dimensions;
        apply.current(item.imageFile!, {
          model: {...now.model, anatomy: {form, width, depth, height: height ?? null, turn: item.model!.turn ?? 0, version: ANATOMY_VERSION}},
        });
        await breathe();
      }
    })();
    return () => {
      cancelled = true;
    };
    // The list as its key says it: a new array of the same items is not new work.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}
