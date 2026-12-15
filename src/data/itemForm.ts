/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * What a piece's 3D model shows of its form, said in words for a render
 * prompt. The form is read off the model as it stands in the views, fitted to
 * the piece's measured size, as soon as the model is made or fetched
 * (src/three/modelAnatomy.ts, src/hooks/useModelAnatomy.ts), and stored with
 * it in the project.
 *
 * A prompt read by an image model that has no photograph of the piece, as
 * when it is pasted into a chat, has only its words to go on: "a white
 * shelving unit" could be any of a hundred. The model knows better: twelve
 * open compartments, four across and three high, each 0.33 m square; glass
 * fronts at both ends of a sideboard. Measured on the model, so the words
 * stay as size-accurate as the rest of the prompt. Pure, so it can be checked
 * without a browser.
 */

import {GlassPlace, Item, ModelAnatomy} from '../types/items';
import {isDesignModel} from './designModel';
import {DRAWN_TYPES} from './modelQueue';

/** Which reading of a model's form is today's: one stored by an earlier is read again. */
export const ANATOMY_VERSION = 1;

/**
 * A piece's form as stored with its model, when it was read at the size and
 * turn the piece has now; null otherwise, as for a copy of the product at
 * another size, which is then described without it.
 */
export function currentAnatomy(item: Item): ModelAnatomy | null {
  // A type drawn as its own shape is described as its type, not as a model it is not drawn from.
  if (DRAWN_TYPES.has(item.category) && !isDesignModel(item)) return null;
  const stored = item.model?.use ? item.model.anatomy : undefined;
  if (!stored || stored.version !== ANATOMY_VERSION) return null;
  const {width, depth, height} = item.dimensions;
  const near = (a: number | null | undefined, b: number | null | undefined) => (a == null || b == null ? a == b : Math.abs(a - b) < 0.005);
  return near(stored.width, width) && near(stored.depth, depth) && near(stored.height, height ?? null) && stored.turn === (item.model?.turn ?? 0)
    ? stored.form
    : null;
}

const metres = (value: number) => `${value.toFixed(2)} m`;
/** A clearance under a piece worth giving: below it, what is read is likely a crossbar. */
const MEANINGFUL_CLEARANCE = 0.15;
const NUMBER_WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const count = (n: number) => NUMBER_WORDS[n] ?? String(n);

function compartmentSize(width: number, height: number): string {
  return Math.abs(width - height) <= 0.12 * Math.max(width, height)
    ? `each about ${metres((width + height) / 2)} square`
    : `each about ${metres(width)} wide and ${metres(height)} tall`;
}

function describeCompartments(c: NonNullable<ModelAnatomy['compartments']>): string {
  const where = c.span === 'whole' ? '' : c.span === 'middle' ? ' in the middle' : ` at the ${c.span}`;
  if (c.count === 1) return `an open compartment${where}, ${metres(c.width)} wide and ${metres(c.height)} tall`;
  if (c.across === 1 && c.high === c.count) return `${count(c.count)} open shelves one above another${where}, each about ${metres(c.height)} tall`;
  if (c.high === 1 && c.across === c.count) return `${count(c.count)} open compartments side by side${where}, ${compartmentSize(c.width, c.height)}`;
  if (c.across * c.high === c.count) {
    return `a grid of ${count(c.count)} open compartments${where}, ${count(c.across)} across and ${count(c.high)} high, ${compartmentSize(c.width, c.height)}`;
  }
  return `${count(c.count)} open compartments${where}, ${compartmentSize(c.width, c.height)}`;
}

function describeGlass(places: GlassPlace[]): string {
  if (places.includes('across')) return 'glass across its front';
  const sides = places.filter((place): place is 'left' | 'middle' | 'right' => place === 'left' || place === 'middle' || place === 'right');
  if (sides.length) {
    const said = sides.map((side) => `the ${side}`);
    return `glass-fronted at ${said.length > 1 ? `${said.slice(0, -1).join(', ')} and ${said.at(-1)}` : said[0]}`;
  }
  return places.includes('upper') ? 'with a glass upper panel' : 'with a glass lower panel';
}

/**
 * The form a model shows, in words: its compartments, its glass, its legs;
 * null when it shows nothing worth saying. `noun` is what the piece is called
 * already, so what that says is not said twice.
 */
export function describeForm(anatomy: ModelAnatomy | null | undefined, noun = ''): string | null {
  if (!anatomy) return null;
  const parts: string[] = [];
  if (anatomy.glass?.length && !/glass/i.test(noun)) parts.push(describeGlass(anatomy.glass));
  if (anatomy.compartments) parts.push(describeCompartments(anatomy.compartments));
  // Its underside's height where that is the body's, not a chair's crossbar, a hand's breadth up.
  if (anatomy.legs && !/\blegs?\b/i.test(noun)) {
    parts.push(anatomy.legs.clearance >= MEANINGFUL_CLEARANCE ? `on slender legs, its underside ${metres(anatomy.legs.clearance)} above the floor` : 'on slender legs');
  }
  return parts.length ? parts.join('; ') : null;
}
