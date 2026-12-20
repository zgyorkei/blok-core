/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {FloorPlanModel} from '../types/floorplan';
import {ProjectParts} from '../types/project';

/**
 * A part of a project that one app keeps and another does not (a home's fitted
 * kitchen, its doors, its lamps). The app declares its type with a module
 * augmentation of `ProjectParts` (blok-core/types/project) and registers how
 * it is stored here, once at start, before a project is read or made.
 */
export interface ProjectPart<T = unknown> {
  /** Its top-level field in the project document. */
  key: string;
  /** The part as stored, checked; the stand-in when a project from before it has none. */
  revive(raw: unknown): T;
  /** The part of a new project. */
  empty(): T;
  /** Media files it points at (pictures, textures, models), kept with the project. */
  media?(value: T): Iterable<string>;
  /** What a desktop save sends of it; the part as it is when absent. */
  toSave?(value: T | undefined): unknown;
  /** The plan as the part changes it (a fitted kitchen's arranged units); the plan itself when absent. */
  plan?(plan: FloorPlanModel, value: T): FloorPlanModel;
  /** Whether the desktop store sends it when making a project (default true). */
  sentOnCreate?: boolean;
}

const parts = new Map<string, ProjectPart>();

/** Registers a part; a second registration of a key replaces the first. */
export function registerProjectPart<T>(part: ProjectPart<T>): void {
  parts.set(part.key, part);
}

/** The parts registered, in the order they were registered. */
export function projectParts(): ProjectPart[] {
  return [...parts.values()];
}

// The casts to ProjectParts below look needless here, where ProjectParts is
// empty, but an app that augments it with parts of its own (blok.ai's kitchen,
// doors and lamps) needs them: without them its type check fails on these lines.

/** Each registered part of a stored document, revived. */
export function reviveParts(doc: Record<string, unknown>): ProjectParts {
  const out: Record<string, unknown> = {};
  for (const part of parts.values()) out[part.key] = part.revive(doc[part.key]);
  return out as unknown as ProjectParts;
}

/** Each registered part of a new project: the one given, or the part's empty one. */
export function newParts(content?: Partial<ProjectParts>): ProjectParts {
  const given = (content ?? {}) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const part of parts.values()) out[part.key] = given[part.key] ?? part.empty();
  return out as unknown as ProjectParts;
}

/** Each registered part of a source, as it is (absent ones left out). */
export function pickParts(source: Partial<ProjectParts> | undefined): Partial<ProjectParts> {
  const given = (source ?? {}) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const part of parts.values()) if (given[part.key] !== undefined) out[part.key] = given[part.key];
  return out;
}

/** What a desktop store sends of the parts: on create, or on a save. */
export function sentParts(source: Partial<ProjectParts> | undefined, on: 'create' | 'save'): Record<string, unknown> {
  const given = (source ?? {}) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const part of parts.values()) {
    if (on === 'create' && part.sentOnCreate === false) continue;
    out[part.key] = on === 'save' && part.toSave ? part.toSave(given[part.key]) : given[part.key];
  }
  return out;
}

/**
 * The parts a desktop store does not send as named fields when it makes a
 * project (sentOnCreate: false) and the source has, by key: the main process
 * writes each as it is, so a project made from one that has them keeps them.
 */
export function carriedParts(source: Partial<ProjectParts> | undefined): Record<string, unknown> {
  const given = (source ?? {}) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const part of parts.values()) if (part.sentOnCreate === false && given[part.key] !== undefined) out[part.key] = given[part.key];
  return out;
}

/** Media files the registered parts of a document point at. */
export function partsMedia(source: Partial<ProjectParts>): string[] {
  const given = source as Record<string, unknown>;
  const files: string[] = [];
  for (const part of parts.values()) {
    const value = given[part.key];
    if (value !== undefined && part.media) files.push(...part.media(value));
  }
  return files;
}

/** A plan as the registered parts of a document change it, in the order they were registered. */
export function planWithParts(plan: FloorPlanModel, source: Partial<ProjectParts>): FloorPlanModel {
  const given = source as Record<string, unknown>;
  let out = plan;
  for (const part of parts.values()) {
    const value = given[part.key];
    if (value !== undefined && part.plan) out = part.plan(out, value);
  }
  return out;
}
