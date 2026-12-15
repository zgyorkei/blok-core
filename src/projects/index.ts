/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {browserStore} from './browserStore';
import {createDesktopStore} from './desktopStore';
import {ProjectStore} from './store';

/** Files in the app's data folder on the desktop; the browser's own storage otherwise. */
export const projectStore: ProjectStore =
  typeof window !== 'undefined' && window.desktop?.projects
    ? createDesktopStore(window.desktop.projects)
    : browserStore;
