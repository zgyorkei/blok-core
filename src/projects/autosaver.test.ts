/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {ProjectContent} from '../types/project';
import {Autosaver, createAutosaver, SaveStatus} from './autosaver';
import {ProjectStore} from './store';

const content = (n: number) => ({n}) as unknown as ProjectContent;

/** A store that only counts what it is asked to write. */
function fakeStore(options: {failSave?: boolean; holdFirst?: boolean} = {}) {
  const saves: unknown[] = [];
  const syncSaves: unknown[] = [];
  const hold = {release: () => {}};
  let held = options.holdFirst === true;
  // The mock is kept by itself too: the store's type declares `save` as a method, which a spec must not pick off it.
  const save = vi.fn(async (_id: string, value: ProjectContent) => {
    if (options.failSave) throw new Error('disk full');
    if (held) {
      held = false;
      await new Promise<void>((resolve) => (hold.release = resolve));
    }
    saves.push(value);
  });
  const store = {
    kind: 'desktop',
    save,
    saveSync: vi.fn((_id: string, value: ProjectContent) => {
      syncSaves.push(value);
    }),
  } as unknown as ProjectStore;
  return {store, save, saves, syncSaves, hold};
}

/** The window, as far as the saver goes: an event target whose events carry the buttons held. */
function fakeWindow() {
  const target = new EventTarget();
  const send = (type: string, buttons = 0) => {
    const event = new Event(type);
    Object.assign(event, {buttons});
    target.dispatchEvent(event);
  };
  return {target, send};
}

const seconds = (n: number) => vi.advanceTimersByTimeAsync(n * 1000);

describe('autosaver', () => {
  let saver: Autosaver;
  let stop: () => void;

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    stop?.();
    vi.useRealTimers();
  });

  function setup(options: {failSave?: boolean; holdFirst?: boolean} = {}) {
    const {store, save, saves, syncSaves, hold} = fakeStore(options);
    const win = fakeWindow();
    saver = createAutosaver(store, 'p1', content(0));
    stop = saver.start(win.target);
    const status = (): SaveStatus => saver.getState().status;
    return {save, saves, syncSaves, hold, win, status};
  }

  it('saves a click-move once, after 10 s of calm, not at once', async () => {
    const {saves, win, status} = setup();
    win.send('pointerdown', 1);
    win.send('pointerup');
    saver.update(content(1));
    expect(status()).toBe('pending');

    await seconds(9);
    expect(saves).toHaveLength(0);
    expect(status()).toBe('pending');

    await seconds(1.1);
    expect(saves).toEqual([content(1)]);
    expect(status()).toBe('saved');

    await seconds(60);
    expect(saves).toHaveLength(1);
  });

  it('does not save at the old 400 ms or 2 s marks', async () => {
    const {saves} = setup();
    saver.update(content(1));
    await vi.advanceTimersByTimeAsync(500);
    expect(saves).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(2500);
    expect(saves).toHaveLength(0);
  });

  it('puts the save back by every change within the 10 s', async () => {
    const {saves} = setup();
    saver.update(content(1));
    await seconds(8);
    saver.update(content(2));
    await seconds(8);
    saver.update(content(3));
    await seconds(8);
    expect(saves).toHaveLength(0);
    await seconds(2.5);
    expect(saves).toEqual([content(3)]);
  });

  it('puts the save back by input with no change: moving, the wheel, a key', async () => {
    const {saves, win} = setup();
    saver.update(content(1));
    await seconds(6);
    win.send('pointermove');
    await seconds(6);
    win.send('wheel');
    await seconds(6);
    win.send('keydown');
    await seconds(6);
    expect(saves).toHaveLength(0);
    await seconds(4.5);
    expect(saves).toEqual([content(1)]);
  });

  it('saves nothing during a 30 s drag, and once after it ends plus the calm', async () => {
    const {saves, win, status} = setup();
    win.send('pointerdown', 1);
    for (let t = 0; t < 30; t++) {
      saver.update(content(t + 1));
      win.send('pointermove', 1);
      await seconds(1);
    }
    expect(saves).toHaveLength(0);
    expect(status()).toBe('pending');

    win.send('pointerup');
    await seconds(9);
    expect(saves).toHaveLength(0);
    await seconds(1.5);
    expect(saves).toEqual([content(30)]);
  });

  it('does not save in a held pointer that does not move, however long', async () => {
    const {saves, win} = setup();
    win.send('pointerdown', 1);
    saver.update(content(1));
    await seconds(25);
    expect(saves).toHaveLength(0);
    win.send('pointerup');
    await seconds(10.5);
    expect(saves).toHaveLength(1);
  });

  it('saves nonstop work after 60 s, at the next pointer let go, never mid-gesture', async () => {
    const {saves, win} = setup();
    // 70 s of strokes: a drag, let go for an instant, a drag again.
    win.send('pointerdown', 1);
    for (let t = 0; t < 61; t++) {
      saver.update(content(t + 1));
      win.send('pointermove', 1);
      await seconds(1);
    }
    // Still in the gesture, 61 s on: nothing was written.
    expect(saves).toHaveLength(0);
    win.send('pointerup');
    await seconds(0.1);
    expect(saves).toHaveLength(1);
    expect(saves[0]).toEqual(content(61));
  });

  it('saves nonstop work after 60 s at a 1 s pause in input without a pointer let go', async () => {
    const {saves, win} = setup();
    for (let t = 0; t < 65; t++) {
      saver.update(content(t + 1));
      win.send('pointermove');
      await seconds(1);
    }
    // The moves stopped changing the content: a pause of a second.
    await seconds(1.5);
    expect(saves.length).toBeGreaterThanOrEqual(1);
    expect(saves[0]).toBeDefined();
  });

  it('holds the 60 s bound while input goes on without a pause', async () => {
    const {saves, win} = setup();
    // Input every 0.5 s with a change on each, 70 s: the calm never comes, and no 1 s pause either.
    for (let t = 0; t < 140; t++) {
      saver.update(content(t + 1));
      win.send('pointermove');
      await seconds(0.5);
    }
    expect(saves).toHaveLength(0);
    await seconds(1.2);
    expect(saves).toHaveLength(1);
  });

  it('saves at once when the project is flushed (a switch or a close)', async () => {
    const {saves, status} = setup();
    saver.update(content(1));
    await saver.flush();
    expect(saves).toEqual([content(1)]);
    expect(status()).toBe('saved');
    // The timer that was waiting does nothing more.
    await seconds(20);
    expect(saves).toHaveLength(1);
  });

  it('flushes when it is stopped, which is what leaving the workspace does', async () => {
    const {saves} = setup();
    saver.update(content(1));
    stop();
    await vi.advanceTimersByTimeAsync(0);
    expect(saves).toEqual([content(1)]);
  });

  it('writes with the blocking save when the window closes', async () => {
    const {saves, syncSaves, win} = setup();
    saver.update(content(1));
    win.send('beforeunload');
    expect(syncSaves).toEqual([content(1)]);
    // The pending timer has nothing left to write.
    await seconds(20);
    expect(saves).toHaveLength(0);
    expect(syncSaves).toHaveLength(1);
  });

  it('writes nothing when the window closes with nothing unsaved', () => {
    const {syncSaves, win} = setup();
    win.send('beforeunload');
    expect(syncSaves).toHaveLength(0);
  });

  it('writes nothing for a project that was only opened, or changed and put back', async () => {
    const {save, saves, win} = setup();
    saver.update(content(0));
    await seconds(30);
    saver.update(content(5));
    saver.update(content(0));
    // A new object that serialises the same is not a change either.
    await saver.flush();
    expect(saves).toHaveLength(0);
    expect(save).not.toHaveBeenCalled();
    win.send('beforeunload');
  });

  it('does not write content that serialises as it was saved', async () => {
    const {saves} = setup();
    saver.update(content(0)); // the same reference: nothing
    const same = content(0);
    saver.update(same);
    await saver.flush();
    expect(saves).toHaveLength(0);
  });

  it('stays pending while changes made during a write wait, and saves them after the next calm', async () => {
    const {saves, hold, status} = setup({holdFirst: true});
    saver.update(content(1));
    const flushing = saver.flush();
    await vi.advanceTimersByTimeAsync(0);
    expect(status()).toBe('saving');
    saver.update(content(2));
    expect(status()).toBe('pending');
    hold.release();
    await flushing;
    expect(saves).toEqual([content(1)]);
    expect(status()).toBe('pending');
    await seconds(10.5);
    expect(saves).toEqual([content(1), content(2)]);
    expect(status()).toBe('saved');
  });

  it('shows a failed save as an error, tries again for no one, and takes the next change', async () => {
    const {save, status} = setup({failSave: true});
    saver.update(content(1));
    await seconds(10.5);
    expect(status()).toBe('error');
    expect(saver.getState().error).toBe('disk full');
    await seconds(60);
    expect(save).toHaveBeenCalledTimes(1);
    await expect(saver.flush()).rejects.toThrow('disk full');
  });

  it('tells its listeners of each change of status, pending, saving, saved', async () => {
    const seen: SaveStatus[] = [];
    setup();
    const off = saver.subscribe(() => seen.push(saver.getState().status));
    saver.update(content(1));
    saver.update(content(2));
    await seconds(10.5);
    off();
    expect(seen).toEqual(['pending', 'saving', 'saved']);
  });

  it('stops watching when it is stopped', () => {
    const {win, saves, syncSaves} = setup();
    stop();
    saver.update(content(1));
    win.send('pointermove');
    win.send('beforeunload');
    expect(saves).toHaveLength(0);
    expect(syncSaves).toHaveLength(0);
  });

  it('ends a stuck gesture on a move with no button down, and on losing focus', async () => {
    const {saves, win} = setup();
    win.send('pointerdown', 1);
    saver.update(content(1));
    // The button was let go outside the window: no pointerup comes.
    win.send('pointermove', 0);
    await seconds(10.5);
    expect(saves).toHaveLength(1);

    win.send('pointerdown', 1);
    saver.update(content(2));
    win.send('blur');
    await seconds(10.5);
    expect(saves).toHaveLength(2);
  });
});
