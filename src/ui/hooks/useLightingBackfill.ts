/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Reads the lighting data (lumen, kelvin, watt, ...) off the product page of every lamp that has none yet:
 * the lamps added before the data was kept. Once by itself for each, one page at a time, and nothing else
 * on the lamp changes (UseItemsResult.recordLighting). A lamp read once has its data, or a note that the page
 * gave none, and is not read again by itself; the item's panel has an action to read it again.
 *
 * The pages are read by the app's own browser (window.desktop.items), or in the web build by the collector
 * service an app set (app/itemsBridge). Without either, the lamps show what they were saved with.
 */

import {useEffect, useRef} from 'react';
import {nextUnreadLightUrl} from '../../data/itemLighting';
import type {Item} from '../../types/items';
import type {UseItemsResult} from './useItems';
import {itemsBridge} from '../../app/itemsBridge';

export function useLightingBackfill(items: Item[], recordLighting: UseItemsResult['recordLighting']): void {
  /** The pages tried in this session, so a page that cannot be read is not asked for again and again. */
  const tried = useRef(new Set<string>());
  const running = useRef(false);
  const stopped = useRef(false);
  const latest = useRef(items);
  latest.current = items;

  useEffect(() => {
    stopped.current = false;
    return () => {
      stopped.current = true;
    };
  }, []);

  useEffect(() => {
    const bridge = itemsBridge();
    if (!bridge || running.current || !nextUnreadLightUrl(items, tried.current)) return;
    running.current = true;
    void (async () => {
      try {
        // The list is looked at afresh each time: reading a page changes it.
        for (let url = nextUnreadLightUrl(latest.current, tried.current); url && !stopped.current; url = nextUnreadLightUrl(latest.current, tried.current)) {
          tried.current.add(url);
          try {
            const collected = await bridge.collect(url, {skipImage: true});
            if (!stopped.current) recordLighting(url, collected.lighting);
          } catch {
            // The page could not be read now; it is tried again next time the project is opened.
          }
        }
      } finally {
        running.current = false;
      }
    })();
  }, [items, recordLighting]);
}
