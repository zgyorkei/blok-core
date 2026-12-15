/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Pinch-to-zoom, for both kinds of pinch.
 *
 * A touchscreen pinch is two touch pointers whose separation changes. A
 * trackpad pinch is not a gesture at all on Windows — Chromium reports it as
 * a wheel event with `ctrlKey` set, which is also what Ctrl+scroll produces,
 * so the same handler serves both and a mouse gets the gesture for free.
 *
 * The zoom is reported as a factor and a focal point rather than an absolute
 * level, because each view scales differently but all of them want the thing
 * under the fingers to stay put.
 */

import {RefObject, useEffect, useRef} from 'react';

export interface Point {
  x: number;
  y: number;
}

export interface PinchOptions {
  /**
   * Multiply the current zoom by `factor`, and move the drawing so the point
   * that was under `from` ends up under `focus` (both client coordinates).
   *
   * The two differ only for a touch pinch, where `from` is the midpoint of the
   * fingers at the previous step. Following it keeps what was between the
   * fingers between them. Holding one point fixed instead does not work: the
   * fingers report their moves one at a time, so the midpoint jumps back and
   * forth, and every jump is zoomed about a different point.
   */
  onZoom: (factor: number, focus: Point, from: Point) => void;
  /** The second finger has landed and the pinch has taken over. */
  onStart?: () => void;
  onEnd?: () => void;
  /** Off while another mode owns the surface, such as the measure tool. */
  enabled?: boolean;
}

export interface PinchState {
  /** True while two fingers are down, so a view can suspend its own drag. */
  active: () => boolean;
}

/**
 * Chromium reports a trackpad pinch as `deltaY = -100 · ln(scale)`, so
 * dividing by this and exponentiating recovers the fingers' scale exactly.
 */
const WHEEL_SCALE = 100;
/**
 * The delta of one mouse-wheel notch, and how far a notch zooms.
 *
 * Taken at face value a notch would be a threefold jump, so a delta over half
 * this size steps at a usable rate instead. A pinch stays well under that
 * line: it arrives as deltas of a few units, and even a busy frame that merges
 * several comes to twenty or thirty. Capping every event instead would cut
 * those merged frames down and lose part of the pinch.
 */
const NOTCH_DELTA = 100;
const NOTCH_STEP = 1.25;

export function usePinchZoom(
  target: RefObject<Element | null>,
  {onZoom, onStart, onEnd, enabled = true}: PinchOptions,
): PinchState {
  const callbacks = useRef({onZoom, onStart, onEnd});
  callbacks.current = {onZoom, onStart, onEnd};

  const pointers = useRef(new Map<number, Point>());
  /** The fingers' separation and midpoint at the previous step of a pinch. */
  const last = useRef<{distance: number; focus: Point} | null>(null);

  useEffect(() => {
    const element = target.current;
    if (!element || !enabled) return;

    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      // Without this the whole window zooms instead of the drawing.
      event.preventDefault();
      const factor =
        Math.abs(event.deltaY) < NOTCH_DELTA / 2
          ? Math.exp(-event.deltaY / WHEEL_SCALE)
          : NOTCH_STEP ** (-event.deltaY / NOTCH_DELTA);
      const focus = {x: event.clientX, y: event.clientY};
      callbacks.current.onZoom(factor, focus, focus);
    };

    const measure = () => {
      const [a, b] = [...pointers.current.values()];
      return {
        distance: Math.hypot(a.x - b.x, a.y - b.y),
        focus: {x: (a.x + b.x) / 2, y: (a.y + b.y) / 2},
      };
    };

    const down = (event: PointerEvent) => {
      if (event.pointerType !== 'touch') return;
      pointers.current.set(event.pointerId, {x: event.clientX, y: event.clientY});
      if (pointers.current.size !== 2) return;

      last.current = measure();

      // Whatever started following the first finger — a pan, a item drag
      // — has to be told the gesture is no longer its own, or it fights the
      // pinch. Cancelling on the element reaches both its own React handlers
      // and the window-level drag listeners.
      for (const id of pointers.current.keys()) {
        element.dispatchEvent(new PointerEvent('pointercancel', {bubbles: true, pointerId: id}));
      }
      callbacks.current.onStart?.();
    };

    // Moves are watched on the window: a finger may well leave the element
    // mid-pinch, and the gesture must not die with it.
    const move = (event: PointerEvent) => {
      if (event.pointerType !== 'touch' || !pointers.current.has(event.pointerId)) return;
      pointers.current.set(event.pointerId, {x: event.clientX, y: event.clientY});
      const previous = last.current;
      if (pointers.current.size !== 2 || previous === null) return;

      event.preventDefault();
      const now = measure();
      if (now.distance <= 0 || previous.distance <= 0) return;

      callbacks.current.onZoom(now.distance / previous.distance, now.focus, previous.focus);
      last.current = now;
    };

    const up = (event: PointerEvent) => {
      if (event.pointerType !== 'touch' || !pointers.current.delete(event.pointerId)) return;
      // Lifting one of three fingers leaves a pinch; lifting the second ends it.
      if (pointers.current.size === 2) {
        last.current = measure();
      } else if (last.current !== null) {
        last.current = null;
        callbacks.current.onEnd?.();
      }
    };

    element.addEventListener('wheel', wheel as EventListener, {passive: false});
    element.addEventListener('pointerdown', down as EventListener);
    window.addEventListener('pointermove', move as EventListener, {passive: false});
    window.addEventListener('pointerup', up as EventListener);
    window.addEventListener('pointercancel', up as EventListener);

    return () => {
      element.removeEventListener('wheel', wheel as EventListener);
      element.removeEventListener('pointerdown', down as EventListener);
      window.removeEventListener('pointermove', move as EventListener);
      window.removeEventListener('pointerup', up as EventListener);
      window.removeEventListener('pointercancel', up as EventListener);
      pointers.current.clear();
      last.current = null;
    };
  }, [target, enabled]);

  return {active: () => pointers.current.size >= 2};
}
