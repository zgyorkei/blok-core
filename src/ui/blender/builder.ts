/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {RenderFrame} from '../../data/viewLayout';
import {CeilingHeights} from '../../types/ceilings';
import {RoomFlooring} from '../../types/flooring';
import {Item} from '../../types/items';
import {Surroundings} from '../../types/surroundings';
import {Balustrade} from '../../types/terrace';
import {BlenderCamera} from './camera';

/**
 * What a Blender scene is made from: the plan's own parts here. An app adds
 * its own (a home's built kitchen, doors and lamps) with a module augmentation
 * of this module, `interface BlenderSceneInput {...}`.
 */
export interface BlenderSceneInput {
  items: Item[];
  camera: BlenderCamera;
  frame?: RenderFrame;
  flooring: Record<string, RoomFlooring | null | undefined>;
  balustrade: Balustrade;
  surroundings: Surroundings;
  ceilings: CeilingHeights;
  /** A cutaway: walls cut at this height and no ceilings, as the dollhouse shows the flat. */
  cut?: number;
  /** Each piece's number on the reference sheet, as the prompt numbers it. */
  numbers?: Map<string, number>;
}

/** A scene as Blender's render script reads it, and the shapes it points at. */
export interface BlenderSceneBuilt {
  scene: unknown;
  shapes: {file: string; bytes: Uint8Array}[];
}

export type BlenderSceneBuilder = (input: BlenderSceneInput) => Promise<BlenderSceneBuilt>;

let builder: BlenderSceneBuilder | null = null;

/** Sets how a scene is built for Blender; the app registers it once at start. */
export function registerBlenderScene(build: BlenderSceneBuilder): void {
  builder = build;
}

/** A scene for Blender, by the registered builder. */
export function buildBlenderScene(input: BlenderSceneInput): Promise<BlenderSceneBuilt> {
  if (!builder) return Promise.reject(new Error('No Blender scene builder is registered (registerBlenderScene).'));
  return builder(input);
}
