/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/// <reference types="node" />

import {beforeAll, describe, expect, it} from 'vitest';
import {
  clockLabel,
  DEFAULT_SUNLIGHT,
  promptLight,
  reviveSunlight,
  sunFromCamera,
  sunFromTime,
  sunOnPlan,
  sunriseSunset,
  withSunFromTime,
} from './sunlight';
import {Sunlight} from '../types/surroundings';

const BUDAPEST = {lat: 47.5, lng: 19.04};

// The clock is this computer's in the place's zone: the tests are run as if in Budapest.
beforeAll(() => {
  process.env.TZ = 'Europe/Budapest';
});

describe('the sunlight', () => {
  it('reads what was stored, and the default for what cannot be read', () => {
    expect(reviveSunlight(undefined)).toEqual(DEFAULT_SUNLIGHT);
    expect(reviveSunlight({mode: 'manual', date: '02-30', minutes: 2000, azimuth: -90, elevation: 120, sky: 'stormy'})).toEqual({
      mode: 'manual',
      date: DEFAULT_SUNLIGHT.date,
      minutes: 24 * 60 - 1,
      azimuth: 270,
      elevation: 90,
      sky: 'clear',
    });
  });

  it('puts the midsummer sun high in the south at one in the afternoon, summer time', () => {
    const sun = sunFromTime('06-21', 13 * 60, BUDAPEST, 2026);
    expect(sun.azimuth).toBeGreaterThan(180);
    expect(sun.azimuth).toBeLessThan(205);
    expect(sun.elevation).toBeGreaterThan(63);
    expect(sun.elevation).toBeLessThan(67);
  });

  it('has the sun set at half past four on a December afternoon', () => {
    expect(sunFromTime('12-21', 16 * 60 + 30, BUDAPEST, 2026).elevation).toBeLessThan(0);
  });

  it('knows when the sun rises and sets', () => {
    const day = sunriseSunset('06-21', BUDAPEST)!;
    // About 04:46 and 20:45 in Budapest at midsummer.
    expect(Math.abs(day.rise - (4 * 60 + 46))).toBeLessThan(10);
    expect(Math.abs(day.set - (20 * 60 + 45))).toBeLessThan(10);
  });

  it('says which clock the time is by', () => {
    expect(clockLabel('06-21', BUDAPEST.lng, 2026)).toBe('UTC+2');
    expect(clockLabel('12-21', BUDAPEST.lng, 2026)).toBe('UTC+1');
    expect(clockLabel('06-21', -74, 2026)).toBe('UTC−5, from the longitude');
  });

  it('works the sun out only when it is set by a day and an hour and the place is known', () => {
    const manual: Sunlight = {...DEFAULT_SUNLIGHT, mode: 'manual'};
    expect(withSunFromTime(manual, BUDAPEST)).toBe(manual);
    expect(withSunFromTime(DEFAULT_SUNLIGHT, null)).toBe(DEFAULT_SUNLIGHT);
    expect(withSunFromTime(DEFAULT_SUNLIGHT, BUDAPEST).azimuth).not.toBe(DEFAULT_SUNLIGHT.azimuth);
  });

  it('turns the sun onto the plan by its north arrow', () => {
    const fromSouth = {azimuth: 180};
    const down = sunOnPlan(fromSouth, 0);
    expect(down.x).toBeCloseTo(0);
    expect(down.y).toBeCloseTo(1);
    // The top of the plan faces east: the south is to its right.
    const right = sunOnPlan(fromSouth, 90);
    expect(right.x).toBeCloseTo(1);
    expect(right.y).toBeCloseTo(0);
  });

  it('says where the sun is from the camera', () => {
    expect(sunFromCamera({azimuth: 180}, 0, 0)).toBe('behind the camera');
    expect(sunFromCamera({azimuth: 180}, 0, 180)).toBe('ahead, shining towards the camera');
    expect(sunFromCamera({azimuth: 180}, 0, 90)).toBe('from the right');
    expect(sunFromCamera({azimuth: 180}, 0, 270)).toBe('from the left');
  });

  it('writes the light for the prompt: sun in, sun away, cloud, dusk and night', () => {
    const view = {north: 0, heading: 0, outdoors: false, glazing: 'terrace door, on the far wall', windows: true, sunIn: true, sunThroughGlazing: true};
    const afternoon: Sunlight = {...DEFAULT_SUNLIGHT, date: '06-21', minutes: 16 * 60, azimuth: 250, elevation: 40, sky: 'clear'};
    expect(promptLight(afternoon, view)).toContain('a clear June afternoon');
    expect(promptLight(afternoon, view)).toContain('direct sunlight falls in through the terrace door');
    // In at another window, not the one in view.
    const elsewhere = promptLight(afternoon, {...view, sunThroughGlazing: false});
    expect(elsewhere).toContain('through another of the room’s windows');
    expect(elsewhere).toContain('without direct sun, through the terrace door');
    expect(promptLight(afternoon, {...view, sunIn: false})).toContain('no direct sun comes in');
    expect(promptLight({...afternoon, sky: 'overcast'}, view)).toContain('no direct sun');
    expect(promptLight({...afternoon, elevation: 6}, view)).toContain('long crisp shadows');
    expect(promptLight({...afternoon, minutes: 20 * 60 + 40, elevation: -3}, view)).toContain('dusk, just after sunset');
    expect(promptLight({...afternoon, elevation: -20}, view)).toContain('ceiling lights');
    expect(promptLight({...afternoon, mode: 'manual'}, view)).toContain('a clear day');
    expect(promptLight(afternoon, {...view, outdoors: true})).not.toContain('falls in');
  });
});
