/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Saves the open project once the person working on it has gone quiet.
 *
 * A save is never made in the middle of the work: a click that moves a piece,
 * a drag, a key press and a turn of the wheel each push it back, so that
 * writing the file (and everything that follows a write) cannot interrupt
 * them. The project is written when {@link AutosaverOptions.calmMs} (10 s)
 * have passed with no change to its content and no input in the window.
 *
 * Nonstop work still saves: once the first unsaved change is
 * {@link AutosaverOptions.maxWaitMs} (60 s) old, the project is written at
 * the next pause in input (a pointer let go, a key let go, or
 * {@link AutosaverOptions.pauseMs} without input), never in the middle of a
 * gesture, and a drag never saves mid-way, however long it lasts.
 *
 * What must be saved now is saved now: {@link Autosaver.flush} (leaving or
 * switching the project, export, anything that reads the file) and
 * {@link Autosaver.flushSync} (the window closing, when there is no time for
 * an asynchronous save).
 *
 * The controller holds no React and no timers of its own beyond one: it can
 * be run under fake timers. `useAutosave` binds it to a component.
 */

import {ProjectContent} from '../types/project';
import {ProjectStore} from './store';

export type SaveStatus = 'saved' | 'pending' | 'saving' | 'error';

export interface SaveState {
  /**
   * `pending` while changes wait, also while an earlier version of them is
   * being written; `saving` only when what is being written is all there is.
   */
  status: SaveStatus;
  error: string | null;
}

export interface AutosaverOptions {
  /** How long the project must be left alone, in changes and in input, before it is saved. */
  calmMs?: number;
  /** The longest the first unsaved change waits, taken only at a pause in input. */
  maxWaitMs?: number;
  /** Without input for this long, work counts as paused. */
  pauseMs?: number;
}

export const CALM_MS = 10_000;
export const MAX_WAIT_MS = 60_000;
export const PAUSE_MS = 1_000;

/** The wait before a save due at a pointer or key let go, so the change that gesture made is committed first. */
const SETTLE_MS = 30;
/** How often a gesture still going on is looked at again. */
const GESTURE_RECHECK_MS = 1_000;

export interface Autosaver {
  /** The latest content of the project, as the workspace has it. Cheap: no comparison is made here. */
  update: (content: ProjectContent) => void;
  /** Saves anything outstanding now. Rejects if the save failed. */
  flush: () => Promise<void>;
  /** Blocking save of anything outstanding, for the moment the window closes. Never throws. */
  flushSync: () => void;
  /**
   * Starts watching the window's input and its closing. Returns what stops it,
   * which also saves anything outstanding (the workspace being left).
   */
  start: (target?: EventTarget) => () => void;
  getState: () => SaveState;
  /** For useSyncExternalStore: the listener runs after the state changed. */
  subscribe: (listener: () => void) => () => void;
}

/** Input that counts as work on the plan or in the application. */
const WORK_EVENTS = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'wheel', 'keydown', 'keyup', 'input'] as const;

const buttonsOf = (event: Event): number => {
  const buttons = (event as {buttons?: unknown}).buttons;
  return typeof buttons === 'number' ? buttons : 0;
};

export function createAutosaver(
  store: ProjectStore,
  projectId: string,
  initial: ProjectContent,
  {calmMs = CALM_MS, maxWaitMs = MAX_WAIT_MS, pauseMs = PAUSE_MS}: AutosaverOptions = {},
): Autosaver {
  let latest = initial;
  // What the project held when it was opened, as revived, and afterwards what was last written. Comparing against
  // that rather than the file means a document tidied up on the way in is not saved back just for having been read.
  let savedContent = initial;
  // Worked out at the first save only: nothing is serialised while the user works.
  let savedJson: string | null = null;
  // Settles a promise whose failure is already in the status: nothing is left to tell.
  const swallow = (): void => undefined;

  let state: SaveState = {status: 'saved', error: null};
  const listeners = new Set<() => void>();
  const setState = (status: SaveStatus, error: string | null = state.error) => {
    if (state.status === status && state.error === error) return;
    state = {status, error};
    for (const listener of [...listeners]) listener();
  };

  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastChange = 0;
  let lastInput = 0;
  let firstUnsaved: number | null = null;
  /** A pointer is down: a gesture is going on and nothing is saved until it ends. */
  let gesture = false;
  /** The last input was a pointer or a key let go. */
  let atPause = false;
  let chain: Promise<void> = Promise.resolve();

  const dirty = () => latest !== savedContent;

  const disarm = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  const arm = (delay: number) => {
    disarm();
    timer = setTimeout(check, Math.max(0, delay));
  };

  /** Runs when the timer wakes: saves if the work is calm enough, else looks again when it could be. */
  function check() {
    timer = null;
    if (!dirty()) return;
    const now = Date.now();
    if (gesture) return arm(GESTURE_RECHECK_MS);
    const calmAt = Math.max(lastChange, lastInput) + calmMs;
    if (now >= calmAt) return void flush().catch(swallow);
    const boundAt = (firstUnsaved ?? now) + maxWaitMs;
    if (now >= boundAt) {
      // Overdue: at a pause, or once input has been quiet for a moment, but not between two strokes of work.
      if (atPause || now - lastInput >= pauseMs) return void flush().catch(swallow);
      return arm(Math.min(calmAt, lastInput + pauseMs) - now);
    }
    arm(Math.min(calmAt, boundAt) - now);
  }

  function update(content: ProjectContent) {
    if (content === latest) return;
    latest = content;
    if (!dirty()) {
      // Back to exactly what was saved: nothing waits.
      firstUnsaved = null;
      disarm();
      if (state.status === 'pending') setState('saved');
      return;
    }
    const now = Date.now();
    lastChange = now;
    firstUnsaved ??= now;
    setState('pending');
    // One timer, set when the first change comes and left alone until it wakes: later changes and input only move
    // the time it is due again, which check() works out then.
    if (timer === null) arm(calmMs);
  }

  const serialised = () => (savedJson ??= JSON.stringify(savedContent));

  function flush(): Promise<void> {
    disarm();

    const save = async () => {
      const snapshot = latest;
      // What changes from here on is a new first unsaved change, for the bound on waiting.
      const waitingSince = firstUnsaved;
      firstUnsaved = null;
      if (snapshot === savedContent) {
        setState('saved', null);
        return;
      }
      const json = JSON.stringify(snapshot);
      if (json === serialised()) {
        savedContent = snapshot;
        setState('saved', null);
        return;
      }

      // Changes made while this one is written keep the status at pending.
      setState('saving');
      try {
        await store.save(projectId, snapshot);
        savedContent = snapshot;
        savedJson = json;
        setState(latest === snapshot ? 'saved' : 'pending', null);
      } catch (failure) {
        firstUnsaved = waitingSince ?? firstUnsaved;
        setState('error', failure instanceof Error ? failure.message : String(failure));
        throw failure;
      }
    };

    // One save at a time, in order; a failed one does not block the next.
    const next = chain.then(save, save);
    chain = next.then(swallow, swallow);
    return next;
  }

  function flushSync() {
    if (!dirty()) return;
    try {
      const snapshot = latest;
      const json = JSON.stringify(snapshot);
      if (json !== serialised()) {
        store.saveSync(projectId, snapshot);
        savedJson = json;
      }
      savedContent = snapshot;
      disarm();
    } catch {
      /* the window is closing; there is nothing left to tell */
    }
  }

  function start(target: EventTarget = window) {
    const onInput = (event: Event) => {
      lastInput = Date.now();
      switch (event.type) {
        case 'pointerdown':
          gesture = true;
          atPause = false;
          break;
        case 'pointermove':
          // A button let go outside the window leaves no pointerup: moving with none down ends the gesture.
          if (gesture && buttonsOf(event) === 0) gesture = false;
          atPause = false;
          break;
        case 'pointerup':
        case 'pointercancel':
          gesture = false;
          atPause = true;
          settle();
          break;
        case 'keyup':
          atPause = true;
          settle();
          break;
        default:
          atPause = false;
      }
    };
    // Past the bound, a pointer or key let go is the pause the save waits for; a moment later, so React has
    // committed what the gesture changed.
    const settle = () => {
      if (!dirty() || firstUnsaved === null || Date.now() < firstUnsaved + maxWaitMs) return;
      arm(SETTLE_MS);
    };
    // A window that lost focus mid-drag gets no more events: the gesture is over.
    const onBlur = (event: Event) => {
      if (event.target === target) gesture = false;
    };
    // No preventDefault and no returnValue: either would stop the window from closing.
    const onBeforeUnload = () => flushSync();

    const options = {capture: true, passive: true} as const;
    for (const type of WORK_EVENTS) target.addEventListener(type, onInput, options);
    target.addEventListener('blur', onBlur, options);
    target.addEventListener('beforeunload', onBeforeUnload);

    return () => {
      for (const type of WORK_EVENTS) target.removeEventListener(type, onInput, options);
      target.removeEventListener('blur', onBlur, options);
      target.removeEventListener('beforeunload', onBeforeUnload);
      gesture = false;
      void flush().catch(swallow);
    };
  }

  return {
    update,
    flush,
    flushSync,
    start,
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
