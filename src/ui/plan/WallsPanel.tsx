/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The Walls tab: changing the plan's walls once it is in use, when something
 * the drawing got wrong comes to light (blok-core/src/data/wallEdits.ts). Edit walls
 * picks and drags them on the plan; here the picked one's kind, thickness and
 * bearing are set, or it is taken out; a new one is drawn; every step can be
 * undone, and the walls as read from the drawing are one click away. The list
 * puts the shortest first, where a misread usually is.
 */

import {useEffect, useState} from 'react';
import {PenLine, Redo2, RotateCcw, Trash2, Undo2} from 'lucide-react';
import {changeWall, MAX_THICKNESS, MIN_THICKNESS, retypeWall, WALL_KINDS, wallChanges, wallLength, WallType} from '../../data/wallEdits';
import {UseWallEditsResult} from '../hooks/useWallEdits';
import {WallSegment} from '../../types/floorplan';

interface Props {
  edits: UseWallEditsResult;
  /** The walls as read from the drawing. */
  original: WallSegment[];
  editing: boolean;
  onEditing: (editing: boolean) => void;
  /** Editing is done on the 2D plan. */
  canEdit: boolean;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  drawing: WallType | null;
  onDrawing: (kind: WallType | null) => void;
  onRemove: (id: string) => void;
}

const cm = (metres: number) => Math.round(metres * 1000) / 10;
const KINDS = Object.keys(WALL_KINDS) as WallType[];
/** Shorter than this, a wall is likely a misread: a tick, a post, a symbol. */
const SHORT = 0.2;

export function WallsPanel({edits, original, editing, onEditing, canEdit, selectedId, onSelect, drawing, onDrawing, onRemove}: Props) {
  const [kind, setKind] = useState<WallType>('interior_partition');
  const picked = edits.walls.find((wall) => wall.id === selectedId) ?? null;
  const counts = wallChanges(original, edits.edited);
  const changes = counts.changed + counts.added + counts.removed;
  const listed = [...edits.walls].sort((a, b) => wallLength(a) - wallLength(b));

  return (
    <div className="h-full overflow-y-auto p-4 space-y-4" data-testid="walls-panel">
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-mono uppercase tracking-wide text-fuchsia-300">Walls ({edits.walls.length})</span>
          <div className="flex items-center gap-1">
            <button onClick={edits.undo} disabled={!edits.canUndo} title="Undo (Ctrl+Z)" className="p-1 rounded text-slate-300 hover:text-white disabled:opacity-30" data-testid="walls-undo">
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button onClick={edits.redo} disabled={!edits.canRedo} title="Redo (Ctrl+Y)" className="p-1 rounded text-slate-300 hover:text-white disabled:opacity-30" data-testid="walls-redo">
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
        <p className="text-[11px] text-slate-400 leading-snug">
          Change the walls when something the drawing got wrong comes to light. Click a wall on the plan to pick it, drag it to move it or its ends to stretch it:
          they land on another wall&apos;s end or line nearby. Delete takes it out. The walls as read from the drawing are kept, so they can be had back.
        </p>
        <button
          onClick={() => onEditing(!editing)}
          disabled={!canEdit}
          className={`w-full flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border ${
            editing ? 'bg-fuchsia-700 border-fuchsia-400 text-white' : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
          } disabled:opacity-50`}
          data-testid="walls-edit-toggle"
        >
          <PenLine className="w-3.5 h-3.5" />
          {!canEdit ? 'Edit walls on the 2D plan' : editing ? 'Done editing walls' : 'Edit walls'}
        </button>
      </div>

      {editing && (
        <div className="rounded-lg border border-slate-800 bg-slate-950/50 p-2.5 space-y-2">
          <div className="text-[10px] font-mono uppercase tracking-wide text-slate-400">Draw a wall</div>
          <div className="flex items-center gap-2">
            <select value={kind} onChange={(event) => setKind(event.target.value as WallType)} className="flex-1 px-2 py-1 rounded bg-slate-950 border border-slate-700 text-[11px] text-slate-200" aria-label="Kind of wall to draw">
              {KINDS.map((value) => (
                <option key={value} value={value}>
                  {WALL_KINDS[value].label}, {cm(WALL_KINDS[value].thickness)} cm
                </option>
              ))}
            </select>
            <button
              onClick={() => onDrawing(drawing ? null : kind)}
              className={`px-2.5 py-1 rounded text-[11px] font-semibold border ${drawing ? 'bg-orange-600 border-orange-400 text-white' : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'}`}
              data-testid="walls-draw"
            >
              {drawing ? 'Drawing…' : 'Draw'}
            </button>
          </div>
          {drawing && <p className="text-[10px] text-slate-500">Press where it starts and drag to where it ends; Shift keeps it to 15° steps.</p>}
        </div>
      )}

      {picked && (
        <WallForm key={picked.id} wall={picked} original={original.find((wall) => wall.id === picked.id) ?? null} edits={edits} onRemove={onRemove} />
      )}

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] text-slate-500" data-testid="walls-changes">
            {changes === 0 ? 'As read from the drawing.' : `${counts.changed} changed · ${counts.added} added · ${counts.removed} taken out`}
          </span>
          {edits.edited && (
            <button onClick={edits.reset} className="flex items-center gap-1 text-[10px] text-slate-400 hover:text-white" title="Every change undone at once; this too can be undone" data-testid="walls-reset">
              <RotateCcw className="w-3 h-3" /> Back to the drawing&apos;s
            </button>
          )}
        </div>
        <ul className="space-y-0.5" data-testid="walls-list">
          {listed.map((wall) => {
            const length = wallLength(wall);
            return (
              <li key={wall.id}>
                <button
                  onClick={() => onSelect(wall.id === selectedId ? null : wall.id)}
                  className={`w-full flex items-center gap-2 px-2 py-1 rounded text-left text-[11px] ${
                    wall.id === selectedId ? 'bg-fuchsia-950/60 text-fuchsia-100' : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <span className="font-mono text-slate-500 w-14 shrink-0 truncate">{wall.id}</span>
                  <span className="flex-1 truncate">{WALL_KINDS[wall.type].label}</span>
                  <span className={`font-mono ${length < SHORT ? 'text-amber-300' : 'text-slate-400'}`} title={length < SHORT ? 'Very short: a misread, perhaps' : undefined}>
                    {cm(length)} × {cm(wall.thickness)} cm
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

function WallForm({wall, original, edits, onRemove}: {wall: WallSegment; original: WallSegment | null; edits: UseWallEditsResult; onRemove: (id: string) => void}) {
  const [thickness, setThickness] = useState(String(cm(wall.thickness)));
  useEffect(() => setThickness(String(cm(wall.thickness))), [wall.thickness]);
  const commitThickness = () => {
    const value = Number(thickness.replace(',', '.')) / 100;
    if (!Number.isFinite(value) || value <= 0) return setThickness(String(cm(wall.thickness)));
    const clamped = Math.max(MIN_THICKNESS, Math.min(MAX_THICKNESS, value));
    if (Math.abs(clamped - wall.thickness) > 1e-6) edits.change((walls) => changeWall(walls, wall.id, {thickness: clamped}));
    setThickness(String(cm(clamped)));
  };
  const at = (p: {x: number; y: number}) => `${p.x.toFixed(2)}, ${p.y.toFixed(2)}`;

  return (
    <div className="rounded-lg border border-fuchsia-900/70 bg-fuchsia-950/20 p-2.5 space-y-2" data-testid="wall-form">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-semibold text-slate-100">
          {wall.id} <span className="font-normal text-slate-400">· {(wallLength(wall)).toFixed(2).replace('.', ',')} m long</span>
        </span>
        <button onClick={() => onRemove(wall.id)} className="flex items-center gap-1 px-2 py-0.5 rounded bg-rose-900/60 hover:bg-rose-800 text-[11px] text-rose-100" data-testid="wall-remove">
          <Trash2 className="w-3 h-3" /> Take it out
        </button>
      </div>
      <label className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
        Kind
        <select
          value={wall.type}
          onChange={(event) => edits.change((walls) => retypeWall(walls, wall.id, event.target.value as WallType))}
          className="px-2 py-1 rounded bg-slate-950 border border-slate-700 text-[11px] text-slate-200"
          data-testid="wall-kind"
        >
          {KINDS.map((value) => (
            <option key={value} value={value}>
              {WALL_KINDS[value].label}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
        Thickness
        <span className="flex items-center gap-1">
          <input
            value={thickness}
            onChange={(event) => setThickness(event.target.value)}
            onBlur={commitThickness}
            onKeyDown={(event) => {
              if (event.key === 'Enter') (event.target as HTMLInputElement).blur();
            }}
            inputMode="decimal"
            className="w-16 px-2 py-1 rounded bg-slate-950 border border-slate-700 text-[11px] text-slate-200 text-right"
            data-testid="wall-thickness"
          />
          cm
        </span>
      </label>
      <label className="flex items-center gap-1.5 text-[11px] text-slate-300">
        <input
          type="checkbox"
          checked={wall.isLoadBearing}
          onChange={(event) => edits.change((walls) => changeWall(walls, wall.id, {isLoadBearing: event.target.checked}))}
          className="accent-fuchsia-500"
        />
        Load-bearing
      </label>
      {wall.typedBy && (
        <p className="text-[10px] text-slate-500 leading-snug" data-testid="wall-typed-by">
          {wall.typedBy === 'layer' && wall.layer
            ? `As the drawing's layer it is drawn on says: ${wall.layer}.`
            : 'Told by its fill and thickness on the drawing, which had no layer for it.'}
        </p>
      )}
      <div className="text-[10px] font-mono text-slate-500">
        from {at(wall.start)} to {at(wall.end)} m
        {!original && <span className="ml-1 text-fuchsia-300">· added here</span>}
      </div>
    </div>
  );
}
