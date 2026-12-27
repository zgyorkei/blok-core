/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * What the app opens on: every stored project, and the way into each. The
 * app's own sections (blok-core/ui/workspace/extensions) add their tiles,
 * cards, overlays and dialogs; the header shows the app's identity.
 */

import React, {Fragment, useCallback, useEffect, useRef, useState} from 'react';
import {AlertTriangle, Bot, Check, FilePlus2, LayoutTemplate, Loader2, Plus, ScrollText, Settings, Upload, X} from 'lucide-react';
import {aiBridge} from '../../app/aiBridge';
import {diagnosticsBridge} from '../../app/diagnosticsBridge';
import {appIdentity} from '../../app/identity';
import {mcpBridge} from '../../app/mcpBridge';
import {appVersion as shellAppVersion} from '../../app/shellBridge';
import {viewerBridge} from '../../app/viewerBridge';
import {choosesItemMode, startingItemMode} from '../../app/itemModes';
import type {ProjectListProps as ShellListProps} from '../App';
import {ProjectListContext, ProjectListSection, useProjectListSections} from '../workspace/extensions';
import {AppSettings} from './AppSettings';
import {AssistantSetup} from './AssistantSetup';
import {SampleGallery} from './SampleGallery';
import {STARTING_FLOORPLAN} from '../../data/startingPlan';
import {ProjectListEntry} from '../../types/project';
import {BrokenProjectCard, ProjectCard} from './ProjectCard';
import {NewFromPlanDocuments} from './NewFromPlanDocuments';
import {ItemModeSwitch, itemModeLabel} from './ItemModeSwitch';
import {ItemMode, ReportRequest} from '../../types/items';
import {ReportDialog} from '../diagnostics/ReportDialog';
import {PublishDialog} from './PublishDialog';
import {planDocumentsBridge} from '../../app/planDocumentsBridge';

/** The shell's list props, and the kind (blok-core/projects/kinds) the store's own projects open as. */
export type ProjectListProps = ShellListProps & {kind: string};

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Most recently edited first; the ones that cannot be opened at the end. */
function ordered(entries: ProjectListEntry[]): ProjectListEntry[] {
  return [...entries].sort((a, b) => {
    if (a.ok !== b.ok) return a.ok ? -1 : 1;
    if (a.ok && b.ok) return b.summary.updatedAt.localeCompare(a.summary.updatedAt);
    return 0;
  });
}

export const ProjectList: React.FC<ProjectListProps> = ({store, open: openDocument, kind}) => {
  const app = appIdentity();
  const accentAt = app.name.lastIndexOf('.');
  const [entries, setEntries] = useState<ProjectListEntry[] | null>(null);
  // The app's sections, as last drawn: the list's refresh reads theirs too.
  const sectionsRef = useRef<Array<{id: string; section: ProjectListSection}>>([]);
  // A report for the developers, shown before it is saved; the desktop app's, and the browser app's where its local service makes them.
  const [reporting, setReporting] = useState<ReportRequest | null>(null);
  const diagnostics = diagnosticsBridge();
  const canReport = Boolean(diagnostics);
  // Publishing for viewing, through Google Drive; the desktop app's, and the browser app's where its local service publishes.
  const viewer = viewerBridge();
  const [publishing, setPublishing] = useState<{id: string; name: string} | null>(null);
  const [publishedIds, setPublishedIds] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** The project an action is running on, or 'list' for one on the whole list. */
  const [busy, setBusy] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setEntries(ordered(await store.list()));
      for (const {section} of sectionsRef.current) await section.refresh?.();
      if (viewer) {
        viewer
          .status()
          .then((now) => setPublishedIds(new Set(now.projects.map((project) => project.id))))
          .catch(() => {});
      }
    } catch (failure) {
      setError(message(failure));
      setEntries((current) => current ?? []);
    }
  }, [store, viewer]);

  /** Opens a document of a kind as `load` reads it. */
  const openWith = async (target: string, documentKind: string, load: () => Promise<unknown>) => {
    setError(null);
    setBusy(target);
    try {
      openDocument(documentKind, await load());
    } catch (failure) {
      setError(message(failure));
      setBusy(null);
      await refresh();
    }
  };

  useEffect(() => {
    void refresh();
  }, [refresh]);

  /** Runs an action, reports its outcome, and re-reads the list. */
  const act = async (target: string, action: () => Promise<string | null | void>) => {
    setError(null);
    setNotice(null);
    setBusy(target);
    try {
      const outcome = await action();
      if (outcome) setNotice(outcome);
    } catch (failure) {
      setError(message(failure));
    } finally {
      setBusy(null);
      await refresh();
    }
  };

  const open = (id: string) => openWith(id, kind, () => store.open(id));

  // Without a plan given, a project starts on the one the app ships.
  const startOnShippedPlan = () =>
    act('list', async () => {
      await store.create({name: STARTING_FLOORPLAN.label, content: {itemMode: newMode}});
      return null;
    });

  const projectCount = entries?.length ?? 0;
  const deleteGoesToTrash = store.kind === 'desktop';
  const canDerive = store.kind === 'desktop' && Boolean(planDocumentsBridge());
  const [deriving, setDeriving] = useState(false);
  // Which build this is, so an upgrade can be told from the one before.
  const [appVersion, setAppVersion] = useState<string | null>(null);
  useEffect(() => {
    // The desktop shell's, or a browser app's web shell's; a failing answer leaves the version out.
    shellAppVersion().then(setAppVersion).catch(() => {});
  }, []);
  /** What a new project is made as: domestic or industrial; the one kind an app offers, when it offers one. */
  const [newMode, setNewMode] = useState<ItemMode>(startingItemMode);
  const [connecting, setConnecting] = useState(false);
  const [settingUp, setSettingUp] = useState(false);
  const [sampling, setSampling] = useState(false);

  const context: ProjectListContext = {
    busy,
    act,
    open: openWith,
    deleteGoesToTrash,
    report: canReport ? setReporting : undefined,
    projectCount: entries === null ? null : projectCount,
  };
  const sections = useProjectListSections(context);
  sectionsRef.current = sections;
  const covered = deriving || sections.some(({section}) => section.covering);

  return (
    <div className="h-screen w-screen overflow-y-auto bg-slate-950 text-slate-100 font-sans">
      <header className="h-14 bg-slate-900 border-b border-slate-800 px-6 flex items-center justify-between sticky top-0 z-10">
        <div className="flex items-center gap-3">
          <img src={app.icon} alt="" className="w-9 h-9 shadow-md shadow-slate-950 rounded-lg" />
          <div>
            <h1 className="font-bold text-sm tracking-tight text-white" aria-label={app.name}>
              {accentAt > 0 ? app.name.slice(0, accentAt) : app.name}
              {accentAt > 0 && <span className="text-sky-300">{app.name.slice(accentAt)}</span>}
              {app.tagline && <span className="ml-2 font-normal text-slate-400">{app.tagline}</span>}
            </h1>
            <div className="text-[11px] text-slate-400">
              {entries === null ? 'Projects' : `${projectCount} ${projectCount === 1 ? 'project' : 'projects'}`}
              {appVersion && <span className="ml-2 font-mono text-slate-500" data-testid="app-version">v{appVersion}</span>}
              {canReport && (
                <button
                  onClick={() =>
                    void diagnostics?.showLogs().then(
                      (problem) => {
                        if (problem) setError(problem);
                      },
                      (failure) => setError(message(failure)),
                    )
                  }
                  className="ml-2 inline-flex items-center gap-1 text-slate-500 hover:text-slate-200"
                  title="The app's log: what it read, and any errors, to send with a report"
                  data-testid="show-logs"
                >
                  <ScrollText className="w-3 h-3" />
                  Log
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {aiBridge()?.getRoutes && (
            <button
              onClick={() => setSettingUp(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-semibold border border-slate-700 transition-colors"
              title="Settings: which way the AI calls go"
              data-testid="settings-open"
            >
              <Settings className="w-3.5 h-3.5" />
              Settings
            </button>
          )}
          {mcpBridge() && (
            <button
              onClick={() => setConnecting(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-semibold border border-slate-700 transition-colors"
              title={`Use ${app.name}'s services from Claude or another assistant (MCP)`}
              data-testid="assistant-open"
            >
              <Bot className="w-3.5 h-3.5" />
              Connect an assistant
            </button>
          )}
          <button
            onClick={() => {
              void act('list', async () => {
                const imported = await store.importFromFile();
                return imported ? `Imported "${imported.name}".` : null;
              });
            }}
            disabled={busy !== null}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-100 text-xs font-semibold border border-slate-700 transition-colors"
          >
            {busy === 'list' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
            Import project
          </button>
        </div>
      </header>
      {connecting && <AssistantSetup onClose={() => setConnecting(false)} />}
      {settingUp && <AppSettings onClose={() => setSettingUp(false)} />}

      {/* Room at the bottom for an overlay (the app's mascot), so it never sits on the last row of cards. */}
      <main className="max-w-6xl mx-auto px-6 pt-6 pb-48 space-y-4">
        {store.kind === 'browser' && (
          <p className="text-[11px] text-amber-300/90">
            These projects are kept in this browser only. The desktop app keeps them as files in its data folder.
          </p>
        )}

        {error && (
          <div role="alert" className="flex items-start gap-2 p-3 rounded-lg bg-rose-950/50 border border-rose-900/70 text-xs text-rose-100">
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-300" />
            <span className="flex-1">{error}</span>
            <button onClick={() => setError(null)} title="Dismiss" className="text-rose-300 hover:text-white">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        {notice && !error && (
          <div role="status" className="flex items-start gap-2 p-3 rounded-lg bg-emerald-950/40 border border-emerald-900/60 text-xs text-emerald-100">
            <Check className="w-4 h-4 shrink-0 text-emerald-300" />
            <span className="flex-1">{notice}</span>
            <button onClick={() => setNotice(null)} title="Dismiss" className="text-emerald-300 hover:text-white">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {entries === null ? (
          <div className="flex items-center gap-2 text-sm text-slate-400 py-10 justify-center">
            <Loader2 className="w-4 h-4 animate-spin text-rose-400" />
            Reading projects
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {/* The way into a new plan, derived from the architect's documents. The tool runs in the desktop app. */}
            {canDerive ? (
              <button
                onClick={() => setDeriving(true)}
                disabled={busy !== null}
                className="rounded-xl border-2 border-dashed border-rose-900/70 hover:border-rose-700 hover:bg-rose-950/20 p-5 flex flex-col items-center justify-center text-center text-slate-300 min-h-[16rem] transition-colors disabled:opacity-50"
              >
                <FilePlus2 className="w-8 h-8 mb-2 text-rose-400" />
                <div className="text-sm font-semibold text-slate-100">New project from plan documents</div>
                <div className="mt-1 text-[11px] leading-relaxed max-w-[16rem] text-slate-400">
                  Add the architect&apos;s PDFs, the floor plan sheet and any revised, electrical or mechanical sheets, and the flat&apos;s
                  rooms, walls, doors, fittings and dimensions are worked out from them.
                </div>
              </button>
            ) : (
              <div
                aria-disabled="true"
                title="The floor plan tool runs in the desktop app."
                className="rounded-xl border-2 border-dashed border-slate-800 p-5 flex flex-col items-center justify-center text-center text-slate-500 min-h-[16rem] cursor-not-allowed select-none"
              >
                <FilePlus2 className="w-8 h-8 mb-2" />
                <div className="text-sm font-semibold text-slate-400">New project from plan documents</div>
                <div className="mt-1 text-[11px] leading-relaxed max-w-[15rem]">
                  Derive a flat&apos;s plan from the architect&apos;s PDFs. The tool that reads them runs in the desktop app.
                </div>
                <span className="mt-3 text-[9px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800">
                  Desktop app only
                </span>
              </div>
            )}

            <button
              onClick={() => setSampling(true)}
              disabled={busy !== null}
              className="rounded-xl border-2 border-dashed border-sky-900/70 hover:border-sky-700 hover:bg-sky-950/20 p-5 flex flex-col items-center justify-center text-center text-slate-300 min-h-[16rem] transition-colors disabled:opacity-50"
              data-testid="sample-open"
            >
              <LayoutTemplate className="w-8 h-8 mb-2 text-sky-400" />
              <div className="text-sm font-semibold text-slate-100">Start from a sample</div>
              <div className="mt-1 text-[11px] leading-relaxed max-w-[16rem] text-slate-400">
                Restaurants, offices, workshops, a station, a park, a family house and more: typical places, made up, furnished with real
                products, to try the app on or to start from.
              </div>
            </button>

            {/* The app's ways into its other kinds of project. */}
            {sections.map(({id, section}) => (
              <Fragment key={id}>{section.tile}</Fragment>
            ))}

            {entries.length === 0 && (
              <div className="rounded-xl bg-slate-900 border border-slate-800 p-5 flex flex-col items-center justify-center text-center min-h-[16rem]">
                <div className="text-sm font-semibold text-slate-200">No projects yet</div>
                <p className="mt-1 text-[11px] text-slate-400 leading-relaxed max-w-[16rem]">
                  Try the app on the sample flat, make a project from your own plan documents, or import a project file.
                </p>
                {choosesItemMode() && (
                  <div className="mt-3">
                    <ItemModeSwitch value={newMode} onChange={setNewMode} label="Type of the new project" />
                  </div>
                )}
                <button
                  onClick={() => { void startOnShippedPlan(); }}
                  disabled={busy !== null}
                  className="mt-3 flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-semibold transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Start on the sample flat
                </button>
              </div>
            )}

            {entries.map((entry) =>
              entry.ok ? (
                <ProjectCard
                  key={entry.summary.id}
                  summary={entry.summary}
                  busy={busy === entry.summary.id}
                  deleteGoesToTrash={deleteGoesToTrash}
                  onOpen={() => void open(entry.summary.id)}
                  onRename={(name) => void act(entry.summary.id, () => store.rename(entry.summary.id, name))}
                  onItemMode={(mode) =>
                    void act(entry.summary.id, async () => {
                      await store.setItemMode(entry.summary.id, mode);
                      return entry.summary.pieceCount > 0
                        ? `"${entry.summary.name}" is now ${itemModeLabel(mode).toLowerCase()}. Its ${entry.summary.pieceCount} ${
                            entry.summary.pieceCount === 1 ? 'item keeps its type' : 'items keep their types'
                          }; new ones come from the ${itemModeLabel(mode).toLowerCase()} lists.`
                        : null;
                    })
                  }
                  onDuplicate={() =>
                    void act(entry.summary.id, async () => {
                      await store.duplicate(entry.summary.id);
                      return `Duplicated "${entry.summary.name}".`;
                    })
                  }
                  onExport={() =>
                    void act(entry.summary.id, async () => {
                      const result = await store.exportToFile(entry.summary.id);
                      if (!result.saved) return null;
                      return result.missingMedia > 0
                        ? `Exported "${entry.summary.name}". ${result.missingMedia} product image${
                            result.missingMedia === 1 ? ' was' : 's were'
                          } not on this machine and are not in the file.`
                        : `Exported "${entry.summary.name}".`;
                    })
                  }
                  onReport={canReport ? () => setReporting({kind: 'project', id: entry.summary.id}) : undefined}
                  onPublish={viewer && store.kind === 'desktop' ? () => setPublishing({id: entry.summary.id, name: entry.summary.name}) : undefined}
                  published={publishedIds.has(entry.summary.id)}
                  onDelete={() =>
                    void act(entry.summary.id, async () => {
                      await store.remove(entry.summary.id);
                      return deleteGoesToTrash
                        ? `Moved "${entry.summary.name}" to the Recycle Bin.`
                        : `Deleted "${entry.summary.name}".`;
                    })
                  }
                />
              ) : (
                <BrokenProjectCard
                  key={entry.id}
                  id={entry.id}
                  name={entry.name}
                  message={entry.message}
                  busy={busy === entry.id}
                  deleteGoesToTrash={deleteGoesToTrash}
                  onDelete={() =>
                    void act(entry.id, async () => {
                      await store.remove(entry.id);
                      return null;
                    })
                  }
                />
              ),
            )}

            {/* The app's other projects. */}
            {sections.map(({id, section}) => (
              <Fragment key={id}>{section.cards}</Fragment>
            ))}
          </div>
        )}
      </main>

      {/* The app's overlays (its mascot, who steps aside while a dialog covers the list). */}
      {sections.map(({id, section}) => (
        <Fragment key={id}>{section.overlay?.(covered)}</Fragment>
      ))}

      {sampling && (
        <SampleGallery
          onClose={() => setSampling(false)}
          onCreate={async (input) => {
            const created = await store.create(input);
            setSampling(false);
            openDocument(kind, await store.open(created.id));
          }}
        />
      )}

      {reporting && <ReportDialog request={reporting} onClose={() => setReporting(null)} />}

      {publishing && (
        <PublishDialog
          projectId={publishing.id}
          projectName={publishing.name}
          onClose={() => {
            setPublishing(null);
            void refresh();
          }}
        />
      )}

      {sections.map(({id, section}) => (
        <Fragment key={id}>{section.dialog}</Fragment>
      ))}

      {deriving && (
        <NewFromPlanDocuments
          onClose={() => setDeriving(false)}
          onCreated={(id) => {
            setDeriving(false);
            void open(id);
          }}
        />
      )}
    </div>
  );
};
