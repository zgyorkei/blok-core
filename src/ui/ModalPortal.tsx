/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * BLOK.ITEM-DESIGNER.TRY.FIX2: where a modal dialog is put in the page.
 *
 * `fixed inset-0 z-50` covers the screen only against the layers around it, and a layer inside a stacking context
 * cannot rise above that context's own place. The workspace's side panels are such contexts: an `<aside>` with
 * `z-10` in a flex row is one even without a position (a flex item's z-index counts), so a dialog opened from
 * inside it was at layer 10 of the page, under the plan's pan compass and zoom buttons (z-20) and the top bar
 * (z-20), however high its own number. Raising the number does nothing; putting the dialog at the end of
 * document.body, outside every panel, does. React still treats it as the child of the component that renders it:
 * its state, context and events are the same.
 *
 * A dialog opened from a side panel (the item designer, the product finder) is wrapped in this. A dialog that the
 * workspace itself renders, outside the panels (the 3D models list, the kitchen picker), has no panel around it
 * and needs none.
 */

import React from 'react';
import {createPortal} from 'react-dom';

export const ModalPortal: React.FC<{children: React.ReactNode}> = ({children}) =>
  typeof document === 'undefined' ? null : createPortal(children, document.body);
