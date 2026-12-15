/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * How much direct sun a spot on the terrace gets, from where the sun is over
 * the year and what stands between it and the spot.
 *
 * The sun is followed through a day in ten-minute steps, at the flat's
 * latitude, with the plan turned to the compass by its north arrow. A step
 * counts when the sun is up and nothing in the plan is in the way:
 *
 * - The flat's walls, and the closing walls of the terrace, block it at any
 *   height: the building goes on above the flat.
 * - The terrace edge blocks it below the top of a solid wall. Glass lets it
 *   through, nearly all of it, and a bar railing most of it.
 *
 * What the plan cannot know is left out and said so: the buildings across
 * the street, trees, a balcony above. The hours are for a clear day; the
 * climate's sunshine, where known, turns them into a likely day.
 */

import {APARTMENT_DATA} from './floorplanData';
import {closingWalls} from './closingWalls';
import {ParapetSegment, parapetSegments} from './terrace';
import {Point2D} from '../types/floorplan';
import {ClimateSummary, SunNeed} from '../types/climate';
import {Balustrade} from '../types/terrace';

export interface Exposure {
  /** Hours of direct sun on a clear 21 June, 20 March (and September) and 21 December. */
  summer: number;
  equinox: number;
  winter: number;
  /** A clear day's hours, May to August, on average: the growing season's. */
  season: number;
  /** Of a clear summer day's hours, those after 13:00 sun time: the hot ones. */
  afternoon: number;
  /** A likely summer day's hours, the season's thinned by the clouds the climate has; null without it. */
  likely: number | null;
  /** The light it counts as, as a plant label puts it. */
  light: SunNeed;
  /** The compass point the open side nearest it faces, e.g. "south-west"; null when the terrace has no edge. */
  facing: string | null;
  /** Whether the sun reaching it comes through the glass panels. */
  throughGlass: boolean;
  /** What was taken for granted, in words. */
  assumed: string[];
}

export interface ExposureOptions {
  lat: number;
  lng: number;
  /** Height of what is lit above the terrace floor: the plant's middle. */
  height: number;
  /** Stands on top of the terrace edge, above it. */
  onParapet: boolean;
  balustrade: Balustrade;
  climate?: ClimateSummary | null;
}

const STEP_MINUTES = 10;
/** Below this the sun is in the haze and behind the next roofs. */
const LOW_SUN = 4;
/** How far a wall is looked for along the way to the sun, in metres. */
const REACH = 40;
/** What glass and a bar railing let through of the direct sun. */
const THROUGH = {glass: 0.9, bars: 0.8} as const;

const DEG = Math.PI / 180;
const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

/** The compass bearing the top of the plan faces; 0 when the drawing had no north arrow. */
export function planNorth(): {bearing: number; known: boolean} {
  const bearing = APARTMENT_DATA.source?.northBearing;
  return typeof bearing === 'number' && Number.isFinite(bearing) ? {bearing, known: true} : {bearing: 0, known: false};
}

/** A compass bearing as a direction on the plan: x to the right, y down the page. */
function onPlan(bearing: number, north: number): Point2D {
  const angle = (bearing - north) * DEG;
  return {x: Math.sin(angle), y: -Math.cos(angle)};
}

/** The sixteen points, for which way a pot looks out: a terrace side at 289° is west-north-west, not west. */
const COMPASS_16 = [
  'north', 'north-north-east', 'north-east', 'east-north-east', 'east', 'east-south-east', 'south-east', 'south-south-east',
  'south', 'south-south-west', 'south-west', 'west-south-west', 'west', 'west-north-west', 'north-west', 'north-north-west',
];

/** A direction on the plan as a compass point, of eight or of sixteen. */
export function compassOf(direction: Point2D, north = planNorth().bearing, points: 8 | 16 = 8): string {
  const bearing = (((Math.atan2(direction.x, -direction.y) / DEG + north) % 360) + 360) % 360;
  return points === 16 ? COMPASS_16[Math.round(bearing / 22.5) % 16] : COMPASS[Math.round(bearing / 45) % 8];
}

/** How close two ends of the terrace edge must be to be joined. */
const JOINED = 0.35;
/** Shorter than this, a stretch with a free end is an end piece. */
const END_PIECE = 2;

/**
 * The stretches of the terrace edge a pot looks out over: its sides. A short
 * stretch joined to the edge at one end only, its other end at the building,
 * closes a side off rather than being one, so a pot near it still looks out
 * over the side it stands along.
 */
export function openSides(edge: ParapetSegment[]): ParapetSegment[] {
  const ends = edge.flatMap((segment) => [segment.start, segment.end].map((point) => ({id: segment.id, point})));
  const joined = (id: string, point: Point2D) => ends.some((end) => end.id !== id && Math.hypot(end.point.x - point.x, end.point.y - point.y) <= JOINED);
  const sides = edge.filter((segment) => segment.length >= END_PIECE || (joined(segment.id, segment.start) && joined(segment.id, segment.end)));
  return sides.length ? sides : edge;
}

/** Which way a spot looks out: the nearest side of the terrace, facing out, to sixteen points; null without an edge. */
export function openTo(point: Point2D, edge: ParapetSegment[], north = planNorth().bearing): string | null {
  let facing: string | null = null;
  let nearest = Infinity;
  for (const segment of openSides(edge)) {
    const t = Math.max(0, Math.min(1, ((point.x - segment.start.x) * segment.direction.x + (point.y - segment.start.y) * segment.direction.y) / segment.length));
    const distance = Math.hypot(point.x - (segment.start.x + segment.direction.x * segment.length * t), point.y - (segment.start.y + segment.direction.y * segment.length * t));
    if (distance < nearest) {
      nearest = distance;
      facing = compassOf({x: -segment.inward.x, y: -segment.inward.y}, north, 16);
    }
  }
  return facing;
}

/**
 * The sun's place in the sky at a moment, as a compass bearing and a height
 * in degrees, and its hour angle (negative in the morning). The usual
 * low-precision formulas, good to a fraction of a degree.
 */
export function sunAt(time: number, lat: number, lng: number): {azimuth: number; elevation: number; hourAngle: number} {
  const d = time / 86_400_000 - 10957.5;
  const g = (357.529 + 0.98560028 * d) * DEG;
  const q = 280.459 + 0.98564736 * d;
  const longitude = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * DEG;
  const tilt = (23.439 - 0.00000036 * d) * DEG;
  const ascension = Math.atan2(Math.cos(tilt) * Math.sin(longitude), Math.cos(longitude));
  const declination = Math.asin(Math.sin(tilt) * Math.sin(longitude));
  const sidereal = (18.697374558 + 24.06570982441908 * d) * 15;
  const hour = ((((sidereal + lng) * DEG - ascension) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI) - Math.PI;
  const phi = lat * DEG;
  const elevation = Math.asin(Math.sin(phi) * Math.sin(declination) + Math.cos(phi) * Math.cos(declination) * Math.cos(hour));
  const azimuth = Math.atan2(Math.sin(hour), Math.cos(hour) * Math.sin(phi) - Math.tan(declination) * Math.cos(phi)) + Math.PI;
  return {azimuth: azimuth / DEG, elevation: elevation / DEG, hourAngle: hour / DEG};
}

/** Where along a ray from `from` it crosses segment a–b, as a distance, or null. */
function crossing(from: Point2D, direction: Point2D, a: Point2D, b: Point2D): number | null {
  const ex = b.x - a.x;
  const ey = b.y - a.y;
  const denominator = direction.x * ey - direction.y * ex;
  if (Math.abs(denominator) < 1e-9) return null;
  const wx = a.x - from.x;
  const wy = a.y - from.y;
  const t = (wx * ey - wy * ex) / denominator;
  const u = (wx * direction.y - wy * direction.x) / denominator;
  return t > 1e-3 && t <= REACH && u >= 0 && u <= 1 ? t : null;
}

interface Blockers {
  walls: {a: Point2D; b: Point2D}[];
  edge: {a: Point2D; b: Point2D}[];
}

let blockers: {plan: unknown; value: Blockers} | null = null;

function blockersOf(): Blockers {
  if (blockers?.plan === APARTMENT_DATA) return blockers.value;
  const walls = [
    ...APARTMENT_DATA.walls.filter((wall) => wall.type !== 'balcony_parapet').map((wall) => ({a: wall.start, b: wall.end})),
    ...closingWalls().map((wall) => ({a: wall.start, b: wall.end})),
  ];
  const edge = parapetSegments().map((segment) => ({a: segment.start, b: segment.end}));
  blockers = {plan: APARTMENT_DATA, value: {walls, edge}};
  return blockers.value;
}

/** How much of the sun along `direction`, at `elevation` degrees, reaches the spot: 0 to 1, and whether through glass. */
function reaching(point: Point2D, direction: Point2D, elevation: number, options: ExposureOptions): {share: number; glass: boolean} {
  const {walls, edge} = blockersOf();
  for (const wall of walls) if (crossing(point, direction, wall.a, wall.b) !== null) return {share: 0, glass: false};
  if (options.onParapet) return {share: 1, glass: false};

  const {balustrade} = options;
  const rise = Math.tan(elevation * DEG);
  let share = 1;
  let glass = false;
  for (const stretch of edge) {
    const distance = crossing(point, direction, stretch.a, stretch.b);
    if (distance === null) continue;
    // How high the ray is when it passes over the edge.
    const at = options.height + rise * distance;
    const solid = balustrade.kind === 'solid' || balustrade.kind === 'solidRailing' ? balustrade.height : 0;
    if (at < solid) return {share: 0, glass: false};
    const top = balustrade.kind === 'solidRailing' ? balustrade.height + balustrade.railingHeight : balustrade.height;
    if (at < top) {
      if (balustrade.kind === 'glass') {
        share *= THROUGH.glass;
        glass = true;
      } else {
        share *= THROUGH.bars;
      }
    }
  }
  return {share, glass};
}

/** Hours of direct sun on one clear day, and those after 13:00 sun time, and the day's length. */
function day(point: Point2D, date: Date, options: ExposureOptions, north: number) {
  // From about midnight, sun time, for a whole day.
  const start = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) - (options.lng / 15) * 3_600_000;
  let lit = 0;
  let afternoon = 0;
  let length = 0;
  let glass = 0;
  for (let minute = 0; minute < 24 * 60; minute += STEP_MINUTES) {
    const sun = sunAt(start + minute * 60_000, options.lat, options.lng);
    if (sun.elevation <= 0) continue;
    length += STEP_MINUTES;
    if (sun.elevation < LOW_SUN) continue;
    const {share, glass: behindGlass} = reaching(point, onPlan(sun.azimuth, north), sun.elevation, options);
    lit += share * STEP_MINUTES;
    if (sun.hourAngle > 15) afternoon += share * STEP_MINUTES;
    if (behindGlass) glass += share * STEP_MINUTES;
  }
  return {lit: lit / 60, afternoon: afternoon / 60, length: length / 60, glass: glass / 60};
}

const round1 = (value: number) => Math.round(value * 10) / 10;

/** The sun a spot on the plan gets over the year. */
export function sunExposure(point: Point2D, options: ExposureOptions): Exposure {
  const {bearing: north, known} = planNorth();
  const year = new Date().getUTCFullYear();
  const at = (month: number, date: number) => day(point, new Date(Date.UTC(year, month - 1, date)), options, north);

  const summer = at(6, 21);
  const equinox = at(3, 20);
  const winter = at(12, 21);
  const months = [5, 6, 7, 8].map((month) => ({month, ...at(month, 15)}));
  const season = months.reduce((sum, m) => sum + m.lit, 0) / months.length;

  // Clouds: the share of the sky clear, month by month, over the years.
  let likely: number | null = null;
  const measured = options.climate?.months;
  if (measured?.length) {
    const shares = months.map((m) => {
      const cloud = measured.find((entry) => entry.month === m.month)?.cloudPct;
      return cloud === null || cloud === undefined ? null : Math.max(0, Math.min(1, 1 - cloud / 100));
    });
    if (shares.every((share) => share !== null)) {
      likely = months.reduce((sum, m, i) => sum + m.lit * (shares[i] as number), 0) / months.length;
    }
  }

  const facing = openTo(point, parapetSegments(), north);

  const assumed = ['open sky above (no balcony overhead)', 'nothing across the street or nearby trees casting shade'];
  if (!known) assumed.unshift('the top of the plan faces north: the drawing has no north arrow');

  return {
    summer: round1(summer.lit),
    equinox: round1(equinox.lit),
    winter: round1(winter.lit),
    season: round1(season),
    afternoon: round1(summer.afternoon),
    likely: likely === null ? null : round1(likely),
    light: season >= 6 ? 'full' : season >= 3 ? 'partial' : 'shade',
    facing,
    throughGlass: summer.glass > summer.lit / 3,
    assumed,
  };
}

/** "full sun", "part shade", "shade". */
export function lightLabel(light: SunNeed): string {
  return light === 'full' ? 'full sun' : light === 'partial' ? 'part shade' : 'shade';
}
