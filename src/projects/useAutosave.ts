/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Saves the open project once its user has left it alone for a while.
 *
 * The rules (10 s without a change or any input, the 60 s bound, what saves at
 * once) are in {@link createAutosaver}; this binds one to the workspace. The
 * status is not returned as React state: a chip that shows it subscribes to
 * it by itself (`SaveStatusChip`), so that "pending", "saving" and "saved" do
 * not each re-render the whole workspace.
 */

import {useEffect, useMemo} from 'react';
import {ProjectContent} from '../types/project';
import {Autosaver, createAutosaver, AutosaverOptions} from './autosaver';
import {ProjectStore} from './store';

export type {SaveState, SaveStatus} from './autosaver';

export interface Autosave {
  /** Saves anything outstanding now. Rejects if the save failed. */
  flush(): Promise<void>;
  /** What the status chip subscribes to. */
  saver: Autosaver;
}

export function useAutosave(
  store: ProjectStore,
  projectId: string,
  content: ProjectContent,
  options?: AutosaverOptions,
): Autosave {
  // One saver for as long as the project is open. The content of the render that makes it is what the project held
  // when it was opened, as revived: that is what it is compared with, not the file. The content and the options are
  // left out of the dependencies on purpose.
  const saver = useMemo(() => createAutosaver(store, projectId, content, options), [store, projectId]);

  useEffect(() => saver.update(content), [saver, content]);
  // Stopping it, on leaving the workspace by any route other than the back button, saves anything outstanding.
  useEffect(() => saver.start(), [saver]);

  return useMemo(() => ({flush: saver.flush, saver}), [saver]);
}
