/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Where the built-in models' files are (src/data/brandModels.ts lists what each is). Each is named here in
 * full, so the app's bundler finds it and ships it with the page: in the desktop app, the browser build and
 * the published viewer alike, with no media folder to copy it to. A new brand's files are a line each.
 */

import {BrandFinish, BrandModel} from '../data/brandModels';

const FILES: Record<string, string> = {
  'avent-scf293': new URL('./brandModels/avent/scf293.glb', import.meta.url).href,
  'avent-scf291': new URL('./brandModels/avent/scf291.glb', import.meta.url).href,
  'avent-scf284': new URL('./brandModels/avent/scf284.glb', import.meta.url).href,
  'avent-scf355': new URL('./brandModels/avent/scf355.glb', import.meta.url).href,
  'avent-scf358': new URL('./brandModels/avent/scf358.glb', import.meta.url).href,
  'avent-scf359': new URL('./brandModels/avent/scf359.glb', import.meta.url).href,
  'avent-scf883': new URL('./brandModels/avent/scf883.glb', import.meta.url).href,
  'nespresso-vertuo-next': new URL('./brandModels/nespresso/vertuo-next.glb', import.meta.url).href,
  'nespresso-vertuo-pop': new URL('./brandModels/nespresso/vertuo-pop.glb', import.meta.url).href,
  'nespresso-vertuo-pop-plus': new URL('./brandModels/nespresso/vertuo-pop-plus.glb', import.meta.url).href,
  'nespresso-vertuo-plus': new URL('./brandModels/nespresso/vertuo-plus.glb', import.meta.url).href,
  'nespresso-vertuo-up': new URL('./brandModels/nespresso/vertuo-up.glb', import.meta.url).href,
  'nespresso-vertuo-lattissima': new URL('./brandModels/nespresso/vertuo-lattissima.glb', import.meta.url).href,
  'nespresso-vertuo-creatista': new URL('./brandModels/nespresso/vertuo-creatista.glb', import.meta.url).href,
  'nespresso-essenza-mini': new URL('./brandModels/nespresso/essenza-mini.glb', import.meta.url).href,
  'nespresso-pixie': new URL('./brandModels/nespresso/pixie.glb', import.meta.url).href,
  'nespresso-citiz': new URL('./brandModels/nespresso/citiz.glb', import.meta.url).href,
  'nespresso-citiz-milk': new URL('./brandModels/nespresso/citiz-milk.glb', import.meta.url).href,
  'nespresso-citiz-platinum': new URL('./brandModels/nespresso/citiz-platinum.glb', import.meta.url).href,
  'nespresso-lattissima-one': new URL('./brandModels/nespresso/lattissima-one.glb', import.meta.url).href,
  'nespresso-gran-lattissima': new URL('./brandModels/nespresso/gran-lattissima.glb', import.meta.url).href,
  'nespresso-creatista-plus': new URL('./brandModels/nespresso/creatista-plus.glb', import.meta.url).href,
  'nespresso-creatista-pro': new URL('./brandModels/nespresso/creatista-pro.glb', import.meta.url).href,
  'nespresso-aeroccino3': new URL('./brandModels/nespresso/aeroccino3.glb', import.meta.url).href,
  'nespresso-aeroccino4': new URL('./brandModels/nespresso/aeroccino4.glb', import.meta.url).href,
};

/** The address of a built-in model's file, as the page loads it; undefined for one with no file listed here. */
export function brandModelUrl(model: Pick<BrandModel, 'id'>): string | undefined {
  return FILES[model.id];
}

/**
 * A built-in model's file, for a job that carries its models with it (an app's Blender render): in the colour the
 * piece is sold in, when a finish is given, as the views draw it.
 */
export async function brandModelBytes(model: Pick<BrandModel, 'id'>, finish?: BrandFinish | null): Promise<Uint8Array> {
  const url = brandModelUrl(model);
  if (!url) throw new Error(`No file for the built-in model ${model.id}.`);
  const answer = await fetch(url);
  if (!answer.ok) throw new Error(`The built-in model ${model.id} could not be read (${answer.status}).`);
  const bytes = new Uint8Array(await answer.arrayBuffer());
  return finish ? withFinish(bytes, finish) : bytes;
}

/** A finish's name as a file name's tail: "Dark Grey" as "dark-grey". */
export const finishTag = (finish: Pick<BrandFinish, 'name'>) => finish.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const linear = (channel: number) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);

/**
 * A GLB with its material named "body" in this finish's colour: its JSON chunk's base colour set (glTF's linear
 * values), the binary chunk as it was. A file with no such material is returned as it is.
 */
export function withFinish(bytes: Uint8Array, finish: Pick<BrandFinish, 'body'>): Uint8Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const jsonLength = view.getUint32(12, true);
  const gltf = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLength))) as {materials?: {name?: string; pbrMetallicRoughness?: {baseColorFactor?: number[]}}[]};
  const body = gltf.materials?.filter((material) => material.name === 'body') ?? [];
  if (!body.length) return bytes;
  const [r, g, b] = [1, 3, 5].map((at) => linear(parseInt(finish.body.slice(at, at + 2), 16) / 255));
  for (const material of body) {
    const pbr = (material.pbrMetallicRoughness ??= {});
    pbr.baseColorFactor = [r, g, b, pbr.baseColorFactor?.[3] ?? 1];
  }
  let json = new TextEncoder().encode(JSON.stringify(gltf));
  // A chunk is padded to four bytes, the JSON one with spaces.
  const padded = Math.ceil(json.length / 4) * 4;
  json = Uint8Array.from({length: padded}, (_, i) => (i < json.length ? json[i] : 0x20));
  const rest = bytes.subarray(20 + jsonLength);
  const out = new Uint8Array(12 + 8 + padded + rest.length);
  const outView = new DataView(out.buffer);
  out.set(bytes.subarray(0, 12));
  outView.setUint32(8, out.length, true);
  outView.setUint32(12, padded, true);
  outView.setUint32(16, 0x4e4f534a, true);
  out.set(json, 20);
  out.set(rest, 20 + padded);
  return out;
}
