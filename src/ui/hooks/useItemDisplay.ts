/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * How the 3D views draw the pieces: as blocks with their product photo on,
 * as the shapes of their types, or as their 3D models. Chosen in the
 * axonometric or the walkthrough, the same for both and for the room
 * visualiser, and kept on this computer between sessions.
 */

import {useCallback, useEffect, useState} from 'react';
import {ItemDisplay} from '../../types/items';

const KEY = 'blok-ai.itemDisplay';
/** Where it was kept as BluePrAInt: read until the choice is made again. */
const OLD_KEY = 'bluepraint.itemDisplay';
/** Every view showing the choice, told when it changes in another. */
const listeners = new Set<(display: ItemDisplay) => void>();

export const ITEM_DISPLAYS: {value: ItemDisplay; label: string; title: string}[] = [
  {value: 'photo', label: 'Photos', title: 'Each piece as a block its size, with its product photo on its front and top'},
  {value: 'shape', label: 'Shapes', title: 'Each piece as the shape of its type, in the colours of its photo'},
  {value: 'model', label: '3D models', title: 'Each piece as its 3D model where it has one, else the shape of its type'},
];

function stored(): ItemDisplay {
  try {
    const value = window.localStorage.getItem(KEY) ?? window.localStorage.getItem(OLD_KEY);
    return value === 'photo' || value === 'shape' || value === 'model' ? value : 'model';
  } catch {
    return 'model';
  }
}

export function useItemDisplay(): [ItemDisplay, (display: ItemDisplay) => void] {
  const [display, setDisplay] = useState<ItemDisplay>(stored);
  useEffect(() => {
    listeners.add(setDisplay);
    return () => {
      listeners.delete(setDisplay);
    };
  }, []);
  const change = useCallback((next: ItemDisplay) => {
    try {
      window.localStorage.setItem(KEY, next);
    } catch {
      // Not kept; this session still has it.
    }
    for (const listener of listeners) listener(next);
  }, []);
  return [display, change];
}
