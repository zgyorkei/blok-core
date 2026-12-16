/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The walls, to change on the plan (blok-core/src/data/wallEdits.ts), while "Edit
 * walls" is on: every wall's centre line shown, the terrace edge's too; a
 * wall picked by a click, moved whole by its middle or by its body, an end
 * dragged to stretch or swing it, landing on another wall's end or line
 * within reach, else on the centimetre (Alt: the millimetre; Shift: 15°
 * steps). With a kind chosen to draw, a press and drag lays a new wall.
 * Delete takes the picked wall out, the arrows nudge it, Ctrl+Z and Ctrl+Y
 * undo and redo.
 */

import React, {useCallback, useEffect, useRef, useState} from 'react';
import {wallFootprint} from '../../data/footprints';
import {METERS_TO_SVG} from '../../data/planScale';
import {MIN_WALL_LENGTH, movedWall, snapEnd, wallLength, WallType} from '../../data/wallEdits';
import {Point2D, WallSegment} from '../../types/floorplan';

const LINE = '#f0abfc';
const PICKED = '#e879f9';
const DRAFT = '#fb923c';
/** How near, on screen, an end must come to another wall to land on it. */
const REACH_PX = 10;

type Grip = 'body' | 'start' | 'end';

interface Props {
  walls: WallSegment[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  toSvgX: (m: number) => number;
  toSvgY: (m: number) => number;
  zoom: number;
  /** The plan point under a screen point. */
  toPlan: (clientX: number, clientY: number) => Point2D;
  /** A drag: one step of the history however long it runs. */
  begin: () => void;
  preview: (next: (walls: WallSegment[]) => WallSegment[]) => void;
  end: () => void;
  change: (next: (walls: WallSegment[]) => WallSegment[]) => void;
  onRemove: (id: string) => void;
  onUndo: () => void;
  onRedo: () => void;
  /** The kind of wall a press and drag lays, or null to pick and move. */
  drawing: WallType | null;
  onDrawn: (start: Point2D, end: Point2D) => void;
}

const metres = (value: number) => `${value.toFixed(2).replace('.', ',')} m`;

export const WallEditLayer: React.FC<Props> = (props) => {
  const {walls, selectedId, onSelect, toSvgX, toSvgY, zoom, toPlan, drawing} = props;
  const live = useRef(props);
  live.current = props;
  const detach = useRef<(() => void) | null>(null);
  const [draft, setDraft] = useState<{start: Point2D; end: Point2D} | null>(null);

  const stop = useCallback(() => {
    detach.current?.();
    detach.current = null;
  }, []);
  useEffect(() => () => detach.current?.(), []);

  const follow = (pointerId: number, move: (e: PointerEvent) => void, done: (e: PointerEvent | null) => void) => {
    const up = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      stop();
      done(e);
    };
    const cancel = () => {
      stop();
      done(null);
    };
    const moved = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      if (e.buttons === 0) return up(e);
      move(e);
    };
    window.addEventListener('pointermove', moved);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('blur', cancel);
    detach.current = () => {
      window.removeEventListener('pointermove', moved);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('blur', cancel);
    };
  };

  const reach = () => REACH_PX / (live.current.zoom * METERS_TO_SVG);

  /** Takes hold of a wall by its body or an end. */
  const grab = (event: React.PointerEvent, wall: WallSegment, grip: Grip) => {
    if (event.button !== 0 || drawing) return;
    event.stopPropagation();
    event.preventDefault();
    onSelect(wall.id);
    const origin = toPlan(event.clientX, event.clientY);
    const start = wall;
    live.current.begin();
    follow(
      event.pointerId,
      (e) => {
        const at = live.current.toPlan(e.clientX, e.clientY);
        const grid = e.altKey ? 0.001 : 0.01;
        if (grip === 'body') {
          const placed = movedWall(start, at.x - origin.x, at.y - origin.y, grid);
          live.current.preview((current) => current.map((w) => (w.id === start.id ? {...w, ...placed} : w)));
          return;
        }
        const fixed = grip === 'start' ? start.end : start.start;
        const {point} = snapEnd(at, live.current.walls, {exclude: start.id, reach: reach(), grid, from: fixed, along: e.shiftKey});
        if (Math.hypot(point.x - fixed.x, point.y - fixed.y) < MIN_WALL_LENGTH) return;
        live.current.preview((current) => current.map((w) => (w.id === start.id ? {...w, [grip]: point} : w)));
      },
      () => live.current.end(),
    );
  };

  /** Lays a new wall from a press to where it is let go. */
  const lay = (event: React.PointerEvent) => {
    if (event.button !== 0 || !drawing) return;
    event.stopPropagation();
    event.preventDefault();
    const first = snapEnd(toPlan(event.clientX, event.clientY), live.current.walls, {reach: reach(), grid: event.altKey ? 0.001 : 0.01}).point;
    let last = first;
    setDraft({start: first, end: first});
    follow(
      event.pointerId,
      (e) => {
        last = snapEnd(live.current.toPlan(e.clientX, e.clientY), live.current.walls, {
          reach: reach(),
          grid: e.altKey ? 0.001 : 0.01,
          from: first,
          along: e.shiftKey,
        }).point;
        setDraft({start: first, end: last});
      },
      (e) => {
        setDraft(null);
        if (e && Math.hypot(last.x - first.x, last.y - first.y) >= MIN_WALL_LENGTH) live.current.onDrawn(first, last);
      },
    );
  };

  // The picked wall: arrows nudge it a centimetre (Shift: ten), Delete takes it out, Escape lets it go.
  // Ctrl+Z / Ctrl+Y (or Ctrl+Shift+Z) undo and redo while the walls are being edited.
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable)) return;
      const {selectedId: picked, change, onRemove, onUndo, onRedo} = live.current;
      if ((event.ctrlKey || event.metaKey) && (event.key === 'z' || event.key === 'Z')) {
        if (event.shiftKey) onRedo();
        else onUndo();
      } else if ((event.ctrlKey || event.metaKey) && (event.key === 'y' || event.key === 'Y')) {
        onRedo();
      } else if (event.ctrlKey || event.metaKey || event.altKey) {
        return;
      } else if (picked && (event.key === 'Delete' || event.key === 'Backspace')) {
        onRemove(picked);
      } else if (event.key === 'Escape') {
        live.current.onSelect(null);
      } else {
        const step = event.shiftKey ? 0.1 : 0.01;
        const moves: Record<string, [number, number]> = {ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step]};
        if (!picked || !moves[event.key]) return;
        const [dx, dy] = moves[event.key];
        change((current) => current.map((w) => (w.id === picked ? {...w, ...movedWall(w, dx, dy, 0.001)} : w)));
      }
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener('keydown', handler, true);
    return () => window.removeEventListener('keydown', handler, true);
  }, []);

  const px = 1 / zoom;
  const poly = (points: Point2D[]) => points.map((p) => `${toSvgX(p.x)},${toSvgY(p.y)}`).join(' ');
  const picked = walls.find((wall) => wall.id === selectedId) ?? null;

  return (
    <g id="layer-wall-edit" data-testid="wall-edit-layer">
      {/* Where a new wall is laid: anywhere on the plan. */}
      {drawing && (
        <rect x={-100000} y={-100000} width={200000} height={200000} fill="transparent" style={{cursor: 'crosshair'}}
          onPointerDown={lay} onMouseDown={(event) => event.stopPropagation()} data-testid="wall-draw-surface" />
      )}
      {walls.map((wall) => {
        const isPicked = wall.id === selectedId;
        return (
          <g key={wall.id} data-edit-wall={wall.id}>
            <polygon points={poly(wallFootprint(wall.start, wall.end, wall.thickness))} fill={isPicked ? PICKED : 'transparent'} fillOpacity={isPicked ? 0.28 : 0}
              stroke={isPicked ? PICKED : 'none'} strokeWidth={1.5} vectorEffect="non-scaling-stroke"
              style={{cursor: drawing ? 'crosshair' : 'move'}} pointerEvents={drawing ? 'none' : 'all'}
              onPointerDown={(event) => grab(event, wall, 'body')} onMouseDown={(event) => event.stopPropagation()} />
            <line x1={toSvgX(wall.start.x)} y1={toSvgY(wall.start.y)} x2={toSvgX(wall.end.x)} y2={toSvgY(wall.end.y)}
              stroke={isPicked ? PICKED : LINE} strokeWidth={isPicked ? 1.6 : 1} strokeDasharray={isPicked ? undefined : '4,3'}
              vectorEffect="non-scaling-stroke" strokeOpacity={0.85} pointerEvents="none" />
            {/* A thin wall is hard to hit by its body: a wider line along it. */}
            <line x1={toSvgX(wall.start.x)} y1={toSvgY(wall.start.y)} x2={toSvgX(wall.end.x)} y2={toSvgY(wall.end.y)}
              stroke="transparent" strokeWidth={12} vectorEffect="non-scaling-stroke" style={{cursor: 'move'}} pointerEvents={drawing ? 'none' : 'stroke'}
              onPointerDown={(event) => grab(event, wall, 'body')} onMouseDown={(event) => event.stopPropagation()}>
              <title>{`${wall.id}: click to pick it, drag to move it`}</title>
            </line>
          </g>
        );
      })}
      {picked && !drawing && (
        <g data-testid="wall-picked">
          {(['start', 'end'] as const).map((grip) => (
            <rect key={grip} x={toSvgX(picked[grip].x) - 5 * px} y={toSvgY(picked[grip].y) - 5 * px} width={10 * px} height={10 * px} rx={2 * px}
              fill={PICKED} stroke="#0f172a" strokeWidth={1.5 * px} style={{cursor: 'crosshair'}} data-grip={grip}
              onPointerDown={(event) => grab(event, picked, grip)} onMouseDown={(event) => event.stopPropagation()}>
              <title>Drag to stretch or swing it: it lands on another wall&apos;s end or line nearby; Shift keeps it to 15° steps, Alt to the millimetre</title>
            </rect>
          ))}
          <Chip at={{x: (picked.start.x + picked.end.x) / 2, y: (picked.start.y + picked.end.y) / 2}} text={metres(wallLength(picked))} colour={PICKED} toSvgX={toSvgX} toSvgY={toSvgY} px={px} />
        </g>
      )}
      {draft && (
        <g pointerEvents="none" data-testid="wall-draft">
          <line x1={toSvgX(draft.start.x)} y1={toSvgY(draft.start.y)} x2={toSvgX(draft.end.x)} y2={toSvgY(draft.end.y)}
            stroke={DRAFT} strokeWidth={3} vectorEffect="non-scaling-stroke" />
          <Chip at={draft.end} text={metres(wallLength(draft))} colour={DRAFT} toSvgX={toSvgX} toSvgY={toSvgY} px={px} />
        </g>
      )}
    </g>
  );
};

function Chip({at, text, colour, toSvgX, toSvgY, px}: {at: Point2D; text: string; colour: string; toSvgX: (m: number) => number; toSvgY: (m: number) => number; px: number}) {
  const width = text.length * 6.6 + 10;
  return (
    <g transform={`translate(${toSvgX(at.x)}, ${toSvgY(at.y) - 14 * px}) scale(${px})`} pointerEvents="none">
      <rect x={-width / 2} y={-8} width={width} height={16} rx={3} fill="#0f172a" fillOpacity={0.9} stroke={colour} strokeWidth={0.8} />
      <text x={0} y={4} fontSize={11} textAnchor="middle" fontFamily="ui-monospace, monospace" fill={colour}>
        {text}
      </text>
    </g>
  );
}
