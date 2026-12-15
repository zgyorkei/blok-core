/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Which project is open, for what is asked of the desktop app on its behalf without a view knowing it: a Blender
 * still, kept with the project it was rendered for (electron/projectRenders.cjs). Set as the active plan is (App.tsx).
 */

let ACTIVE: string | null = null;

export function setActiveProject(id: string | null): void {
  ACTIVE = id;
}

export function activeProjectId(): string | null {
  return ACTIVE;
}
