/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * What a person marks on a page the tool cannot read as it is: rooms, a
 * terrace's floor, doors, windows, fittings, and a dimension to set the scale
 * by. Kept in the page picture's pixels; the editors convert for the tool.
 */

import React, {useEffect, useRef, useState} from 'react';
import {FlipHorizontal2, Trash2} from 'lucide-react';
import {FixtureType, Marks, Pt} from '../../../types/planDocuments';

export type Tool = 'select' | 'pan' | 'room' | 'terrace' | 'door' | 'window' | 'fixture' | 'measure' | 'brush' | 'erase';
export type MarkKind = keyof Marks;
export type Selection = {kind: MarkKind; index: number} | null;

export const emptyMarks = (): Marks => ({doors: [], windows: [], rooms: [], terraces: [], fixtures: []});

export const FIXTURE_NAMES: Record<FixtureType, string> = {
  bathtub: 'Bathtub',
  toilet: 'WC',
  vanity_sink: 'Washbasin',
  washing_machine: 'Washing machine',
  towel_radiator: 'Towel radiator',
  sink: 'Kitchen sink',
  cooktop: 'Cooktop',
  counter: 'Kitchen worktop',
};

const COLOURS = {room: '#e11d48', terrace: '#0d9488', door: '#a21caf', window: '#2563eb', fixture: '#ea580c', measure: '#16a34a', draft: '#0f172a'};

export function nextRoomCode(marks: Marks, taken: string[] = []): string {
  const used = new Set([...taken, ...marks.rooms.map((r) => r.code)]);
  for (let n = 1; n < 100; n++) {
    const code = String(n).padStart(2, '0');
    if (!used.has(code)) return code;
  }
  return '99';
}

const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export type Draft = {tool: Tool; points: Pt[]} | null;

/** The tools that mark by clicking: what a press, a move and a release do with each. */
export function useMarking(options: {
  tool: Tool;
  setMarks: (update: (marks: Marks) => Marks) => void;
  select: (selection: Selection) => void;
  zoom: () => number;
  fixtureType: FixtureType;
  roomCodesTaken?: string[];
  onMeasured?: (a: Pt, b: Pt) => void;
  /** A label read off the page inside a terrace's floor, for the terrace to take. */
  labelInside?: (points: Pt[]) => {at: Pt; code: string; name: string; finish: string; area: number | null} | null;
}) {
  const [draft, setDraft] = useState<Draft>(null);
  const [pointer, setPointer] = useState<Pt | null>(null);
  const live = useRef(options);
  live.current = options;
  const draftRef = useRef(draft);
  draftRef.current = draft;

  useEffect(() => setDraft(null), [options.tool]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDraft(null);
      if (event.key === 'Enter' && draftRef.current?.tool === 'terrace') finishTerrace(draftRef.current.points);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  // Adds a mark and selects it, by the index it lands at.
  const add = <K extends MarkKind>(kind: K, make: (marks: Marks) => Marks[K][number]) => {
    live.current.setMarks((marks) => {
      setTimeout(() => live.current.select({kind, index: marks[kind].length}), 0);
      return {...marks, [kind]: [...marks[kind], make(marks)]};
    });
  };

  const finishTerrace = (points: Pt[]) => {
    if (points.length < 3) return;
    const centre: Pt = [points.reduce((s, p) => s + p[0], 0) / points.length, points.reduce((s, p) => s + p[1], 0) / points.length];
    const label = live.current.labelInside?.(points);
    add('terraces', (marks) => (label ? {points, ...label} : {points, at: centre, code: `E${marks.terraces.length + 1}`, name: 'Terrace', area: null}));
    setDraft(null);
  };

  const onDown = (p: Pt) => {
    const {tool} = live.current;
    const points = draftRef.current?.tool === tool ? draftRef.current.points : [];
    if (tool === 'room') {
      add('rooms', (marks) => ({at: p, code: nextRoomCode(marks, live.current.roomCodesTaken), name: 'Room', finish: '', area: null}));
    } else if (tool === 'terrace') {
      if (points.length >= 3 && dist(points[0], p) < 14 / live.current.zoom()) finishTerrace(points);
      else setDraft({tool, points: [...points, p]});
    } else if (tool === 'door') {
      if (points.length < 2) setDraft({tool, points: [...points, p]});
      else {
        const [hinge, jamb] = points;
        const side = (jamb[0] - hinge[0]) * (p[1] - hinge[1]) - (jamb[1] - hinge[1]) * (p[0] - hinge[0]) >= 0 ? 1 : -1;
        add('doors', () => ({hinge, jamb, side}));
        setDraft(null);
      }
    } else if (tool === 'window' || tool === 'measure') {
      if (points.length < 1) setDraft({tool, points: [p]});
      else {
        const start = points[0];
        if (tool === 'window') add('windows', () => ({a: start, b: p, kind: 'window'}));
        else live.current.onMeasured?.(start, p);
        setDraft(null);
      }
    } else if (tool === 'fixture') {
      setDraft({tool, points: [p, p]});
    }
  };

  const onMove = (p: Pt) => {
    setPointer(p);
    const d = draftRef.current;
    if (d?.tool === 'fixture') setDraft({tool: 'fixture', points: [d.points[0], p]});
  };

  const onUp = (p: Pt) => {
    const d = draftRef.current;
    if (d?.tool === 'fixture') {
      const start = d.points[0];
      if (dist(start, p) > 6) add('fixtures', () => ({a: start, b: p, type: live.current.fixtureType}));
      setDraft(null);
    }
  };

  return {draft, pointer, onDown, onMove, onUp};
}

/** The marks over the page, and what is being marked. Sizes are on screen, whatever the zoom. */
export const MarksOverlay: React.FC<{
  marks: Marks;
  selected: Selection;
  draft: Draft;
  pointer: Pt | null;
  zoom: number;
  measure?: [Pt, Pt] | null;
}> = ({marks, selected, draft, pointer, zoom, measure}) => {
  const s = 1 / zoom;
  const is = (kind: MarkKind, index: number) => selected?.kind === kind && selected.index === index;
  const text = (x: number, y: number, label: string, colour: string) => (
    <text x={x} y={y} fontSize={12 * s} fontFamily="ui-sans-serif, system-ui" fontWeight={700} fill={colour} stroke="#ffffff" strokeWidth={3 * s} paintOrder="stroke">
      {label}
    </text>
  );
  return (
    <g data-testid="marks">
      {measure && (
        <g>
          <line x1={measure[0][0]} y1={measure[0][1]} x2={measure[1][0]} y2={measure[1][1]} stroke={COLOURS.measure} strokeWidth={3} vectorEffect="non-scaling-stroke" strokeDasharray="6 4" />
          {measure.map((p, i) => (
            <circle key={i} cx={p[0]} cy={p[1]} r={4 * s} fill={COLOURS.measure} />
          ))}
        </g>
      )}
      {marks.terraces.map((t, i) => (
        <g key={`t${i}`} data-mark="terrace">
          <polygon points={t.points.map((p) => p.join(',')).join(' ')} fill={COLOURS.terrace} fillOpacity={is('terraces', i) ? 0.25 : 0.12} stroke={COLOURS.terrace} strokeWidth={is('terraces', i) ? 3 : 2} vectorEffect="non-scaling-stroke" />
          {t.at && text(t.at[0], t.at[1], `${t.code} ${t.name}`, COLOURS.terrace)}
        </g>
      ))}
      {marks.windows.map((w, i) => (
        <g key={`w${i}`} data-mark="window">
          <line x1={w.a[0]} y1={w.a[1]} x2={w.b[0]} y2={w.b[1]} stroke={COLOURS.window} strokeWidth={is('windows', i) ? 7 : 5} vectorEffect="non-scaling-stroke" strokeOpacity={0.8} />
          {text((w.a[0] + w.b[0]) / 2 + 6 * s, (w.a[1] + w.b[1]) / 2 - 6 * s, w.kind === 'glazedDoor' ? 'glazed door' : 'window', COLOURS.window)}
        </g>
      ))}
      {marks.doors.map((d, i) => {
        const r = dist(d.hinge, d.jamb);
        const u: Pt = [(d.jamb[0] - d.hinge[0]) / r, (d.jamb[1] - d.hinge[1]) / r];
        const tip: Pt = [d.hinge[0] - u[1] * d.side * r, d.hinge[1] + u[0] * d.side * r];
        const sweep = d.side > 0 ? 0 : 1;
        return (
          <g key={`d${i}`} data-mark="door">
            <line x1={d.hinge[0]} y1={d.hinge[1]} x2={tip[0]} y2={tip[1]} stroke={COLOURS.door} strokeWidth={is('doors', i) ? 4 : 2.5} vectorEffect="non-scaling-stroke" />
            <path d={`M ${tip[0]} ${tip[1]} A ${r} ${r} 0 0 ${sweep} ${d.jamb[0]} ${d.jamb[1]}`} fill="none" stroke={COLOURS.door} strokeWidth={is('doors', i) ? 3 : 1.5} vectorEffect="non-scaling-stroke" strokeDasharray="5 3" />
            <circle cx={d.hinge[0]} cy={d.hinge[1]} r={4 * s} fill={COLOURS.door} />
          </g>
        );
      })}
      {marks.fixtures.map((f, i) => (
        <g key={`f${i}`} data-mark="fixture">
          <rect x={Math.min(f.a[0], f.b[0])} y={Math.min(f.a[1], f.b[1])} width={Math.abs(f.b[0] - f.a[0])} height={Math.abs(f.b[1] - f.a[1])} fill={COLOURS.fixture} fillOpacity={0.15} stroke={COLOURS.fixture} strokeWidth={is('fixtures', i) ? 3 : 2} vectorEffect="non-scaling-stroke" />
          {text(Math.min(f.a[0], f.b[0]) + 3 * s, Math.min(f.a[1], f.b[1]) + 14 * s, FIXTURE_NAMES[f.type], COLOURS.fixture)}
        </g>
      ))}
      {marks.rooms.map((r, i) => (
        <g key={`r${i}`} data-mark="room">
          <circle cx={r.at[0]} cy={r.at[1]} r={(is('rooms', i) ? 8 : 6) * s} fill={COLOURS.room} stroke="#fff" strokeWidth={2 * s} />
          {text(r.at[0] + 10 * s, r.at[1] + 4 * s, `${r.code} ${r.name}`, COLOURS.room)}
        </g>
      ))}
      {draft && (
        <g data-mark="draft">
          {draft.tool === 'fixture' && draft.points.length === 2 ? (
            <rect x={Math.min(draft.points[0][0], draft.points[1][0])} y={Math.min(draft.points[0][1], draft.points[1][1])} width={Math.abs(draft.points[1][0] - draft.points[0][0])} height={Math.abs(draft.points[1][1] - draft.points[0][1])} fill="none" stroke={COLOURS.draft} strokeWidth={1.5} vectorEffect="non-scaling-stroke" strokeDasharray="4 3" />
          ) : (
            <polyline points={[...draft.points, ...(pointer ? [pointer] : [])].map((p) => p.join(',')).join(' ')} fill="none" stroke={COLOURS.draft} strokeWidth={1.5} vectorEffect="non-scaling-stroke" strokeDasharray="4 3" />
          )}
          {draft.points.map((p, i) => (
            <circle key={i} cx={p[0]} cy={p[1]} r={4 * s} fill={COLOURS.draft} />
          ))}
        </g>
      )}
    </g>
  );
};

const field = 'px-2 py-1 rounded bg-slate-950 border border-slate-800 text-[11px] text-slate-100 focus:outline-none focus:border-rose-700';

/** The fields of a mark that the form reads; which of them are there depends on the mark's kind (see Marks). */
interface MarkFields {
  code?: string;
  name?: string;
  finish?: string;
  area?: number | null;
  hinge?: Pt;
  jamb?: Pt;
  side?: number;
  a?: Pt;
  b?: Pt;
  kind?: string;
  height?: number;
  sill?: number;
  type?: string;
}

/** The selected mark's own fields, and the way to remove it. `metresPerUnit` sizes doors and windows in words. */
export const MarkForm: React.FC<{
  marks: Marks;
  selected: Selection;
  setMarks: (update: (marks: Marks) => Marks) => void;
  select: (selection: Selection) => void;
  metresPerUnit: number | null;
}> = ({marks, selected, setMarks, select, metresPerUnit}) => {
  if (!selected) return null;
  const list = marks[selected.kind] as unknown[];
  const mark = list[selected.index] as MarkFields | undefined;
  if (!mark) return null;
  const change = (patch: Record<string, unknown>) =>
    setMarks((m) => ({...m, [selected.kind]: (m[selected.kind] as unknown[]).map((x, i) => (i === selected.index ? {...(x as object), ...patch} : x))}));
  const remove = () => {
    setMarks((m) => ({...m, [selected.kind]: (m[selected.kind] as unknown[]).filter((_, i) => i !== selected.index)}));
    select(null);
  };
  const length = (a: Pt, b: Pt) => (metresPerUnit ? `${(dist(a, b) * metresPerUnit).toFixed(2).replace('.', ',')} m` : '—');
  const number = (value: string) => (value.trim() === '' ? null : Number(value.replace(',', '.')));
  return (
    <div className="p-2.5 rounded-lg bg-slate-900 border border-rose-900/60 space-y-2" data-testid="mark-form">
      <div className="flex items-center gap-2">
        <span className="text-[11px] font-semibold text-slate-100">
          {{rooms: 'Room', terraces: 'Terrace', doors: 'Door', windows: 'Window', fixtures: 'Fitting'}[selected.kind]}
        </span>
        <button onClick={remove} title="Remove this mark" aria-label="Remove this mark" className="ml-auto p-1 rounded text-slate-400 hover:text-rose-300 hover:bg-slate-800">
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
      {(selected.kind === 'rooms' || selected.kind === 'terraces') && (
        <div className="grid grid-cols-[4rem_1fr] gap-1.5 items-center text-[10px] text-slate-400">
          <label htmlFor="mark-code">Code</label>
          <input id="mark-code" value={String(mark.code ?? '')} onChange={(e) => change({code: e.target.value.slice(0, 3)})} className={field} />
          <label htmlFor="mark-name">Name</label>
          <input id="mark-name" value={String(mark.name ?? '')} onChange={(e) => change({name: e.target.value.slice(0, 40)})} className={field} />
          <label htmlFor="mark-finish">Floor</label>
          <input id="mark-finish" value={String(mark.finish ?? '')} placeholder="e.g. parketta" onChange={(e) => change({finish: e.target.value.slice(0, 40)})} className={field} />
          <label htmlFor="mark-area">Area, m²</label>
          <input
            id="mark-area"
            inputMode="decimal"
            defaultValue={mark.area == null ? '' : String(mark.area).replace('.', ',')}
            key={`${selected.kind}${selected.index}`}
            onBlur={(e) => change({area: number(e.target.value)})}
            placeholder="as the plan states it"
            className={field}
          />
        </div>
      )}
      {selected.kind === 'doors' && (
        <div className="flex items-center gap-2 text-[11px] text-slate-300">
          {length(mark.hinge as Pt, mark.jamb as Pt)} wide
          <button onClick={() => change({side: -(mark.side as number)})} className="ml-auto flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[10px]">
            <FlipHorizontal2 className="w-3 h-3" /> Opens the other way
          </button>
        </div>
      )}
      {selected.kind === 'windows' && (
        <div className="grid grid-cols-[4rem_1fr] gap-1.5 items-center text-[10px] text-slate-400">
          <span>Width</span>
          <span className="text-[11px] text-slate-200">{length(mark.a as Pt, mark.b as Pt)}</span>
          <label htmlFor="mark-kind">Kind</label>
          <select id="mark-kind" value={String(mark.kind)} onChange={(e) => change({kind: e.target.value})} className={field}>
            <option value="window">Window</option>
            <option value="glazedDoor">Glazed door</option>
          </select>
          <label htmlFor="mark-height">Height, cm</label>
          <input id="mark-height" inputMode="numeric" value={String(mark.height ?? (mark.kind === 'glazedDoor' ? 225 : 150))} onChange={(e) => change({height: Number(e.target.value) || undefined})} className={field} />
          {mark.kind !== 'glazedDoor' && (
            <>
              <label htmlFor="mark-sill">Sill, cm</label>
              <input id="mark-sill" inputMode="numeric" value={String(mark.sill ?? 90)} onChange={(e) => change({sill: Number(e.target.value)})} className={field} />
            </>
          )}
        </div>
      )}
      {selected.kind === 'fixtures' && (
        <select value={String(mark.type)} onChange={(e) => change({type: e.target.value})} aria-label="Fitting" className={`${field} w-full`}>
          {(Object.keys(FIXTURE_NAMES) as FixtureType[]).map((t) => (
            <option key={t} value={t}>
              {FIXTURE_NAMES[t]}
            </option>
          ))}
        </select>
      )}
    </div>
  );
};

/** Every mark, by kind, each to select. */
export const MarksList: React.FC<{marks: Marks; selected: Selection; select: (selection: Selection) => void}> = ({marks, selected, select}) => {
  const rows: [MarkKind, string, (i: number) => string][] = [
    ['rooms', 'Rooms', (i) => `${marks.rooms[i].code} ${marks.rooms[i].name}${marks.rooms[i].area ? ` · ${String(marks.rooms[i].area).replace('.', ',')} m²` : ''}`],
    ['terraces', 'Terraces', (i) => `${marks.terraces[i].code} ${marks.terraces[i].name}`],
    ['doors', 'Doors', (i) => `door ${i + 1}`],
    ['windows', 'Windows', (i) => `${marks.windows[i].kind === 'glazedDoor' ? 'glazed door' : 'window'} ${i + 1}`],
    ['fixtures', 'Fittings', (i) => FIXTURE_NAMES[marks.fixtures[i].type]],
  ];
  return (
    <div className="space-y-1.5 text-[10px]">
      {rows.map(([kind, label, describe]) =>
        marks[kind].length ? (
          <div key={kind}>
            <div className="text-slate-500 uppercase tracking-wider font-mono">
              {label} · {marks[kind].length}
            </div>
            <div className="flex flex-wrap gap-1 mt-0.5">
              {marks[kind].map((_, i) => (
                <button
                  key={i}
                  onClick={() => select({kind, index: i})}
                  className={`px-1.5 py-0.5 rounded border ${selected?.kind === kind && selected.index === i ? 'border-rose-600 bg-rose-950/60 text-rose-100' : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-600'}`}
                >
                  {describe(i)}
                </button>
              ))}
            </div>
          </div>
        ) : null,
      )}
    </div>
  );
};
