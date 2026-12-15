/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The sunlight the walkthrough, the Blender stills and the AI prompts show:
 * the sun on a day and at an hour at the building's address, or one set by
 * hand, and the sky. The sun's place is worked out as the Garden works it out
 * (sunExposure.ts sunAt), and turned onto the plan by its north arrow.
 *
 * The clock time is the building's: this computer's own time zone, summer
 * time and all, where the building lies in it; else the zone its longitude
 * falls in, without summer time, which is said beside the time.
 */

import {Point2D} from '../types/floorplan';
import {ClimatePlace} from '../types/climate';
import {Sky, Sunlight} from '../types/surroundings';
import {sunAt} from './sunExposure';

/** A spring afternoon, the sun high in the south-west, until the address gives the real one. */
export const DEFAULT_SUNLIGHT: Sunlight = {
  mode: 'time',
  date: '05-15',
  minutes: 15 * 60,
  azimuth: 225,
  elevation: 48,
  sky: 'clear',
};

export const SKIES: Array<{id: Sky; label: string; hint: string}> = [
  {id: 'clear', label: 'Clear', hint: 'A clear sky: the sun casts hard shadows and lays patches of sun through the windows.'},
  {id: 'hazy', label: 'Hazy', hint: 'A hazy sky: the sun is softer and its shadows soft-edged.'},
  {id: 'overcast', label: 'Overcast', hint: 'An overcast sky: soft, even daylight and no direct sun.'},
];

/** Below the horizon by this much, the sky is dark: night. */
export const NIGHT_BELOW = -6;
export const MIN_ELEVATION = -10;
export const MAX_ELEVATION = 90;

const DEG = Math.PI / 180;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS_IN = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const DATE = /^(\d{2})-(\d{2})$/;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const isNumber = (input: unknown): input is number => typeof input === 'number' && Number.isFinite(input);
const bearing = (degrees: number) => ((degrees % 360) + 360) % 360;

/** The month and day of "MM-DD", or null when it is no day of the year. */
export function parseDate(date: string): {month: number; day: number} | null {
  const match = DATE.exec(date);
  if (!match) return null;
  const month = Number(match[1]);
  const day = Number(match[2]);
  return month >= 1 && month <= 12 && day >= 1 && day <= DAYS_IN[month - 1] ? {month, day} : null;
}

/** Stored sunlight, checked; anything unreadable is the default's. */
export function reviveSunlight(raw: unknown): Sunlight {
  if (!raw || typeof raw !== 'object') return DEFAULT_SUNLIGHT;
  const value = raw as Record<string, unknown>;
  return {
    mode: value.mode === 'manual' ? 'manual' : 'time',
    date: typeof value.date === 'string' && parseDate(value.date) ? value.date : DEFAULT_SUNLIGHT.date,
    minutes: isNumber(value.minutes) ? clamp(Math.round(value.minutes), 0, 24 * 60 - 1) : DEFAULT_SUNLIGHT.minutes,
    azimuth: isNumber(value.azimuth) ? Math.round(bearing(value.azimuth) * 10) / 10 : DEFAULT_SUNLIGHT.azimuth,
    elevation: isNumber(value.elevation) ? Math.round(clamp(value.elevation, MIN_ELEVATION, MAX_ELEVATION) * 10) / 10 : DEFAULT_SUNLIGHT.elevation,
    sky: value.sky === 'hazy' || value.sky === 'overcast' ? value.sky : 'clear',
  };
}

// ---- the clock at the building --------------------------------------------------------------

/** This computer's zone, its offset from UTC in hours outside summer time. */
function machineStandardOffset(year: number): number {
  const january = new Date(year, 0, 1).getTimezoneOffset();
  const july = new Date(year, 6, 1).getTimezoneOffset();
  return -Math.max(january, july) / 60;
}

/**
 * The clock at a longitude: this computer's own, where the longitude lies in
 * its zone (within an hour and a half of its middle), else the zone the
 * longitude falls in, without summer time.
 */
export function clockAt(lng: number, year = new Date().getFullYear()): {local: boolean; offset: number} {
  const standard = machineStandardOffset(year);
  return Math.abs(standard - lng / 15) <= 1.5 ? {local: true, offset: standard} : {local: false, offset: Math.round(lng / 15)};
}

/** The moment it is `minutes` after midnight on the day, by the clock at the longitude. */
export function instantAt(date: string, minutes: number, lng: number, year = new Date().getFullYear()): number {
  const day = parseDate(date) ?? parseDate(DEFAULT_SUNLIGHT.date)!;
  const clock = clockAt(lng, year);
  if (clock.local) return new Date(year, day.month - 1, day.day, 0, minutes).getTime();
  return Date.UTC(year, day.month - 1, day.day, 0, minutes) - clock.offset * 3_600_000;
}

/** "UTC+2", the clock's offset on that day, for beside the time. */
export function clockLabel(date: string, lng: number, year = new Date().getFullYear()): string {
  const clock = clockAt(lng, year);
  const day = parseDate(date) ?? parseDate(DEFAULT_SUNLIGHT.date)!;
  const offset = clock.local ? -new Date(year, day.month - 1, day.day, 12).getTimezoneOffset() / 60 : clock.offset;
  const sign = offset < 0 ? '−' : '+';
  const hours = Math.abs(offset);
  const text = `UTC${sign}${Math.floor(hours)}${hours % 1 ? `:${String(Math.round((hours % 1) * 60)).padStart(2, '0')}` : ''}`;
  return clock.local ? text : `${text}, from the longitude`;
}

// ---- the sun ---------------------------------------------------------------------------------

/** The sun at the building on the day and at the hour: its compass bearing and height, to a tenth of a degree. */
export function sunFromTime(date: string, minutes: number, place: Pick<ClimatePlace, 'lat' | 'lng'>, year?: number): {azimuth: number; elevation: number} {
  const sun = sunAt(instantAt(date, minutes, place.lng, year), place.lat, place.lng);
  return {azimuth: Math.round(bearing(sun.azimuth) * 10) / 10, elevation: Math.round(sun.elevation * 10) / 10};
}

/** The sunlight with its sun worked out from its day and hour, when it is set by them and the place is known. */
export function withSunFromTime(sunlight: Sunlight, place: Pick<ClimatePlace, 'lat' | 'lng'> | null): Sunlight {
  if (sunlight.mode !== 'time' || !place) return sunlight;
  const sun = sunFromTime(sunlight.date, sunlight.minutes, place);
  return sun.azimuth === sunlight.azimuth && sun.elevation === sunlight.elevation ? sunlight : {...sunlight, ...sun};
}

/** When the sun rises and sets on the day, in clock minutes; null when it stays up, or down, all day. */
export function sunriseSunset(date: string, place: Pick<ClimatePlace, 'lat' | 'lng'>): {rise: number; set: number} | null {
  const horizon = -0.833;
  let rise: number | null = null;
  let set: number | null = null;
  let before = sunFromTime(date, 0, place).elevation;
  for (let minute = 5; minute < 24 * 60; minute += 5) {
    const now = sunFromTime(date, minute, place).elevation;
    // Between the two samples, as near as a straight line between them puts it.
    const at = minute - 5 + (5 * (horizon - before)) / (now - before);
    if (before < horizon && now >= horizon && rise === null) rise = Math.round(at);
    if (before >= horizon && now < horizon) set = Math.round(at);
    before = now;
  }
  return rise !== null && set !== null ? {rise, set} : null;
}

/** Which way the sun is on the plan, from where it is lit: x to the right, y down the page. */
export function sunOnPlan(sunlight: Pick<Sunlight, 'azimuth'>, north: number): Point2D {
  const angle = (sunlight.azimuth - north) * DEG;
  return {x: Math.sin(angle), y: -Math.cos(angle)};
}

/** How much of the day's light there is, 0 at night to 1 once the sun is a little up. */
export function daylight(elevation: number): number {
  const t = clamp((elevation - NIGHT_BELOW) / (4 - NIGHT_BELOW), 0, 1);
  return t * t * (3 - 2 * t);
}

/** How strong the direct sun is, 0 to 1: none below the horizon or under cloud, full a little above it. */
export function directSun(sunlight: Pick<Sunlight, 'elevation' | 'sky'>): number {
  if (sunlight.sky === 'overcast') return 0;
  const t = clamp((sunlight.elevation + 0.5) / 8, 0, 1);
  return t * t * (3 - 2 * t) * (sunlight.sky === 'hazy' ? 0.5 : 1);
}

// ---- in words --------------------------------------------------------------------------------

/** "15:00". */
export function timeLabel(minutes: number): string {
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/** "15 May". */
export function dateLabel(date: string): string {
  const day = parseDate(date);
  return day ? `${day.day} ${MONTHS[day.month - 1]}` : date;
}

const COMPASS_8 = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

/** "south-west". */
export function compassWord(azimuth: number): string {
  return COMPASS_8[Math.round(bearing(azimuth) / 45) % 8];
}

/** "from the south-west, 32° up", or that it has set. */
export function sunLabel(sunlight: Pick<Sunlight, 'azimuth' | 'elevation'>): string {
  if (sunlight.elevation < 0) return `set, ${Math.round(-sunlight.elevation)}° below the horizon in the ${compassWord(sunlight.azimuth)}`;
  return `from the ${compassWord(sunlight.azimuth)} (${Math.round(sunlight.azimuth)}°), ${Math.round(sunlight.elevation)}° up`;
}

function partOfDay(sunlight: Sunlight): string | null {
  if (sunlight.mode !== 'time') return null;
  const m = sunlight.minutes;
  return m < 11 * 60 ? 'morning' : m < 14 * 60 ? 'midday' : m < 17.5 * 60 ? 'afternoon' : 'evening';
}

/**
 * Where the sun is from the camera, in words, the heading and the sun both
 * turned onto the plan: "behind the camera", "from the left".
 */
export function sunFromCamera(sunlight: Pick<Sunlight, 'azimuth'>, north: number, heading: number): string {
  const turn = ((((sunlight.azimuth - north - heading) % 360) + 540) % 360) - 180;
  const off = Math.abs(turn);
  if (off <= 35) return 'ahead, shining towards the camera';
  if (off >= 145) return 'behind the camera';
  const side = turn > 0 ? 'right' : 'left';
  return off < 70 ? `ahead and to the ${side}` : off > 110 ? `behind and to the ${side}` : `from the ${side}`;
}

/**
 * The prompt's light, a sentence beginning "Light:". `glazing` is what the
 * daylight comes in through, already placed ("the terrace door, on the far
 * wall"), or null; `sunIn` whether the sun shines in at any of the room's
 * windows, and `sunThroughGlazing` whether at that one; `windows` whether the
 * room has any.
 */
export function promptLight(
  sunlight: Sunlight,
  view: {north: number; heading: number; outdoors: boolean; glazing: string | null; windows: boolean; sunIn: boolean; sunThroughGlazing?: boolean},
): string {
  const {elevation, sky} = sunlight;
  const day = parseDate(sunlight.date);
  const month = sunlight.mode === 'time' && day ? MONTHS[day.month - 1] : null;
  const from = view.glazing ? `through the ${view.glazing}` : view.windows ? 'from windows out of the picture' : null;

  if (elevation < NIGHT_BELOW) {
    return view.outdoors
      ? 'Light: night, a dark sky; the terrace lit softly by warm light from the flat’s windows and the glow of the city.'
      : `Light: night outside${from ? `, the window glass dark` : ''}; the room lit warmly by its ceiling lights, soft pools of light, no daylight.`;
  }
  if (elevation < 0) {
    const when = sunlight.mode === 'time' ? (sunlight.minutes < 12 * 60 ? 'dawn, just before sunrise' : 'dusk, just after sunset') : 'twilight, the sun just below the horizon';
    return view.outdoors
      ? `Light: ${when}: a deep blue sky with the last glow low on the horizon, soft light, no direct sun.`
      : `Light: ${when}: a deep blue sky ${from ?? 'outside'}, the room’s lights on, warm and soft, no direct sun.`;
  }

  const when = [sky === 'clear' ? 'a clear' : sky === 'hazy' ? 'a hazy' : 'an overcast', month, partOfDay(sunlight) ?? 'day'].filter(Boolean).join(' ');
  if (sky === 'overcast') {
    return view.outdoors
      ? `Light: ${when} under a soft overcast sky: even daylight, no direct sun, gentle shadows, nothing blown out.`
      : from
        ? `Light: ${when}: soft, even daylight coming in ${from}; no direct sun, gentle shadows, nothing blown out.`
        : 'Light: even, soft interior light.';
  }

  const height = elevation < 12 ? 'low' : elevation < 35 ? 'part way up the sky' : 'high';
  const sun = `the sun ${height}, ${sunFromCamera(sunlight, view.north, view.heading)}`;
  const shadows =
    sky === 'hazy'
      ? 'soft-edged shadows'
      : elevation < 12
        ? 'warm golden light and long crisp shadows'
        : elevation < 35
          ? 'crisp shadows'
          : 'short crisp shadows';
  if (view.outdoors) return `Light: ${when}, ${sun}; ${shadows}, nothing blown out.`;
  if (!view.windows) return 'Light: even, soft interior light.';
  // The sun in at the glazing in view, or at another of the room's windows, the glazing's light then the sky's.
  const inside = !view.sunIn
    ? `the sun is on the other side of the building, so no direct sun comes in; bright daylight ${from ?? 'from the windows'}`
    : view.sunThroughGlazing && view.glazing
      ? `direct sunlight falls in through the ${view.glazing}, laying bright patches of sun on the floor and what stands in it`
      : view.glazing
        ? `direct sunlight falls in through another of the room’s windows, laying bright patches of sun on the floor; daylight, without direct sun, through the ${view.glazing}`
        : `direct sunlight falls in ${from ?? 'through the windows'}, laying bright patches of sun on the floor and what stands in it`;
  return `Light: ${when}, ${sun}; ${inside}; ${shadows}, nothing blown out.`;
}
