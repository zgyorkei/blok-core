/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The floor plan a project is drawn on: one derived from an architect's
 * drawing, which the project stores itself.
 */

import {DEFAULT_BALUSTRADE} from '../data/floorplanData';
import {FloorPlanModel} from '../types/floorplan';
import {FloorplanRef} from '../types/project';
import {Balustrade} from '../types/terrace';
import {revivePlan} from './planModel';

export interface ResolvedFloorplan {
  ref: FloorplanRef;
  label: string;
  model: FloorPlanModel;
  /** The terrace edge as the plan has it, until a project says otherwise. */
  balustrade: Balustrade;
}

/**
 * The plan a project is drawn on, from its document, or null for one this
 * build cannot draw: a damaged plan, or a hand-drawn plan older builds
 * had built in.
 */
export function resolveFloorplan(ref: unknown, document?: unknown): ResolvedFloorplan | null {
  if (!ref || typeof ref !== 'object') return null;
  const {source, id, label} = ref as Record<string, unknown>;
  if (source !== 'generated' || typeof id !== 'string') return null;
  const model = revivePlan((document as Record<string, unknown> | undefined)?.plan);
  if (!model) return null;
  const name = typeof label === 'string' && label ? label : model.apartmentCode;
  return {ref: {source: 'generated', id, label: name}, label: name, model, balustrade: DEFAULT_BALUSTRADE};
}
