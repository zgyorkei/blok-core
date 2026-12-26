/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Chooses what lies outside the flat: the environment, which floor the flat
 * is on, and which way the view faces. Shown in the Room Inspector and in the
 * walkthrough, which is where it is seen.
 */

import React, {useEffect, useState} from 'react';
import {KeyRound, Loader2, MapPin, Minus, Mountain, Plus, RotateCw, Slash} from 'lucide-react';
import {
  compassLabel,
  ENVIRONMENTS,
  environmentById,
  environmentImage,
  floorLabel,
  MAX_ADDRESS_LENGTH,
  MAX_FLOOR,
  MAX_GROUND_RAISE,
  MAX_STOREY_HEIGHT,
  MAX_STREET_DISTANCE,
  MIN_STOREY_HEIGHT,
  streetViewPlanNorth,
  surroundingsElevation,
} from '../data/environments';
import {streetViewBridge} from '../app/streetViewBridge';
import {captureDate, streetViewCredit} from './streetview/panorama';
import {UseStreetViewResult, useStreetView} from './streetview/useStreetView';
import {StreetViewConfig} from '../types/items';
import {StreetSide, Surroundings} from '../types/surroundings';

type MetreField = 'storeyHeight' | 'groundRaise';

/** The plan's four sides, as drawn: west is its left edge. */
const STREET_SIDES: Array<[StreetSide, string, string]> = [
  ['west', 'W', 'Left side of the plan'],
  ['north', 'N', 'Top side of the plan'],
  ['east', 'E', 'Right side of the plan'],
  ['south', 'S', 'Bottom side of the plan'],
];

const LIMITS: Record<MetreField, [number, number]> = {
  storeyHeight: [MIN_STOREY_HEIGHT, MAX_STOREY_HEIGHT],
  groundRaise: [0, MAX_GROUND_RAISE],
};

/**
 * Street View at the flat's address: the address, whether the key is set, and
 * what has been found. Where a Street View bridge is (src/app/streetViewBridge.ts:
 * the desktop app's, or a browser's web bridge to a service on this computer),
 * since the key lives with whoever fetches the imagery, which reads it from the
 * environment (electron/settings.cjs), never in the page.
 */
const StreetViewSection: React.FC<{
  value: Surroundings;
  onChange: (next: Surroundings) => void;
  streetView: UseStreetViewResult;
}> = ({value, onChange, streetView}) => {
  const bridge = streetViewBridge();
  const [config, setConfig] = useState<StreetViewConfig | null>(null);
  const [address, setAddress] = useState<string | null>(null);
  const [distance, setDistance] = useState<string | null>(null);
  const {state} = streetView;

  const commitDistance = () => {
    if (distance === null) return;
    const metres = Number.parseFloat(distance.replace(',', '.'));
    setDistance(null);
    if (!Number.isFinite(metres)) return;
    const next = Number(Math.min(MAX_STREET_DISTANCE, Math.max(0, metres)).toFixed(1));
    if (next !== value.streetDistance) onChange({...value, streetDistance: next});
  };

  // Refreshed as the panorama arrives, so the request count stays current.
  useEffect(() => {
    bridge?.getConfig().then(setConfig).catch(() => setConfig(null));
  }, [bridge, state.status]);

  if (!bridge) return null;

  const commitAddress = () => {
    if (address === null) return;
    const next = address.trim().slice(0, MAX_ADDRESS_LENGTH);
    setAddress(null);
    if (next !== value.address) onChange({...value, address: next});
  };

  const needsKey = config !== null && !config.hasKey;
  const status = (() => {
    if (!value.streetView) return null;
    if (!value.address) return {tone: 'muted', text: 'Enter the address of the building.'};
    switch (state.status) {
      case 'looking':
        return {tone: 'busy', text: 'Looking the address up…'};
      case 'none':
        return {tone: 'warn', text: `${state.reason} The environment below is shown instead.`};
      case 'found':
        return {
          tone: 'ok',
          text: `Found a panorama${state.date ? ` from ${captureDate(state.date)}` : ''}. It downloads when a 3D view opens: 32 tile requests, once per session.`,
        };
      case 'loading':
        return {tone: 'busy', text: 'Downloading the panorama: 32 tile requests…'};
      case 'ready':
        return {tone: 'ok', text: `Showing ${streetViewCredit(state.panorama)}.`};
      case 'error':
        return {tone: 'warn', text: state.message};
      default:
        return null;
    }
  })();
  const toneClass = {
    muted: 'text-slate-500',
    busy: 'text-slate-400',
    ok: 'text-emerald-300/90',
    warn: 'text-amber-300',
  } as const;

  if (!value.streetView) return null;

  return (
    <div className="space-y-1.5 rounded-lg border border-slate-800 bg-slate-950/50 p-2">
      <input
        aria-label="Address of the flat"
        value={address ?? value.address}
        onChange={(event) => setAddress(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
          if (event.key === 'Escape') {
            setAddress(null);
            event.currentTarget.blur();
          }
        }}
        onBlur={commitAddress}
        maxLength={MAX_ADDRESS_LENGTH}
        placeholder="Street and number, city — or lat, lng"
        className="w-full px-2 py-1 rounded-md bg-slate-900 border border-slate-800 text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-emerald-700"
      />

      {needsKey && (
        <p className="text-[10px] text-slate-500 leading-relaxed" data-testid="street-view-key-variable">
          The Google Maps Platform key comes from the environment: set <code className="font-mono text-slate-300">{config?.keyVariable}</code>{' '}
          to it and restart the app. It needs the Map Tiles API and the Street View Static API enabled; the page never
          sees it.
        </p>
      )}

      {status && (
        <p className={`text-[10px] leading-relaxed flex items-start gap-1 ${toneClass[status.tone as keyof typeof toneClass]}`}>
          {status.tone === 'busy' && <Loader2 className="w-3 h-3 shrink-0 mt-px animate-spin" />}
          <span>{status.text}</span>
          {state.status === 'error' && (
            <button onClick={streetView.retry} title="Try again" className="ml-auto shrink-0 text-slate-300 hover:text-white">
              <RotateCw className="w-3 h-3" />
            </button>
          )}
        </p>
      )}

      {/* Where the street is, against the plan as drawn. */}
      <div className="space-y-1">
        <div className="flex items-center gap-1.5">
          <span className="text-[9px] font-mono uppercase text-slate-500 shrink-0">Street along the</span>
          <div className="flex gap-0.5" role="radiogroup" aria-label="Side the street runs along">
            {STREET_SIDES.map(([side, label, hint]) => (
              <button
                key={side}
                role="radio"
                aria-checked={value.streetSide === side}
                aria-label={hint}
                title={hint}
                onClick={() => value.streetSide !== side && onChange({...value, streetSide: side})}
                className={`w-6 h-6 rounded-md text-[10px] font-bold transition-colors ${
                  value.streetSide === side
                    ? 'bg-emerald-800 text-emerald-50'
                    : 'bg-slate-800 text-slate-400 hover:bg-slate-700 hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <span className="text-[9px] font-mono text-slate-500 shrink-0">side,</span>
          <input
            aria-label="Middle of the street, from the facade (m)"
            title="From the facade to the middle of the street, where the panorama was taken"
            value={distance ?? value.streetDistance.toFixed(1)}
            onChange={(event) => setDistance(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur();
            }}
            onBlur={commitDistance}
            inputMode="decimal"
            className="w-11 min-w-0 px-1 py-0.5 rounded-md bg-slate-900 border border-slate-800 text-[11px] font-mono text-slate-100 text-center focus:outline-none focus:border-emerald-700"
          />
          <span className="text-[9px] font-mono text-slate-500 shrink-0">m out</span>
        </div>
        <button
          aria-pressed={value.streetSwap}
          onClick={() => onChange({...value, streetSwap: !value.streetSwap})}
          className={`w-full px-2 py-1 rounded-md text-[10.5px] font-semibold transition-colors ${
            value.streetSwap ? 'bg-emerald-900/60 text-emerald-100' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
          }`}
        >
          Swap sides of the street
        </button>
        <p className="text-[10px] text-slate-500 leading-relaxed">
          The street is laid along that side of the plan, its middle that far from the facade. If the buildings across
          the street show up on your side, swap; <span className="text-slate-400">Fine turn</span> below straightens it.
        </p>
      </div>

      <div className="flex items-center justify-between text-[9.5px] font-mono text-slate-500">
        <span data-testid="street-view-requests">
          {config ? `${config.tileRequests} tile requests this session` : ''}
        </span>
        {config?.hasKey && (
          <span className="flex items-center gap-1" title="The key comes from the environment; change the variable and restart the app to replace it.">
            <KeyRound className="w-3 h-3" />
            Key from {config.keyVariable}
          </span>
        )}
      </div>
      <p className="text-[10px] text-slate-500 leading-relaxed">
        AI renders use the environment below, never Street View: Google&apos;s terms do not allow its imagery to be
        made into new images. Nothing from Google is saved; the panorama is fetched again each session.
      </p>
    </div>
  );
};

export const SurroundingsPicker: React.FC<{
  value: Surroundings;
  onChange: (next: Surroundings) => void;
  /** The state of a 3D view that downloads the panorama; without one, the picker only looks the address up. */
  streetView?: UseStreetViewResult;
  /** The bundled panoramas only, as the web viewer offers them: no Street View, no address. */
  panoramasOnly?: boolean;
}> = ({value, onChange, streetView, panoramasOnly = false}) => {
  /** In-progress text for a metre field; committed when the field is left. */
  const [draft, setDraft] = useState<{field: MetreField | 'floor'; text: string} | null>(null);
  const chosen = environmentById(value.environment);
  const lookupOnly = useStreetView(value, {download: false, enabled: !streetView && !panoramasOnly});
  const street = streetView ?? lookupOnly;
  const showingStreetView = !panoramasOnly && street.available && value.streetView;

  const setFloor = (floor: number) => {
    const next = Math.min(MAX_FLOOR, Math.max(0, Math.round(floor)));
    if (next !== value.floor) onChange({...value, floor: next});
  };

  const commit = (field: MetreField | 'floor', text: string) => {
    const number = Number.parseFloat(text.replace(',', '.'));
    if (!Number.isFinite(number)) return;
    if (field === 'floor') {
      setFloor(number);
      return;
    }
    const [min, max] = LIMITS[field];
    const metres = Number(Math.min(max, Math.max(min, number)).toFixed(2));
    if (metres !== value[field]) onChange({...value, [field]: metres});
  };

  const field = (name: MetreField | 'floor', label: string, shown: string, width: string) => (
    <input
      aria-label={label}
      value={draft?.field === name ? draft.text : shown}
      onChange={(event) => setDraft({field: name, text: event.target.value})}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur();
      }}
      onBlur={() => {
        if (draft?.field === name) commit(name, draft.text);
        setDraft(null);
      }}
      inputMode="decimal"
      className={`${width} min-w-0 px-1.5 py-1 rounded-md bg-slate-900 border border-slate-800 text-xs font-mono text-slate-100 text-center focus:outline-none focus:border-emerald-700`}
    />
  );

  const tile = (active: boolean) =>
    `relative rounded-lg overflow-hidden border text-left transition-colors ${
      active ? 'border-emerald-500 ring-1 ring-emerald-500/60' : 'border-slate-800 hover:border-slate-600'
    }`;
  const stepper =
    'w-6 h-6 rounded-md flex items-center justify-center bg-slate-800 hover:bg-slate-700 text-slate-200 disabled:opacity-35 transition-colors';

  const source = (active: boolean) =>
    `flex-1 flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-md text-[11px] font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
      active ? 'bg-emerald-900/70 text-emerald-50 border border-emerald-600/70' : 'text-slate-400 hover:text-slate-200 border border-transparent'
    }`;

  return (
    <div className="space-y-2.5">
      {/* Where the view comes from: a bundled panorama, or the real street. */}
      {!panoramasOnly && (
      <div className="flex gap-1 p-1 rounded-lg bg-slate-950 border border-slate-800" role="radiogroup" aria-label="Panorama source">
        <button
          role="radio"
          aria-checked={!showingStreetView}
          onClick={() => value.streetView && onChange({...value, streetView: false})}
          title="One of the bundled 360° panoramas"
          className={source(!showingStreetView)}
        >
          <Mountain className="w-3.5 h-3.5" />
          Panorama
        </button>
        <button
          role="radio"
          aria-checked={showingStreetView}
          disabled={!street.available}
          onClick={() => !value.streetView && onChange({...value, streetView: true})}
          title={street.available ? 'Google Street View at the flat\'s address' : 'Street View needs the desktop app or the local service'}
          className={source(showingStreetView)}
        >
          <MapPin className="w-3.5 h-3.5" />
          Street View
        </button>
      </div>
      )}

      {!panoramasOnly && <StreetViewSection value={value} onChange={onChange} streetView={street} />}

      {showingStreetView && (
        <span className="block text-[9px] font-mono uppercase text-slate-500">
          Environment · for AI renders, and where Street View has nothing
        </span>
      )}
      <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Environment">
        <button
          role="radio"
          aria-checked={!chosen}
          onClick={() => onChange({...value, environment: null})}
          className={`${tile(!chosen)} h-[3.4rem] bg-slate-950 flex flex-col items-center justify-center gap-0.5`}
        >
          <Slash className="w-3.5 h-3.5 text-slate-500" />
          <span className="text-[10px] font-semibold text-slate-300">None</span>
        </button>
        {ENVIRONMENTS.map((environment) => {
          const active = environment.id === chosen?.id;
          return (
            <button
              key={environment.id}
              role="radio"
              aria-checked={active}
              title={environment.description}
              onClick={() => onChange({...value, environment: environment.id})}
              className={`${tile(active)} h-[3.4rem]`}
            >
              <img
                src={environmentImage(environment, 'thumb')}
                alt=""
                className="absolute inset-0 w-full h-full object-cover"
              />
              <span className="absolute inset-x-0 bottom-0 px-1 py-0.5 bg-slate-950/75 text-[9.5px] font-semibold text-slate-100 truncate">
                {environment.label}
              </span>
            </button>
          );
        })}
      </div>

      {/* Which floor, and so how far above the street. */}
      <div>
        <div className="flex items-center justify-between">
          <span className="text-[9px] font-mono uppercase text-slate-500">Floor</span>
          <span className="text-[10px] font-mono text-slate-400" data-testid="surroundings-height">
            {floorLabel(value.floor)} · {surroundingsElevation(value).toFixed(1).replace('.', ',')} m above the street
          </span>
        </div>
        <div className="mt-0.5 flex items-center gap-1.5">
          <button
            onClick={() => setFloor(value.floor - 1)}
            disabled={value.floor <= 0}
            title="One floor down"
            className={stepper}
          >
            <Minus className="w-3 h-3" />
          </button>
          {field('floor', 'Floor (0 = ground floor)', String(value.floor), 'w-12')}
          <button
            onClick={() => setFloor(value.floor + 1)}
            disabled={value.floor >= MAX_FLOOR}
            title="One floor up"
            className={stepper}
          >
            <Plus className="w-3 h-3" />
          </button>
          <div className="flex-1" />
          <label className="flex items-center gap-1 text-[9px] font-mono uppercase text-slate-500" title="Floor to floor: clear ceiling height plus slab and floor build-up">
            Storey
            {field('storeyHeight', 'Storey height (m)', value.storeyHeight.toFixed(2), 'w-12')}
          </label>
          <label className="flex items-center gap-1 text-[9px] font-mono uppercase text-slate-500" title="How far the ground floor's floor sits above the street">
            Ground +
            {field('groundRaise', 'Ground floor above the street (m)', value.groundRaise.toFixed(2), 'w-11')}
          </label>
        </div>
      </div>

      <label className="block">
        <span className="flex justify-between text-[9px] font-mono uppercase text-slate-500">
          <span>
            {showingStreetView ? 'Fine turn' : 'Turn view'} · {value.heading}°
          </span>
          {showingStreetView && street.state.status === 'ready' && (
            <span data-testid="plan-north" className="normal-case">
              top of the plan faces {compassLabel(streetViewPlanNorth(street.state.panorama.streetHeading, value))}
            </span>
          )}
        </span>
        <input
          aria-label="Turn the view"
          type="range"
          min={0}
          max={355}
          step={5}
          value={value.heading}
          disabled={!chosen && !showingStreetView}
          onChange={(event) => onChange({...value, heading: Number(event.target.value)})}
          className="w-full accent-emerald-500 disabled:opacity-40"
        />
      </label>

      <p className="text-[10px] text-slate-500 leading-relaxed flex items-start gap-1">
        <Mountain className="w-3 h-3 shrink-0 mt-px" />
        <span>
          Seen through the windows in the walkthrough and from the terrace, from the floor&apos;s real height: the
          higher the floor, the further below the street and the further the view reaches. Storey height 3.00 m is
          typical of new Budapest flats.
          {chosen
            ? ` Panorama: ${chosen.source.title} by ${chosen.source.author}, Poly Haven (CC0).`
            : ' Panoramas from Poly Haven (CC0).'}
        </span>
      </p>
    </div>
  );
};
