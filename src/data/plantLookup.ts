/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The plant a piece is, looked up by the id it keeps (`item.plant.id`). The
 * catalogue of plants is an app's own (BLOK.AI's garden): it registers its
 * lookup, and the scene and the render prompts read through it. With none
 * registered a plant is drawn and described as a plain one.
 */

/** What the scene and the prompts read of a catalogue plant. */
export interface PlantSpecies {
  id: string;
  /** Its English name. */
  en: string;
  /** Its habit: 'grass', 'climber', 'shrub', 'tree', 'succulent', ... */
  kind: string;
  /** Its flowers' colours, as the catalogue names them, or null for a plant grown for its leaves. */
  flower: {colours: string[]} | null;
  /** Its picture, a file the app serves; null when it has none. */
  photo: {file: string} | null;
}

type Lookup = (id: string) => PlantSpecies | null;

let lookup: Lookup = () => null;

/** Sets where plants are looked up: the app's catalogue. */
export function registerPlants(find: Lookup): void {
  lookup = find;
}

export function plantById(id: string | null | undefined): PlantSpecies | null {
  return id ? lookup(id) : null;
}

export function plantPhotoUrl(plant: PlantSpecies): string | null {
  return plant.photo ? plant.photo.file : null;
}
