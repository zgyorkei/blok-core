/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {STARTING_FLOORPLAN, startingPlanCopy} from '../data/startingPlan';
import {FloorPlanModel} from '../types/floorplan';
import {ItemMode} from '../types/items';
import {FloorplanRef, ProjectContent, ProjectDocument, ProjectListEntry} from '../types/project';

/**
 * Where projects are kept: files in the desktop app's data folder, or the
 * browser's storage when the app runs without the desktop shell. Everything
 * returned has been checked; nothing is passed through from storage as is.
 */
export interface ProjectStore {
  readonly kind: 'desktop' | 'browser';
  list(): Promise<ProjectListEntry[]>;
  /** A fresh read; throws a message fit to show if the project cannot be opened. */
  open(id: string): Promise<ProjectDocument>;
  /** Anything the content leaves out starts as the plan has it. */
  create(input: CreateProjectInput): Promise<ProjectDocument>;
  rename(id: string, name: string): Promise<void>;
  /** Makes it a domestic or an industrial project: which item lists and functions it has. */
  setItemMode(id: string, mode: ItemMode): Promise<void>;
  save(id: string, content: ProjectContent): Promise<void>;
  /** Blocking save, for the moment the window closes. Throws if it failed. */
  saveSync(id: string, content: ProjectContent): void;
  duplicate(id: string): Promise<void>;
  /** The desktop moves the project to the Recycle Bin; the browser deletes it. */
  remove(id: string): Promise<void>;
  exportToFile(id: string): Promise<{saved: boolean; missingMedia: number}>;
  /** The imported project, or null if the user cancelled the file picker. */
  importFromFile(): Promise<ProjectDocument | null>;
  /**
   * Opens one of the plan documents a project was derived from (its own app on the desktop, a tab in a browser), where
   * the store's bridge can; absent where it cannot, and then no Open button is offered.
   */
  openDocument?(id: string, file: string): Promise<void>;
}

/**
 * A new project: its name and content, and the plan it is drawn on. Without
 * one it starts on the plan the app ships, the sample flat.
 */
export interface CreateProjectInput {
  name: string;
  content?: Partial<ProjectContent>;
  migratedFrom?: string;
  floorplan?: FloorplanRef;
  plan?: FloorPlanModel;
}

/** The plan a new project is drawn on: the one given with its reference, or the starting plan. */
export function withPlan(input: CreateProjectInput): {floorplan: FloorplanRef; plan: FloorPlanModel} {
  return input.floorplan && input.plan
    ? {floorplan: input.floorplan, plan: input.plan}
    : {floorplan: STARTING_FLOORPLAN, plan: startingPlanCopy()};
}
