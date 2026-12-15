/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The shell: the project list at launch, and the view of whichever project is
 * open, by its kind (blok-core/projects/kinds: the app registers each kind and
 * the view it opens in). The app gives its own list, which opens a document
 * with `open(kind, document)`.
 */
import React, { ComponentType, useEffect, useState } from 'react';
import { AlertTriangle, Loader2, RotateCcw } from 'lucide-react';
import { projectStore } from '../projects/index';
import { bootstrapProjects } from '../projects/bootstrap';
import { projectKind } from '../projects/kinds';
import { ProjectStore } from '../projects/store';

export interface ProjectListProps {
  store: ProjectStore;
  /** Opens a document in the view of its kind, as registered. */
  open: (kind: string, document: unknown) => void;
}

export interface AppProps {
  /** The window's title while the list shows. */
  title: string;
  /** The app's project list. */
  list: ComponentType<ProjectListProps>;
  /** Where projects are kept; the desktop's files or the browser's storage by default. */
  store?: ProjectStore;
}

type Screen =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'list' }
  | { kind: 'open'; type: string; document: unknown };

export function App({ title, list: List, store = projectStore }: AppProps) {
  const [screen, setScreen] = useState<Screen>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    bootstrapProjects(store).then(
      () => live && setScreen({ kind: 'list' }),
      (error) => live && setScreen({ kind: 'error', message: error instanceof Error ? error.message : String(error) })
    );
    return () => {
      live = false;
    };
  }, [attempt, store]);

  // An open project's view names the window itself.
  useEffect(() => {
    if (screen.kind !== 'open') document.title = title;
  }, [screen.kind, title]);

  if (screen.kind === 'open') {
    const kind = projectKind(screen.type);
    if (kind) {
      const onExit = () => {
        kind.onExit?.();
        setScreen({ kind: 'list' });
      };
      const View = kind.view;
      return <View key={kind.key?.(screen.document) ?? screen.type} document={screen.document} onExit={onExit} />;
    }
  }

  if (screen.kind === 'list' || screen.kind === 'open') {
    return (
      <List
        store={store}
        open={(type, document) => {
          // Before the view mounts: what every view of the kind reads.
          projectKind(type)?.onOpen?.(document);
          setScreen({ kind: 'open', type, document });
        }}
      />
    );
  }

  return (
    <div className="h-screen w-screen bg-slate-950 text-slate-300 flex items-center justify-center font-sans">
      {screen.kind === 'loading' ? (
        <div className="flex items-center gap-2 text-sm">
          <Loader2 className="w-4 h-4 animate-spin text-rose-400" />
          Loading projects
        </div>
      ) : (
        <div className="max-w-md text-center space-y-3">
          <div className="flex items-center justify-center gap-2 text-rose-300 font-semibold">
            <AlertTriangle className="w-4 h-4" />
            The projects could not be loaded
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">{screen.message}</p>
          <button
            onClick={() => {
              setScreen({ kind: 'loading' });
              setAttempt((count) => count + 1);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-semibold transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Try again
          </button>
        </div>
      )}
    </div>
  );
}