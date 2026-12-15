/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The built-in fixtures the blueprint already knows about — kitchen worktops,
 * the bath, the basin, the WC.
 *
 * These are part of the flat rather than things the user added, so they live
 * in APARTMENT_DATA rather than the item registry. They still have to
 * reach the 3D scenes and the render prompts: without them a kitchen renders
 * as an empty white box, because as far as those are concerned it is one.
 *
 * Note the coordinate convention differs from items: an appliance's
 * `x, y` is the top-left corner of its footprint and `height` is its depth in
 * plan, not its height above the floor.
 */

import {APARTMENT_DATA} from './floorplanData';
import {Appliance, Point2D} from './../types/floorplan';

/** Height above the floor, which the plan does not record. */
const HEIGHT_BY_TYPE: Record<Appliance['type'], number> = {
  sink: 0.9,
  counter: 0.9,
  cooktop: 0.9,
  vanity_sink: 0.85,
  bathtub: 0.55,
  toilet: 1.0,
  washing_machine: 0.85,
  // Floor to top: it hangs on the wall, but a blockout stands it on the floor.
  towel_radiator: 1.2,
  // A fridge behind fronts, as tall as the wall units reach.
  fridge: 2.1,
};

export interface FixtureBox {
  id: string;
  name: string;
  /** Centre of the footprint, to match how items is positioned. */
  centre: Point2D;
  width: number;
  depth: number;
  height: number;
  rotation: number;
  /** The blueprint's own description, which is already brand-free. */
  notes: string | null;
  room: Appliance['room'];
}

export function fixturesForRoom(roomId: string): FixtureBox[] {
  return APARTMENT_DATA.appliances
    .filter((appliance) => appliance.roomId === roomId)
    .map(toBox);
}

export function allFixtures(): FixtureBox[] {
  return APARTMENT_DATA.appliances.map(toBox);
}

function toBox(appliance: Appliance): FixtureBox {
  return {
    id: appliance.id,
    name: appliance.name,
    centre: {x: appliance.x + appliance.width / 2, y: appliance.y + appliance.height / 2},
    width: appliance.width,
    depth: appliance.height,
    height: HEIGHT_BY_TYPE[appliance.type] ?? 0.9,
    rotation: appliance.rotation ?? 0,
    notes: appliance.details?.notes ?? null,
    room: appliance.room,
  };
}

/** A leading run of measurements, which the prompt's scale tail repeats. */
const LEADING_SIZE =
  /^(?:standard\s+)?(?:[\d.]+\s*(?:m|cm|mm)\s*(?:depth|length|width|height|return)?\s*(?:x|×|by)?\s*)+(?:with\s+)?/i;

/**
 * A prompt-ready description. The blueprint's wording is close to what is
 * wanted but not quite: it opens with sizes, carries drawing shorthand in the
 * names, and in one place names a manufacturer. An image model needs none of
 * those, and the brand in particular is the thing these prompts exist to keep
 * out.
 */
export function describeFixture(fixture: FixtureBox): string {
  const name = unbrand(fixture.name.replace(/\s*\([^)]*\)\s*/g, ' ')).trim().toLowerCase();

  // Sizes live in the prompt's scale tail; the notes carry the appearance,
  // which is what the picture needs. The trailing stop goes because this is
  // dropped into the middle of a comma-separated list.
  const notes = fixture.notes
    ? lowerFirst(
        unbrand(fixture.notes.replace(/\s+/g, ' ')).replace(LEADING_SIZE, '').replace(/\.\s*$/, '').trim(),
      )
    : '';

  return `a built-in ${name}${notes ? ` — ${notes}` : ''}`;
}

/**
 * Drops manufacturer names used as a style qualifier, such as a "<Brand>-style
 * carrier". They would defeat the unbranded instruction the prompts carry, and
 * the word they qualify already says what the thing looks like.
 */
function unbrand(text: string): string {
  return text.replace(/\b[A-Z][a-zA-Z]+-style\b/g, 'concealed');
}

/** The notes read as sentences; here they continue one. Acronyms are left. */
function lowerFirst(text: string): string {
  const first = text.split(' ')[0];
  if (!first || first === first.toUpperCase()) return text;
  return text[0].toLowerCase() + text.slice(1);
}
