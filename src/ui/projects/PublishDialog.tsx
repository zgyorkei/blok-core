/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Publishing a project for viewing (electron/viewer/publish.cjs): its plan, its axonometric view and its Blender
 * stills, to look at in the viewer site, for whoever its Google Drive folder is shared with. The Google account comes
 * first: the desktop client's file from Google Cloud, then a sign-in in the browser. Once published, a project goes
 * up again two minutes after it was last changed.
 */

import React, {useCallback, useEffect, useState} from 'react';
import {AlertTriangle, Check, Copy, ExternalLink, FileKey2, FolderOpen, Globe, Loader2, LogIn, LogOut, RefreshCw, X} from 'lucide-react';
import type {PublishedProject, ViewerPublishStatus} from '../../types/items';
import {appIdentity} from '../../app/identity';
import {usingWebViewerBridge, viewerBridge} from '../../app/viewerBridge';

interface Props {
  projectId: string;
  projectName: string;
  onClose: () => void;
}

const message = (error: unknown) =>
  (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

const when = (iso: string | null) => {
  const date = iso ? new Date(iso) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toLocaleString('hu-HU', {dateStyle: 'medium', timeStyle: 'short'}) : '';
};

const STATE: Record<PublishedProject['state'], string> = {
  pending: 'Goes up again shortly',
  publishing: 'Going up',
  published: 'Published',
  signin: 'Waiting for a Google Drive sign-in',
  error: 'The last upload failed; tried again later',
};

const button =
  'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed';
const plain = `${button} bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100`;

export const PublishDialog: React.FC<Props> = ({projectId, projectName, onClose}) => {
  const bridge = viewerBridge();
  // A local service keeps its sign-in until it is signed out; the desktop app keeps it until it is closed.
  const lasts = usingWebViewerBridge() ? 'until you sign out' : 'until the app is closed';
  const [status, setStatus] = useState<ViewerPublishStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const refresh = useCallback(async () => {
    if (!bridge) return;
    try {
      setStatus(await bridge.status());
    } catch (failure) {
      setError(message(failure));
    }
  }, [bridge]);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 2000);
    return () => clearInterval(timer);
  }, [refresh]);

  const mine = status?.projects.find((project) => project.id === projectId) ?? null;
  useEffect(() => {
    if (status && name === null) setName(mine?.name ?? projectName);
  }, [status, mine, name, projectName]);

  const act = async (label: string, action: () => Promise<ViewerPublishStatus | void>) => {
    setBusy(label);
    setError(null);
    try {
      const next = await action();
      if (next) setStatus(next);
    } catch (failure) {
      setError(message(failure));
    } finally {
      setBusy(null);
      void refresh();
    }
  };

  const account = status?.account;
  const cleanName = (name ?? '').trim();

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4" role="dialog" aria-modal="true" aria-label="Publish for viewing">
      <div className="w-full max-w-xl max-h-[88vh] bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col" data-testid="publish-dialog">
        <header className="px-5 py-3 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-sky-400" />
            <h2 className="text-sm font-semibold text-slate-100">Publish for viewing: {projectName}</h2>
          </div>
          <button onClick={onClose} title="Close" className="text-slate-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </header>

        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4 text-xs text-slate-300">
          <p className="leading-relaxed">
            The viewer shows a project’s plan, its axonometric view and its Blender renders, to look at, nothing to change. Only what those views
            draw is published: no prices, shop links, notes, address or plan documents. It goes to a folder in your Google Drive, and the people
            you share that folder with can open it in the viewer, signed in with their Google account.
          </p>

          {error && (
            <div role="alert" className="flex items-start gap-2 p-2.5 rounded-lg bg-rose-950/50 border border-rose-900/70 text-rose-100" data-testid="publish-error">
              <AlertTriangle className="w-4 h-4 shrink-0 text-rose-300" />
              <span>{error}</span>
            </div>
          )}

          {!status && !error && (
            <div className="flex items-center gap-2 text-slate-400">
              <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
              Reading
            </div>
          )}

          {account && (
            <section className="rounded-lg border border-slate-800 bg-slate-950/50 p-3 space-y-2" data-testid="publish-account">
              <div className="font-semibold text-slate-100">Google Drive</div>
              {!account.client ? (
                <>
                  <p className="leading-relaxed text-slate-400">
                    First the desktop client’s file from your Google Cloud project (Clients, “Desktop app”, Download JSON). The app keeps only where the file lies and reads it
                    when it signs in; the sign-in lasts {lasts}.
                  </p>
                  <button onClick={() => void act('client', () => bridge!.chooseClient())} disabled={busy !== null} className={plain} data-testid="publish-choose-client">
                    {busy === 'client' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileKey2 className="w-3.5 h-3.5" />}
                    Choose the client file…
                  </button>
                </>
              ) : account.signedIn ? (
                <div className="flex items-center gap-2">
                  <Check className="w-3.5 h-3.5 text-emerald-300" />
                  <span className="flex-1" data-testid="publish-signed-in">
                    Signed in as <span className="font-semibold text-slate-100">{account.email}</span>
                  </span>
                  <button onClick={() => void act('signout', () => bridge!.signOut())} disabled={busy !== null} className="flex items-center gap-1 text-slate-400 hover:text-slate-100">
                    <LogOut className="w-3 h-3" />
                    Sign out
                  </button>
                </div>
              ) : (
                <>
                  <p className="leading-relaxed text-slate-400">
                    {busy === 'signin'
                      ? 'Finish signing in in your browser. Google may say the app is not verified: choose Advanced, then go on to it.'
                      : 'Sign in with the Google account whose Drive is to hold the published projects.'}
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => void act('signin', () => bridge!.signIn())}
                      disabled={busy !== null}
                      className={`${button} bg-sky-600 hover:bg-sky-500 text-white`}
                      data-testid="publish-sign-in"
                    >
                      {busy === 'signin' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <LogIn className="w-3.5 h-3.5" />}
                      Sign in with Google
                    </button>
                    <button onClick={() => void act('client', () => bridge!.chooseClient())} disabled={busy !== null} className="text-slate-400 hover:text-slate-100">
                      Another client file…
                    </button>
                  </div>
                </>
              )}
            </section>
          )}

          {status && (
            <section className="rounded-lg border border-slate-800 bg-slate-950/50 p-3 space-y-2" data-testid="publish-project">
              <div className="font-semibold text-slate-100">This project</div>
              <label className="block space-y-1">
                <span className="text-slate-400">The name the viewer shows it by</span>
                <input
                  value={name ?? ''}
                  maxLength={80}
                  onChange={(event) => setName(event.target.value)}
                  className="w-full px-2 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-sm text-white focus:outline-none focus:border-sky-600"
                  data-testid="publish-name"
                />
              </label>
              {mine ? (
                <>
                  <div className="flex items-center gap-2" data-testid="publish-state" data-state={mine.state}>
                    {mine.state === 'publishing' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-300" />
                    ) : mine.state === 'published' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-300" />
                    ) : mine.state === 'pending' ? (
                      <RefreshCw className="w-3.5 h-3.5 text-sky-300" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-300" />
                    )}
                    <span>
                      {STATE[mine.state]}
                      {mine.publishedAt && <span className="text-slate-500"> · last up {when(mine.publishedAt)}</span>}
                      {mine.publishedAt && (
                        <span className="text-slate-500">
                          {' '}
                          · {mine.renders} {mine.renders === 1 ? 'render' : 'renders'}
                        </span>
                      )}
                    </span>
                  </div>
                  {mine.error && mine.state !== 'published' && <div className="text-amber-200">{mine.error}</div>}
                  {mine.missing > 0 && (
                    <div className="text-slate-400">
                      {mine.missing} {mine.missing === 1 ? 'photo or model it names is' : 'photos or models it names are'} not on this computer, so not
                      published.
                    </div>
                  )}
                  <div className="flex items-center gap-2">
                    <input
                      readOnly
                      value={mine.url}
                      onFocus={(event) => event.target.select()}
                      className="flex-1 min-w-0 px-2 py-1 rounded bg-slate-950 border border-slate-800 text-[10px] font-mono text-slate-300"
                      data-testid="publish-url"
                    />
                    <button
                      onClick={() => {
                        void navigator.clipboard.writeText(mine.url).then(() => setCopied(true));
                      }}
                      title="Copy the link"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
                    >
                      {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {cleanName && cleanName !== mine.name ? (
                      <button
                        onClick={() => void act('publish', () => bridge!.publish(projectId, cleanName))}
                        disabled={busy !== null || !account?.signedIn}
                        className={`${button} bg-sky-600 hover:bg-sky-500 text-white`}
                      >
                        Rename to “{cleanName}”
                      </button>
                    ) : (
                      <button onClick={() => void act('now', () => bridge!.publishNow(projectId))} disabled={busy !== null || !account?.signedIn} className={plain} data-testid="publish-now">
                        {busy === 'now' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                        Publish now
                      </button>
                    )}
                    <div className="flex-1" />
                    <button
                      onClick={() => void act('stop', () => bridge!.unpublish(projectId))}
                      disabled={busy !== null}
                      className={`${button} text-rose-300 hover:text-rose-100 hover:bg-rose-950/50`}
                      data-testid="publish-stop"
                    >
                      {busy === 'stop' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      Stop publishing
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p className="leading-relaxed text-slate-400">
                    Once published, it goes up again by itself two minutes after you last change it, or after a render is made for it.
                  </p>
                  <button
                    onClick={() => void act('publish', () => bridge!.publish(projectId, cleanName))}
                    disabled={busy !== null || !account?.signedIn || !cleanName}
                    className={`${button} bg-sky-600 hover:bg-sky-500 text-white`}
                    data-testid="publish-start"
                  >
                    {busy === 'publish' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Globe className="w-3.5 h-3.5" />}
                    {busy === 'publish' ? 'Publishing' : 'Publish for viewing'}
                  </button>
                </>
              )}
            </section>
          )}

          {status?.folderUrl && (
            <section className="space-y-1.5 text-slate-400 leading-relaxed">
              <p>
                Who may look: share the folder <span className="text-slate-200">{appIdentity().name} viewer</span> in your Drive with them, as Viewer. They also
                have to be test users of the viewer’s Google Cloud project, while it is in testing.
              </p>
            </section>
          )}
        </div>

        <footer className="px-5 py-3 border-t border-slate-800 flex items-center gap-2">
          {status?.folderUrl && (
            <button onClick={() => void bridge?.openLink('folder')} className={plain} data-testid="publish-open-folder">
              <FolderOpen className="w-3.5 h-3.5" />
              The Drive folder
            </button>
          )}
          <button onClick={() => void bridge?.openLink('viewer')} className={plain}>
            <ExternalLink className="w-3.5 h-3.5" />
            Open the viewer
          </button>
          <div className="flex-1" />
          <button onClick={onClose} className={plain}>
            Close
          </button>
        </footer>
      </div>
    </div>
  );
};
