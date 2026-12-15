/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The environments a project can be set in, each a full 360° panorama.
 *
 * The images are Poly Haven's (CC0, so they ship with the app and need no
 * credit, though they are credited here anyway), downscaled from the
 * originals to 4096 × 2048: sharp enough behind a window, and about 1.5 MB
 * each. They live in public/environments, so they are served as files
 * rather than bundled into the script.
 *
 * Every one was shot at street level in daylight. The 3D views lay the lower
 * half of the panorama onto a ground plane at the flat's height above the
 * street, so the view has depth rather than being a picture pinned to the sky.
 */

import {StreetSide, Surroundings} from '../types/surroundings';
import {DEFAULT_SUNLIGHT, reviveSunlight} from './sunlight';

export interface Environment {
  id: string;
  label: string;
  /** For the render prompts: what is out there, in plain words. */
  description: string;
  /** Poly Haven asset the image comes from. */
  source: {asset: string; title: string; author: string};
}

export const ENVIRONMENTS: Environment[] = [
  {
    id: 'stuttgart_suburbs',
    label: 'Suburban houses',
    description: 'a quiet suburban street of detached houses with gardens, hedges and trees',
    source: {asset: 'stuttgart_suburbs', title: 'Stuttgart Suburbs', author: 'Andreas Mischok'},
  },
  {
    id: 'urban_street_01',
    label: 'Residential street',
    description: 'a tree-lined residential street of brick houses with cars parked along it',
    source: {asset: 'urban_street_01', title: 'Urban Street 01', author: 'Andreas Mischok'},
  },
  {
    id: 'urban_courtyard_02',
    label: 'Apartment blocks',
    description: 'a housing estate of tall apartment blocks around a courtyard with trees',
    source: {asset: 'urban_courtyard_02', title: 'Urban Courtyard 02', author: 'Sergej Majboroda'},
  },
  {
    id: 'quattro_canti',
    label: 'Historic centre',
    description: 'a historic city centre of ornate stone buildings around a square',
    source: {asset: 'quattro_canti', title: 'Quattro Canti', author: 'Andreas Mischok'},
  },
  {
    id: 'canary_wharf',
    label: 'Downtown',
    description: 'a downtown business district of glass high-rise office towers',
    source: {asset: 'canary_wharf', title: 'Canary Wharf', author: 'Andreas Mischok'},
  },
  {
    id: 'german_town_street',
    label: 'Industrial area',
    description: 'an industrial area of warehouses and low factory buildings along a wide road',
    source: {asset: 'german_town_street', title: 'German Town Street', author: 'Alexander Scholten'},
  },
  {
    id: 'charolettenbrunn_park',
    label: 'Park',
    description: 'a green park with open lawns and tall trees',
    source: {asset: 'charolettenbrunn_park', title: 'Charolettenbrunn Park', author: 'Grzegorz Wronkowski'},
  },
  {
    id: 'spree_bank',
    label: 'Riverside',
    description: 'a riverside promenade with city buildings along the water',
    source: {asset: 'spree_bank', title: 'Spree Bank', author: 'Alexander Scholten'},
  },
  {
    id: 'autumn_hilly_field',
    label: 'Countryside',
    description: 'open countryside of fields and low rolling hills',
    source: {asset: 'autumn_hilly_field', title: 'Autumn Hilly Field', author: 'Grzegorz Wronkowski'},
  },
  {
    id: 'simons_town_harbour',
    label: 'Harbour',
    description: 'a harbour with moored boats and hills beyond',
    source: {asset: 'simons_town_harbour', title: "Simon's Town Harbour", author: 'Greg Zaal, Rico Cilliers'},
  },
];

const BY_ID = new Map(ENVIRONMENTS.map((entry) => [entry.id, entry]));

export function environmentById(id: string | null | undefined): Environment | null {
  return (id && BY_ID.get(id)) || null;
}

/**
 * Where an environment's image is served. Relative, so it resolves the same
 * from the dev server and from the desktop app's own scheme.
 */
export function environmentImage(environment: Environment, size: 'full' | 'thumb' = 'full'): string {
  return `environments/${environment.id}${size === 'thumb' ? '-thumb' : ''}.jpg`;
}

/**
 * Floor to floor in a new Budapest block of flats: a 2.60–2.70 m clear
 * ceiling height, a 22 cm monolithic concrete slab and about 15 cm of floor
 * build-up (impact insulation, screed, finish). Recent schemes commonly
 * specify 2.60 m clear; the legal minimum is 2.50 m.
 */
export const DEFAULT_STOREY_HEIGHT = 3.0;
/** The ground floor usually sits a few steps above the street. */
export const DEFAULT_GROUND_RAISE = 0.5;

export const MAX_FLOOR = 40;
export const MIN_STOREY_HEIGHT = 2.5;
export const MAX_STOREY_HEIGHT = 6;
export const MAX_GROUND_RAISE = 6;

/** Nothing outside until one is chosen. The floor is the sample flat's, the fourth. */
export const DEFAULT_SURROUNDINGS: Surroundings = {
  environment: null,
  floor: 4,
  storeyHeight: DEFAULT_STOREY_HEIGHT,
  groundRaise: DEFAULT_GROUND_RAISE,
  heading: 0,
  streetView: false,
  address: '',
  streetSide: 'west',
  streetDistance: 10,
  streetSwap: false,
  sunlight: DEFAULT_SUNLIGHT,
};

export const MAX_ADDRESS_LENGTH = 300;
export const MAX_STREET_DISTANCE = 60;
const STREET_SIDES: StreetSide[] = ['west', 'north', 'east', 'south'];

/** Metres from the street up to the flat's floor. */
export function surroundingsElevation(surroundings: Surroundings): number {
  return Number((surroundings.groundRaise + surroundings.floor * surroundings.storeyHeight).toFixed(2));
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const isNumber = (input: unknown): input is number => typeof input === 'number' && Number.isFinite(input);

/**
 * Stored surroundings, checked; anything unreadable falls back to the default.
 * Projects from before floors were chosen stored a height in metres; that is
 * turned into the nearest floor.
 */
export function reviveSurroundings(raw: unknown): Surroundings {
  if (!raw || typeof raw !== 'object') return DEFAULT_SURROUNDINGS;
  const value = raw as Record<string, unknown>;

  const storeyHeight = isNumber(value.storeyHeight)
    ? Number(clamp(value.storeyHeight, MIN_STOREY_HEIGHT, MAX_STOREY_HEIGHT).toFixed(2))
    : DEFAULT_STOREY_HEIGHT;
  const groundRaise = isNumber(value.groundRaise)
    ? Number(clamp(value.groundRaise, 0, MAX_GROUND_RAISE).toFixed(2))
    : DEFAULT_GROUND_RAISE;
  const floor = isNumber(value.floor)
    ? value.floor
    : isNumber(value.elevation)
      ? (value.elevation - groundRaise) / storeyHeight
      : DEFAULT_SURROUNDINGS.floor;

  return {
    environment: typeof value.environment === 'string' && BY_ID.has(value.environment) ? value.environment : null,
    floor: clamp(Math.round(floor), 0, MAX_FLOOR),
    storeyHeight,
    groundRaise,
    heading: isNumber(value.heading) ? ((Math.round(value.heading) % 360) + 360) % 360 : 0,
    streetView: value.streetView === true,
    address: typeof value.address === 'string' ? value.address.trim().slice(0, MAX_ADDRESS_LENGTH) : '',
    streetSide: STREET_SIDES.includes(value.streetSide as StreetSide)
      ? (value.streetSide as StreetSide)
      : DEFAULT_SURROUNDINGS.streetSide,
    streetDistance: isNumber(value.streetDistance)
      ? Number(clamp(value.streetDistance, 0, MAX_STREET_DISTANCE).toFixed(1))
      : DEFAULT_SURROUNDINGS.streetDistance,
    streetSwap: value.streetSwap === true,
    sunlight: reviveSunlight(value.sunlight),
  };
}

/** Plan angle of each side, clockwise from the top of the plan. */
const SIDE_ANGLE: Record<StreetSide, number> = {north: 0, east: 90, south: 180, west: 270};

/**
 * Which way along the street the camera car drove, as a plan angle (clockwise
 * from the top of the plan), for Street View to run parallel to the chosen
 * side. The car drove with the building on its left, unless swapped: its left
 * points from the street towards the flat.
 */
export function streetRunAngle(side: StreetSide, swap: boolean): number {
  return (SIDE_ANGLE[side] + (swap ? 90 : 270)) % 360;
}

/**
 * Compass bearing the top of the plan faces with Street View laid out along
 * the street: the street's bearing, less the plan angle it was turned to, less
 * any fine turn.
 */
export function streetViewPlanNorth(streetHeading: number, surroundings: Surroundings): number {
  const angle = streetRunAngle(surroundings.streetSide, surroundings.streetSwap) + surroundings.heading;
  return (((streetHeading - angle) % 360) + 360) % 360;
}

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

/** "NE (40°)". */
export function compassLabel(bearing: number): string {
  return `${COMPASS[Math.round(bearing / 45) % 8]} (${Math.round(bearing)}°)`;
}

/** "ground floor", "1st floor", "4th floor"... */
export function floorLabel(floor: number): string {
  if (floor <= 0) return 'ground floor';
  const teen = floor % 100 >= 11 && floor % 100 <= 13;
  const suffix = teen ? 'th' : ['th', 'st', 'nd', 'rd'][floor % 10] ?? 'th';
  return `${floor}${suffix} floor`;
}

/**
 * The surroundings in words, for the prompts: what is out there, and how high
 * up it is seen from. Null when none is set.
 */
export function describeSurroundings(surroundings: Surroundings): string | null {
  const environment = environmentById(surroundings.environment);
  if (!environment) return null;
  const elevation = surroundingsElevation(surroundings);
  const height =
    elevation < 1.5
      ? 'seen from the ground floor, at street level'
      : `seen from the ${floorLabel(surroundings.floor)}, ${Math.round(elevation)} m above the street, ` +
        'so the street is well below and the view reaches out over it';
  return `${environment.description}, ${height}`;
}
