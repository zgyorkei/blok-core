/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The weather at a place, as the sun's path and a plant's light need it. An
 * app reads it from where it likes (BLOK.AI: electron/climate.cjs).
 */

/** Light a plant does well in: full is six hours or more of direct sun on a summer day. */
export type SunNeed = 'full' | 'partial' | 'shade';

export interface ClimatePlace {
  lat: number;
  lng: number;
  /** The district, town and country: never the street. */
  name: string;
}

export interface MonthClimate {
  month: number;
  /** Mean daily high and low, °C. */
  highC: number | null;
  lowC: number | null;
  /** Mean rain in the month, mm. */
  rainMm: number | null;
  /** Mean hours of sunshine a day. */
  sunHours: number | null;
  /** Mean of each day's strongest gust, km/h. */
  gustKmh: number | null;
  /** Mean cloud cover, per cent: a better guide to a typical day's sun than the modelled sunshine. */
  cloudPct: number | null;
}

/** Ten years of daily weather, summed up. */
export interface ClimateSummary {
  years: [number | null, number | null];
  months: MonthClimate[];
  /** The coldest night of the year, on average over the years: what decides what lives through winter. */
  coldestNightC: number | null;
  recordLowC: number | null;
  recordHighC: number | null;
  /** USDA hardiness zone, from the coldest night, e.g. "7a". */
  zone: string | null;
  /** Days a year at 30 °C or more, and at 35 °C or more. */
  hotDays: number | null;
  scorchingDays: number | null;
  frostDays: number | null;
  /** "MM-DD": when the last spring frost comes, typically and at the latest seen; and the first autumn one. */
  lastFrost: string | null;
  lastFrostLatest: string | null;
  firstFrost: string | null;
  /** The longest run of days without rain in summer, on average. */
  dryDays: number | null;
  /** Days a year with gusts of 60 km/h or more. */
  stormDays: number | null;
  rainMm: number | null;
  elevation: number | null;
  timezone: string | null;
}
