/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The items bridge for a view that adds an item from a link (app/itemsBridge): the desktop app's, or in the browser
 * build the web bridge an app set, with what keeps the page from its collector. The web bridge is asked as the view
 * mounts; `check` asks it again, after a read, say.
 */

import {useEffect, useSyncExternalStore} from 'react';
import {
  checkWebItemsBridge,
  itemsBridge,
  itemsBridgeVersion,
  onItemsBridgeChange,
  usingWebItemsBridge,
  webItemsMissing,
  type ItemsBridge,
} from '../../app/itemsBridge';

export interface ItemsBridgeState {
  bridge: ItemsBridge | undefined;
  /** The bridge is the web one: the page is in a browser and reaches a collector service. */
  web: boolean;
  /** What keeps the page from the web bridge's collector, said plainly; null when it is there, not known yet, or on the desktop. */
  missing: string | null;
  /** Asks the web bridge again; nothing on the desktop. */
  check: () => void;
}

const check = () => {
  void checkWebItemsBridge();
};

export function useItemsBridge(): ItemsBridgeState {
  // Re-renders on each change; what is read below is read afresh each time, as the views read window.desktop.
  useSyncExternalStore(onItemsBridgeChange, itemsBridgeVersion, itemsBridgeVersion);
  const web = usingWebItemsBridge();

  useEffect(() => {
    if (web) check();
  }, [web]);

  return {bridge: itemsBridge(), web, missing: webItemsMissing(), check};
}
