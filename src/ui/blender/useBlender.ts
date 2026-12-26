/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Blender for a view that renders stills with it: whether it is here, getting
 * it the first time (a download of about 400 MB, once), and rendering a scene
 * with its progress. A still is kept by its job's key, the hash of what it
 * shows, so the same view asked for again comes back at once; `kept` finds it
 * without rendering, for a view to show the still it has as soon as it opens.
 */

import {useCallback, useEffect, useRef, useState} from 'react';
import {BlenderEvent, BlenderSceneCamera, BlenderStatus} from '../../types/items';
import {NEAR_ENOUGH, viewOverlap} from './overlap';
import {buildBlenderScene as blenderScene, BlenderSceneInput} from './builder';
import {activeProjectId} from '../../data/activeProject';
import {blenderBridge, blenderPictureUrl} from '../../app/blenderBridge';

/**
 * A picture of a job, as the page shows it: app://local/blender-jobs/<key>/<file> in the desktop app, the web bridge's
 * address in a browser that has one (src/app/blenderBridge.ts).
 */
export const blenderPicture = (key: string, file: string) => blenderPictureUrl(key, file);

export interface BlenderProgress {
  kind: 'install' | 'render';
  /** What it is doing: download, check, unpack; or the picture's pass. */
  step: string;
  /** How far, 0 to 1, where that is known. */
  share: number | null;
  /** Bytes for a download, samples for a picture. */
  done?: number;
  total?: number;
}

export interface BlenderStill {
  key: string;
  files: string[];
  /** Where it was seen from: a near still's own camera, not yours. */
  camera?: BlenderSceneCamera;
  /** For a near still: how much of the view asked for it shows, under 1. */
  overlap?: number;
}

/** An error from the main process, without Electron's wrapping. */
const readable = (reason: unknown) =>
  reason instanceof Error ? reason.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(reason);

export function useBlender(enabled: boolean) {
  // The desktop app's window.desktop.blender, else a browser's web bridge (src/app/blenderBridge.ts).
  const bridge = blenderBridge();
  const [status, setStatus] = useState<BlenderStatus | null>(null);
  const [progress, setProgress] = useState<BlenderProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Whether what Blender is doing was asked for here. */
  const mine = useRef(false);

  useEffect(() => {
    if (!enabled || !bridge) return;
    let live = true;
    bridge
      .status()
      .then((next) => live && setStatus(next))
      .catch(() => live && setStatus(null));
    const stopListening = bridge.onEvent((event: BlenderEvent) => {
      // Another view's download or picture is its own to show.
      if (!live || !mine.current) return;
      if (event.event === 'progress') {
        // The index picture comes out of the same render as the full one, so a still's samples are its whole progress.
        setProgress({
          kind: event.kind,
          step: event.step ?? event.kind,
          share: event.total ? (event.done ?? 0) / event.total : null,
          done: event.done,
          total: event.total,
        });
      } else if (event.event === 'step') {
        setProgress({kind: event.kind, step: event.step ?? event.kind, share: null});
      }
    });
    return () => {
      live = false;
      stopListening();
    };
  }, [enabled, bridge]);

  const install = useCallback(async () => {
    if (!bridge) return;
    setError(null);
    setProgress({kind: 'install', step: 'download', share: 0});
    mine.current = true;
    try {
      setStatus(await bridge.install());
    } catch (reason) {
      // A stopped download is the person's own doing, not an error (as a stopped picture is not); what is kept resumes next time.
      const message = readable(reason);
      setError(message === 'Stopped.' ? null : message);
    } finally {
      mine.current = false;
      setProgress(null);
    }
  }, [bridge]);

  const choose = useCallback(async () => {
    if (!bridge) return;
    setError(null);
    try {
      setStatus(await bridge.choose());
    } catch (reason) {
      setError(readable(reason));
    }
  }, [bridge]);

  /** Renders a view; resolves with its still, or null when it failed or was stopped (the error says which). */
  const render = useCallback(
    async (input: BlenderSceneInput, options: {passes?: ('full' | 'index')[]; samples?: number; kind?: string} = {}): Promise<BlenderStill | null> => {
      if (!bridge) return null;
      setError(null);
      setProgress({kind: 'render', step: 'prepare', share: null});
      mine.current = true;
      try {
        const {scene, shapes} = await blenderScene(input);
        // For the open project: the still is kept with it, as well as among the newest renders.
        const project = activeProjectId() ?? undefined;
        const result = await bridge.render({scene, shapes, passes: options.passes ?? ['full', 'index'], samples: options.samples, kind: options.kind, project});
        return {key: result.key, files: result.files, camera: (scene as {camera: BlenderSceneCamera}).camera, overlap: 1};
      } catch (reason) {
        const message = readable(reason);
        setError(message === 'Stopped.' ? null : message);
        return null;
      } finally {
        mine.current = false;
        setProgress(null);
      }
    },
    [bridge],
  );

  /**
   * The view's still if it was rendered already, quietly: no progress, no error,
   * and null when there is none. With `near`, else the kept still of the same flat
   * whose view overlaps this one the most, if by enough (overlap.ts), with its own camera.
   */
  const kept = useCallback(
    async (input: BlenderSceneInput, options: {passes?: ('full' | 'index')[]; samples?: number; near?: boolean} = {}): Promise<BlenderStill | null> => {
      if (!bridge?.kept) return null;
      try {
        const {scene, shapes} = await blenderScene(input);
        const project = activeProjectId() ?? undefined;
        const result = await bridge.kept({scene, shapes, passes: options.passes ?? ['full', 'index'], samples: options.samples, project});
        const camera = (scene as {camera: BlenderSceneCamera; frame: {horizontalFov: number}}).camera;
        if (result.key) return {key: result.key, files: result.files, camera, overlap: 1};
        if (!options.near) return null;
        const fov = (scene as {frame: {horizontalFov: number}}).frame.horizontalFov;
        const best = result.near
          .map((job) => ({job, overlap: viewOverlap(job.camera, camera, fov)}))
          .sort((a, b) => b.overlap - a.overlap)[0];
        if (!best || best.overlap < NEAR_ENOUGH) return null;
        void bridge.seen?.(best.job.key, project);
        return {key: best.job.key, files: best.job.files, camera: best.job.camera, overlap: best.overlap};
      } catch {
        return null;
      }
    },
    [bridge],
  );

  /** Renders a site (src/sites/blenderSite.ts) from its 3D view's camera; resolves with its still, or null. */
  const renderSite = useCallback(
    async (site: unknown, samples = 96): Promise<BlenderStill | null> => {
      if (!bridge?.renderSite) return null;
      setError(null);
      setProgress({kind: 'render', step: 'prepare', share: null});
      mine.current = true;
      try {
        const result = await bridge.renderSite({site, samples});
        return {key: result.key, files: result.files, overlap: 1};
      } catch (reason) {
        const message = readable(reason);
        setError(message === 'Stopped.' ? null : message);
        return null;
      } finally {
        mine.current = false;
        setProgress(null);
      }
    },
    [bridge],
  );

  const stop = useCallback(() => bridge?.stop(), [bridge]);

  return {available: Boolean(bridge), status, progress, error, install, choose, render, renderSite, kept, stop};
}

export type BlenderControls = ReturnType<typeof useBlender>;
