/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/** What lies outside the flat, as the 3D views and the render prompts show it. */
export interface Surroundings {
  /** One of the bundled environments, or null for none. */
  environment: string | null;
  /**
   * Which floor the flat is on, counted the Hungarian way: 0 is the ground
   * floor (földszint), 1 the first floor above it (1. emelet).
   */
  floor: number;
  /** Floor to floor, in metres: the clear height plus the slab and floor build-up. */
  storeyHeight: number;
  /** How far the ground floor's finished floor sits above the street, in metres. */
  groundRaise: number;
  /** Degrees the environment is turned clockwise, to face the right way. */
  heading: number;
  /**
   * Show Google Street View at `address` in the 3D views instead of the
   * bundled environment. Desktop only. The environment is still what the AI
   * renders use: Google's terms do not allow its imagery to be turned into new
   * images.
   */
  streetView: boolean;
  /** Where the flat is: a street address, or "lat, lng". Empty when not set. */
  address: string;
  /**
   * Which side of the plan the street runs along, as the plan is drawn: west
   * is its left edge. Street View is turned so the street runs parallel to it.
   */
  streetSide: StreetSide;
  /** Metres from that facade out to the middle of the street, where the panorama was taken. */
  streetDistance: number;
  /**
   * Which side of the street the building is on. Off: on the camera car's
   * left as it drove. Nothing in Google's data says, so it is the user's call.
   */
  streetSwap: boolean;
  /** The sunlight the walkthrough, the Blender stills and the AI prompts show. */
  sunlight: Sunlight;
}

export type StreetSide = 'west' | 'north' | 'east' | 'south';

/** How much of the sky is cloud: a clear sky casts hard shadows, an overcast one none. */
export type Sky = 'clear' | 'hazy' | 'overcast';

/**
 * Where the sun stands, and the sky. Set by a day and an hour, when the sun is
 * worked out from the building's address and the plan's north arrow; or by
 * hand, its direction and height. Either way `azimuth` and `elevation` are the
 * sun the views use: a day and an hour write them as they are worked out, so
 * whatever reads them needs no address.
 */
export interface Sunlight {
  mode: 'time' | 'manual';
  /** The day, "MM-DD", in any year. */
  date: string;
  /** The clock time at the building, minutes after midnight. */
  minutes: number;
  /** The compass bearing the sun shines from: 180 is from the south. */
  azimuth: number;
  /** Degrees above the horizon; below 0 the sun has set. */
  elevation: number;
  sky: Sky;
}
