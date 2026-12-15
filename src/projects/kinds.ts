/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {ComponentType} from 'react';

/**
 * A kind of project the shell (blok-core/ui/App) can open: a home's plan, a
 * site, a workplace. The app registers each kind once at start, with the view
 * a document of it opens in; the shell knows no kind of its own.
 */
export interface ProjectKind<D = unknown> {
  /** Its id, as the project list opens it (`open('home', document)`). */
  id: string;
  /** The view a document of this kind opens in; `onExit` goes back to the list. */
  view: ComponentType<{document: D; onExit: () => void}>;
  /** The document's own key, so opening another mounts the view afresh. */
  key?(document: D): string;
  /** Before its view mounts (the plan every view reads, the project the stores write to). */
  onOpen?(document: D): void;
  /** When its view is left for the list. */
  onExit?(): void;
}

const kinds = new Map<string, ProjectKind>();

/** Registers a kind; a second registration of an id replaces the first. */
export function registerProjectKind<D>(kind: ProjectKind<D>): void {
  kinds.set(kind.id, kind as ProjectKind);
}

/** The kind with this id, or null when none is registered. */
export function projectKind(id: string): ProjectKind | null {
  return kinds.get(id) ?? null;
}

/** The kinds registered, in the order they were registered. */
export function projectKinds(): ProjectKind[] {
  return [...kinds.values()];
}
