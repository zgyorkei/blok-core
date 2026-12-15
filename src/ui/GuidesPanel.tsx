/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The guides of a project, listed: drawn or added, labelled, placed and
 * sized to the centimetre, turned, and removed. A guide can also be laid
 * along an edge of the selected piece, so others line up with it.
 */

import React, {useState} from 'react';
import {Crosshair, MoveHorizontal, PenLine, Plus, RotateCw, Trash2} from 'lucide-react';
import {Guide} from '../types/guides';
import {Item} from '../types/items';
import {Point2D} from '../types/floorplan';
import {
  ANGLE_OF_KIND,
  clampGuideLength,
  fitToRoom,
  GUIDE_REACH_M,
  GuideKind,
  guideThroughPiece,
  MAX_GUIDES,
  newGuide,
  normaliseGuideAngle,
  sidesOf,
  wallDistances,
} from '../data/guides';
import {GUIDE_COLOUR, guideCaption} from './plan/GuideLayer';

interface Props {
  guides: Guide[];
  onChange: (guides: Guide[]) => void;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  showGuides: boolean;
  onShowGuides: (show: boolean) => void;
  snapToGuides: boolean;
  onSnapToGuides: (snap: boolean) => void;
  /** The piece picked on the plan, to lay guides along. */
  piece: Item | null;
  /** Where a new guide goes: through the picked piece or room, or the middle of the flat. */
  placeAt: Point2D;
  /** Drawing one on the plan, which only the 2D plan can do. */
  drawing: boolean;
  onDraw: () => void;
  canDraw: boolean;
}

const m = (value: number) => value.toFixed(2).replace('.', ',');

/** A number typed in, taken when the field is left or Enter is pressed. */
const NumberField: React.FC<{label: string; value: number; unit: string; onCommit: (value: number) => void; testId?: string}> = ({
  label,
  value,
  unit,
  onCommit,
  testId,
}) => {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const parsed = Number.parseFloat(draft.replace(',', '.'));
    setDraft(null);
    if (Number.isFinite(parsed)) onCommit(parsed);
  };
  return (
    <label className="flex items-center gap-1 text-[11px] text-slate-400">
      {label}
      <input
        value={draft ?? (unit === '°' ? String(Number(value.toFixed(2))).replace('.', ',') : m(value))}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
          if (event.key === 'Escape') {
            setDraft(null);
            event.currentTarget.blur();
          }
        }}
        inputMode="decimal"
        aria-label={`${label} (${unit})`}
        data-testid={testId}
        className="w-14 px-1.5 py-1 rounded bg-slate-950 border border-slate-800 font-mono text-slate-200 focus:outline-none focus:border-cyan-700"
      />
      {unit}
    </label>
  );
};

export const GuidesPanel: React.FC<Props> = ({
  guides,
  onChange,
  selectedId,
  onSelect,
  showGuides,
  onShowGuides,
  snapToGuides,
  onSnapToGuides,
  piece,
  placeAt,
  drawing,
  onDraw,
  canDraw,
}) => {
  const full = guides.length >= MAX_GUIDES;
  const add = (guide: Guide) => {
    if (full) return;
    onChange([...guides, guide]);
    onSelect(guide.id);
    onShowGuides(true);
  };
  const reach = (value: number) => Math.max(-GUIDE_REACH_M, Math.min(GUIDE_REACH_M, value));
  const replace = (id: string, next: (guide: Guide) => Guide) => onChange(guides.map((g) => (g.id === id ? next(g) : g)));
  const update = (id: string, patch: Partial<Guide>) =>
    replace(id, (g) => ({
      ...g,
      ...patch,
      ...(patch.x !== undefined ? {x: reach(patch.x)} : {}),
      ...(patch.y !== undefined ? {y: reach(patch.y)} : {}),
      ...(patch.angle !== undefined ? {angle: normaliseGuideAngle(patch.angle)} : {}),
      ...(patch.length !== undefined ? {length: clampGuideLength(patch.length)} : {}),
    }));
  const remove = (id: string) => {
    onChange(guides.filter((g) => g.id !== id));
    if (selectedId === id) onSelect(null);
  };

  return (
    <div className="h-full overflow-y-auto p-4 space-y-4 text-slate-300" data-testid="guides-panel">
      <div>
        <div className="flex items-center gap-2 text-sm font-bold text-white">
          <Crosshair className="w-4 h-4 text-cyan-400" /> Guides
          <span className="ml-auto text-[10px] font-mono text-slate-500">{guides.length}</span>
        </div>
        <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
          Lines over the plan to place items by. Draw one on the plan, or add one that runs wall to wall. Drag a guide to
          move it, drag an end to stretch or swing it, and turn it by its round handle or with R. A piece you drag near a
          guide snaps its edge or centre onto it.
        </p>
      </div>

      <div className="space-y-2">
        <button
          onClick={onDraw}
          disabled={(full || !canDraw) && !drawing}
          aria-pressed={drawing}
          title={canDraw ? 'Draw a guide on the plan (G)' : 'Guides are drawn on the 2D plan'}
          className={`w-full flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-40 ${
            drawing ? 'bg-cyan-700 text-white' : 'bg-cyan-950/70 border border-cyan-800 text-cyan-100 hover:bg-cyan-900/70'
          }`}
        >
          <PenLine className="w-3.5 h-3.5" /> {drawing ? 'Drawing… (Esc to stop)' : 'Draw on the plan'}
        </button>
        {drawing && (
          <p className="text-[10px] text-cyan-200/80 leading-relaxed" data-testid="guide-draw-hint">
            Press where it starts and drag to where it ends; Shift keeps it to 15° steps. A click without a drag lays one
            wall to wall through that point.
          </p>
        )}
        <div className="flex flex-wrap gap-1.5">
          {(['horizontal', 'vertical', 'angled'] as GuideKind[]).map((kind) => (
            <button
              key={kind}
              onClick={() => add(newGuide(placeAt, ANGLE_OF_KIND[kind]))}
              disabled={full}
              title={`A ${kind} guide, wall to wall through the selected piece or room`}
              className="flex items-center gap-1 px-2 py-1 rounded-md bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-[11px] text-slate-100"
            >
              <Plus className="w-3 h-3" /> {kind[0].toUpperCase() + kind.slice(1)}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-1.5 text-[11px]">
        <label className="flex items-center gap-1.5 cursor-pointer">
          <input type="checkbox" checked={showGuides} onChange={() => onShowGuides(!showGuides)} className="accent-cyan-500" />
          Show the guides on the plan
        </label>
        <label className="flex items-center gap-1.5 cursor-pointer">
          <input type="checkbox" checked={snapToGuides} onChange={() => onSnapToGuides(!snapToGuides)} className="accent-cyan-500" />
          Snap items to them while dragging
        </label>
      </div>

      {piece && (
        <div className="p-3 rounded-lg bg-slate-900 border border-slate-800 space-y-2">
          <div className="text-[10px] font-mono uppercase text-slate-500">Along the selected piece · {piece.name.slice(0, 40)}</div>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['front', 'Front'],
                ['back', 'Back'],
                ['left', 'Side'],
                ['right', 'Other side'],
                ['centre-across', 'Centre, across'],
                ['centre-deep', 'Centre, front to back'],
              ] as const
            ).map(([side, label]) => (
              <button
                key={side}
                onClick={() => add(guideThroughPiece(piece, side))}
                disabled={full}
                className="px-2 py-1 rounded-md bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-[11px] text-slate-100"
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {guides.length === 0 ? (
        <p className="text-[11px] text-slate-500">No guides yet.</p>
      ) : (
        <ul className="space-y-2">
          {guides.map((guide) => {
            const walls = wallDistances(guide);
            const [aheadSide, behindSide] = sidesOf(guide);
            const picked = guide.id === selectedId;
            return (
              <li
                key={guide.id}
                data-guide-row={guide.id}
                onClick={() => onSelect(guide.id)}
                className={`p-2.5 rounded-lg border space-y-2 cursor-pointer ${
                  picked ? 'bg-fuchsia-950/30 border-fuchsia-800/70' : 'bg-slate-900 border-slate-800 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center gap-2">
                  <span className="w-2 h-6 rounded-sm shrink-0" style={{background: GUIDE_COLOUR}} />
                  <input
                    value={guide.label ?? ''}
                    placeholder={guideCaption({...guide, label: undefined})}
                    onChange={(event) => update(guide.id, {label: event.target.value.slice(0, 60) || undefined})}
                    aria-label="Guide label"
                    className="flex-1 min-w-0 px-1.5 py-1 rounded bg-slate-950 border border-slate-800 text-[11px] text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-cyan-700"
                  />
                  <button
                    onClick={(event) => {
                      event.stopPropagation();
                      remove(guide.id);
                    }}
                    title="Remove this guide"
                    aria-label="Remove guide"
                    className="p-1 rounded text-slate-400 hover:text-rose-300 hover:bg-slate-800"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
                  <NumberField label="x" value={guide.x} unit="m" onCommit={(x) => update(guide.id, {x})} testId="guide-x" />
                  <NumberField label="y" value={guide.y} unit="m" onCommit={(y) => update(guide.id, {y})} testId="guide-y" />
                  <NumberField label="length" value={guide.length} unit="m" onCommit={(length) => update(guide.id, {length})} testId="guide-length" />
                  <NumberField label="angle" value={guide.angle} unit="°" onCommit={(angle) => update(guide.id, {angle})} testId="guide-angle" />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    onClick={(event) => {
                      event.stopPropagation();
                      replace(guide.id, fitToRoom);
                    }}
                    disabled={!walls}
                    title={walls ? 'Stretch it from wall to wall of the room it is in' : 'It is not in a room'}
                    className="flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-[10px] text-slate-200"
                  >
                    <MoveHorizontal className="w-3 h-3" /> Wall to wall
                  </button>
                  <button
                    onClick={(event) => {
                      event.stopPropagation();
                      update(guide.id, {angle: guide.angle + 90});
                    }}
                    title="Turn it a quarter turn about its middle"
                    className="flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[10px] text-slate-200"
                  >
                    <RotateCw className="w-3 h-3" /> Turn 90°
                  </button>
                </div>
                {walls && (
                  <div className="text-[10px] text-slate-500" data-testid="guide-walls">
                    In {walls.room.code} {walls.room.name}, its middle is{' '}
                    {[
                      walls.ahead !== null ? `${m(walls.ahead)} m from the wall ${aheadSide}` : null,
                      walls.behind !== null ? `${m(walls.behind)} m from the wall ${behindSide}` : null,
                    ]
                      .filter(Boolean)
                      .join(' and ')}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {guides.length > 1 && (
        <button
          onClick={() => {
            onChange([]);
            onSelect(null);
          }}
          className="text-[11px] text-slate-400 hover:text-rose-300"
        >
          Remove all {guides.length} guides
        </button>
      )}
    </div>
  );
};
