/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Where the built-in models' files are (src/data/brandModels.ts lists what each is). Each is named here in
 * full, so the app's bundler finds it and ships it with the page: in the desktop app, the browser build and
 * the published viewer alike, with no media folder to copy it to. A new brand's files are a line each.
 */

import {BrandModel} from '../data/brandModels';

const FILES: Record<string, string> = {
  'avent-scf293': new URL('./brandModels/avent/scf293.glb', import.meta.url).href,
  'avent-scf291': new URL('./brandModels/avent/scf291.glb', import.meta.url).href,
  'avent-scf284': new URL('./brandModels/avent/scf284.glb', import.meta.url).href,
  'avent-scf355': new URL('./brandModels/avent/scf355.glb', import.meta.url).href,
  'avent-scf358': new URL('./brandModels/avent/scf358.glb', import.meta.url).href,
  'avent-scf359': new URL('./brandModels/avent/scf359.glb', import.meta.url).href,
  'avent-scf883': new URL('./brandModels/avent/scf883.glb', import.meta.url).href,
};

/** The address of a built-in model's file, as the page loads it; undefined for one with no file listed here. */
export function brandModelUrl(model: Pick<BrandModel, 'id'>): string | undefined {
  return FILES[model.id];
}

/** A built-in model's file, for a job that carries its models with it (an app's Blender render). */
export async function brandModelBytes(model: Pick<BrandModel, 'id'>): Promise<Uint8Array> {
  const url = brandModelUrl(model);
  if (!url) throw new Error(`No file for the built-in model ${model.id}.`);
  const answer = await fetch(url);
  if (!answer.ok) throw new Error(`The built-in model ${model.id} could not be read (${answer.status}).`);
  return new Uint8Array(await answer.arrayBuffer());
}
