/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The plan a new project starts on: a made-up two-bedroom flat, laid out by
 * scripts/make-sample-plan.mjs rather than derived from anyone's drawing, so
 * the app ships nobody's home. A plan of one's own comes from the architect's
 * documents: see New project from plan documents.
 *
 * Every project carries its own plan; this is only the one a project is
 * given when nothing else is said. A copy goes into each, so improving the
 * shipped one later changes no existing project.
 */

import {revivePlan} from '../projects/planModel';
import {FloorPlanModel} from '../types/floorplan';
import {FloorplanRef} from '../types/project';
import stored from './plans/sample.json';

export const STARTING_FLOORPLAN: FloorplanRef = {source: 'generated', id: 'sample', label: 'Sample flat'};

const plan = revivePlan(stored);
if (!plan) throw new Error('The plan shipped with the app could not be read.');

/** The starting plan, checked as any stored plan is. */
export const STARTING_PLAN: FloorPlanModel = plan;

/** True for the shipped sample, which no drawing stands behind. */
export function isSamplePlan(model: FloorPlanModel): boolean {
  return model.apartmentCode === STARTING_PLAN.apartmentCode && !model.source;
}

/** A fresh copy for a new project to store, so no two share one object. */
export function startingPlanCopy(): FloorPlanModel {
  return structuredClone(STARTING_PLAN);
}
