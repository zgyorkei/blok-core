/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Chooses the sunlight: a day and an hour, the sun then worked out at the
 * building's address and turned by the plan's north arrow; or the sun's
 * direction and height set by hand; and the sky, clear, hazy or overcast.
 * Shown in the Room Inspector and in the walkthrough, where it is seen; the
 * Blender stills and the AI prompts take it too.
 */

import React from 'react';
import {Cloud, CloudSun, Clock, Compass, Loader2, Moon, Sun} from 'lucide-react';
import {
  clockLabel,
  compassWord,
  dateLabel,
  MAX_ELEVATION,
  MIN_ELEVATION,
  NIGHT_BELOW,
  SKIES,
  sunLabel,
  sunriseSunset,
  timeLabel,
  withSunFromTime,
} from '../data/sunlight';
import {planNorth} from '../data/sunExposure';
import {usePlace} from './hooks/usePlace';
import {Sky, Sunlight} from '../types/surroundings';

/** Days worth a click: the solstices and equinoxes. */
const DAYS: Array<[string, string]> = [
  ['03-20', '20 Mar'],
  ['06-21', '21 Jun'],
  ['09-22', '22 Sep'],
  ['12-21', '21 Dec'],
];

/** Hours worth a click. */
const HOURS: Array<[number, string]> = [
  [9 * 60, 'Morning'],
  [13 * 60, 'Midday'],
  [16 * 60, 'Afternoon'],
  [19 * 60, 'Evening'],
];

const SKY_ICON: Record<Sky, React.ReactNode> = {
  clear: <Sun className="w-3.5 h-3.5" />,
  hazy: <CloudSun className="w-3.5 h-3.5" />,
  overcast: <Cloud className="w-3.5 h-3.5" />,
};

const today = () => {
  const now = new Date();
  return `${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

export const SunlightPicker: React.FC<{
  value: Sunlight;
  onChange: (next: Sunlight) => void;
  /** Direction and height only, as the web viewer offers it: it never has the address a day and an hour need. */
  manualOnly?: boolean;
}> = ({value, onChange, manualOnly = false}) => {
  const {place, loading, address, error} = usePlace();
  const timed = value.mode === 'time' && !manualOnly;
  const north = planNorth();
  const set = (next: Partial<Sunlight>) => onChange(withSunFromTime({...value, ...next}, place));
  const year = new Date().getFullYear();
  const day = place ? sunriseSunset(value.date, place) : null;

  const segment = (active: boolean) =>
    `flex-1 flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-md text-[11px] font-semibold transition-colors ${
      active ? 'bg-amber-900/60 text-amber-50 border border-amber-600/70' : 'text-slate-400 hover:text-slate-200 border border-transparent'
    }`;
  const chip = (active: boolean) =>
    `px-1.5 py-0.5 rounded-md text-[10px] font-semibold transition-colors ${
      active ? 'bg-amber-800 text-amber-50' : 'bg-slate-800 text-slate-400 hover:bg-slate-700 hover:text-slate-200'
    }`;
  const label = 'flex justify-between text-[9px] font-mono uppercase text-slate-500';

  return (
    <div className="space-y-2.5" data-testid="sunlight-picker">
      {!manualOnly && (
        <div className="flex gap-1 p-1 rounded-lg bg-slate-950 border border-slate-800" role="radiogroup" aria-label="How the sun is set">
          <button
            role="radio"
            aria-checked={timed}
            onClick={() => !timed && onChange(withSunFromTime({...value, mode: 'time'}, place))}
            title="The real sun at the building's address, on a day and at an hour"
            className={segment(timed)}
          >
            <Clock className="w-3.5 h-3.5" />
            Day and time
          </button>
          <button
            role="radio"
            aria-checked={!timed}
            onClick={() => timed && onChange({...value, mode: 'manual'})}
            title="The sun's direction and height, set by hand"
            className={segment(!timed)}
          >
            <Compass className="w-3.5 h-3.5" />
            Direction and height
          </button>
        </div>
      )}

      {timed && !place && (
        <p className="text-[10px] leading-relaxed text-amber-300/90 flex items-start gap-1" data-testid="sunlight-needs-address">
          {loading && <Loader2 className="w-3 h-3 shrink-0 mt-px animate-spin" />}
          <span>
            {loading
              ? 'Looking the address up, with its climate, which takes a while the first time…'
              : address
                ? `${error ?? 'The address could not be found on the map.'} Until it is, the sun stays where it was last set.`
                : 'A day and an hour need the building’s address: enter it under Surroundings, with Street View chosen. Until then the sun stays where it was last set.'}
          </span>
        </p>
      )}

      {timed && (
        <>
          <div>
            <span className={label}>
              <span>Day · {dateLabel(value.date)}</span>
            </span>
            <div className="mt-0.5 flex items-center gap-1.5 flex-wrap">
              <input
                type="date"
                aria-label="Day"
                value={`${year}-${value.date}`}
                onChange={(event) => /^\d{4}-\d{2}-\d{2}$/.test(event.target.value) && set({date: event.target.value.slice(5)})}
                className="px-1.5 py-0.5 rounded-md bg-slate-900 border border-slate-800 text-[11px] font-mono text-slate-100 focus:outline-none focus:border-amber-700 [color-scheme:dark]"
              />
              {DAYS.map(([date, text]) => (
                <button key={date} onClick={() => set({date})} className={chip(value.date === date)}>
                  {text}
                </button>
              ))}
              <button onClick={() => set({date: today()})} className={chip(value.date === today())}>
                Today
              </button>
            </div>
          </div>

          <label className="block">
            <span className={label}>
              <span>
                Time · {timeLabel(value.minutes)}
                {place && <span className="normal-case"> ({clockLabel(value.date, place.lng)})</span>}
              </span>
              {day && (
                <span className="normal-case" data-testid="sunlight-day">
                  sunrise {timeLabel(day.rise)}, sunset {timeLabel(day.set)}
                </span>
              )}
            </span>
            <input
              aria-label="Time of day"
              type="range"
              min={0}
              max={24 * 60 - 5}
              step={5}
              value={value.minutes}
              onChange={(event) => set({minutes: Number(event.target.value)})}
              className="w-full accent-amber-500"
            />
          </label>
          <div className="flex gap-1.5 flex-wrap -mt-1">
            {HOURS.map(([minutes, text]) => (
              <button key={minutes} onClick={() => set({minutes})} className={chip(value.minutes === minutes)}>
                {text} {timeLabel(minutes)}
              </button>
            ))}
          </div>
        </>
      )}

      {!timed && (
        <>
          <label className="block">
            <span className={label}>
              <span>
                From the {compassWord(value.azimuth)} · {Math.round(value.azimuth)}°
              </span>
            </span>
            <input
              aria-label="Direction the sun shines from"
              type="range"
              min={0}
              max={355}
              step={5}
              value={Math.round(value.azimuth / 5) * 5 % 360}
              onChange={(event) => onChange({...value, mode: manualOnly ? value.mode : 'manual', azimuth: Number(event.target.value)})}
              className="w-full accent-amber-500"
            />
          </label>
          <label className="block">
            <span className={label}>
              <span>
                Height · {value.elevation < 0 ? `${Math.round(-value.elevation)}° below the horizon` : `${Math.round(value.elevation)}° up`}
              </span>
              {value.elevation < NIGHT_BELOW && (
                <span className="normal-case flex items-center gap-1">
                  <Moon className="w-3 h-3" /> night
                </span>
              )}
            </span>
            <input
              aria-label="Height of the sun"
              type="range"
              min={MIN_ELEVATION}
              max={MAX_ELEVATION}
              step={1}
              value={Math.round(value.elevation)}
              onChange={(event) => onChange({...value, mode: manualOnly ? value.mode : 'manual', elevation: Number(event.target.value)})}
              className="w-full accent-amber-500"
            />
          </label>
        </>
      )}

      <div className="flex gap-1" role="radiogroup" aria-label="Sky">
        {SKIES.map((sky) => (
          <button
            key={sky.id}
            role="radio"
            aria-checked={value.sky === sky.id}
            title={sky.hint}
            onClick={() => value.sky !== sky.id && onChange({...value, sky: sky.id})}
            className={`flex-1 flex items-center justify-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold transition-colors ${
              value.sky === sky.id ? 'bg-amber-800 text-amber-50' : 'bg-slate-800 text-slate-400 hover:bg-slate-700 hover:text-slate-200'
            }`}
          >
            {SKY_ICON[sky.id]}
            {sky.label}
          </button>
        ))}
      </div>

      <p className="text-[10px] text-slate-500 leading-relaxed flex items-start gap-1">
        <Sun className="w-3 h-3 shrink-0 mt-px" />
        <span data-testid="sunlight-summary">
          The sun {sunLabel(value)}.{' '}
          {north.known
            ? `By the plan’s north arrow, its top faces ${Math.round(north.bearing)}°, about ${compassWord(north.bearing)}.`
            : 'The drawing has no north arrow, so the top of the plan is taken as north.'}{' '}
          {manualOnly
            ? 'Shown in the walkthrough.'
            : 'The walkthrough shows it, and the Blender stills and the AI prompts are given it; a still from other light is rendered again.'}
        </span>
      </p>
    </div>
  );
};
