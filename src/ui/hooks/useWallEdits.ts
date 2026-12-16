/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The open project's walls as changed (blok-core/src/data/wallEdits.ts), with undo and
 * redo, and the active plan kept in step: every view reads the walls from
 * APARTMENT_DATA, and the caches on it (the terrace edge, the sun's blockers,
 * the closing walls) are made afresh from each new plan.
 */

import {useCallback, useMemo, useRef, useState} from 'react';
import {APARTMENT_DATA, setActivePlan} from '../../data/floorplanData';
import {withWalls} from '../../data/wallEdits';
import {FloorPlanModel, WallSegment} from '../../types/floorplan';

/** How many steps back undo goes. */
const HISTORY = 100;

type Walls = WallSegment[] | null;

export interface UseWallEditsResult {
  /** The walls as changed; null while they are the drawing's. */
  edited: Walls;
  /** The walls in use: the changed ones, or the drawing's. */
  walls: WallSegment[];
  /** The plan with them, the one every view draws. */
  plan: FloorPlanModel;
  /** Applies a change as one step of the history. */
  change: (next: (walls: WallSegment[]) => WallSegment[]) => void;
  /** A drag: begun once, moved as often as it likes, ended once, a single step to undo. */
  begin: () => void;
  preview: (next: (walls: WallSegment[]) => WallSegment[]) => void;
  end: () => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  /** Back to the walls as read from the drawing, as a step that can be undone. */
  reset: () => void;
}

export function useWallEdits(base: FloorPlanModel, initial: Walls): UseWallEditsResult {
  const [state, setState] = useState<{edited: Walls; past: Walls[]; future: Walls[]}>({edited: initial, past: [], future: []});
  const gesture = useRef<{before: Walls; moved: boolean} | null>(null);

  const record = useCallback((next: Walls) => {
    setState((current) => ({edited: next, past: [...current.past, current.edited].slice(-HISTORY), future: []}));
  }, []);

  const walls = state.edited ?? base.walls;
  const plan = useMemo(() => withWalls(base, state.edited), [base, state.edited]);
  // Set while rendering, before any view below reads it.
  if (APARTMENT_DATA !== plan) setActivePlan(plan);

  const change = useCallback(
    (next: (walls: WallSegment[]) => WallSegment[]) => setState((current) => {
      const result = next(current.edited ?? base.walls);
      return {edited: result, past: [...current.past, current.edited].slice(-HISTORY), future: []};
    }),
    [base],
  );

  const begin = useCallback(() => {
    setState((current) => {
      gesture.current = {before: current.edited, moved: false};
      return current;
    });
  }, []);

  const preview = useCallback(
    (next: (walls: WallSegment[]) => WallSegment[]) => {
      if (gesture.current) gesture.current.moved = true;
      setState((current) => ({...current, edited: next(current.edited ?? base.walls)}));
    },
    [base],
  );

  const end = useCallback(() => {
    const started = gesture.current;
    gesture.current = null;
    if (!started?.moved) return;
    setState((current) => ({edited: current.edited, past: [...current.past, started.before].slice(-HISTORY), future: []}));
  }, []);

  const undo = useCallback(
    () =>
      setState((current) =>
        current.past.length
          ? {edited: current.past[current.past.length - 1], past: current.past.slice(0, -1), future: [current.edited, ...current.future]}
          : current,
      ),
    [],
  );

  const redo = useCallback(
    () =>
      setState((current) =>
        current.future.length
          ? {edited: current.future[0], past: [...current.past, current.edited], future: current.future.slice(1)}
          : current,
      ),
    [],
  );

  const reset = useCallback(() => record(null), [record]);

  return {
    edited: state.edited,
    walls,
    plan,
    change,
    begin,
    preview,
    end,
    undo,
    redo,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
    reset,
  };
}
