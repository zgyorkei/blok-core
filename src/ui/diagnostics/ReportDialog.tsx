/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * A report on a reading, a project or a site, shown before it is saved (electron/diagnostics.cjs): what it holds and
 * what it leaves out, what was changed by hand since the reading, and the whole of it, to read before passing it on.
 * Nothing is sent: it is saved where the person chooses.
 */

import React, {useEffect, useMemo, useState} from 'react';
import {AlertTriangle, Bot, Check, ClipboardList, Copy, FolderOpen, Loader2, Save, X} from 'lucide-react';
import type {ReportRequest} from '../../types/items';
import {appIdentity} from '../../app/identity';
import {diagnosticsBridge} from '../../app/diagnosticsBridge';

interface Props {
  request: ReportRequest;
  onClose: () => void;
}

const message = (error: unknown) =>
  (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

interface Shown {
  summary: string[];
  warnings: string[];
  logLines: number;
  failed?: string;
}

/** What of a report's text is read for the glance (electron/diagnostics.cjs writes the rest). */
interface ReportBody {
  warnings?: string[];
}
interface ReportText {
  reading?: ReportBody;
  result?: ReportBody;
  asRead?: {result?: ReportBody};
  corrections?: {summary?: string[]};
  log?: unknown;
  failed?: {error: string};
}

/** The parts of a report worth seeing at a glance. */
function glance(text: string): Shown {
  const report = JSON.parse(text) as ReportText;
  const body: ReportBody = report.reading ?? report.result ?? report.asRead?.result ?? {};
  return {
    summary: report.corrections?.summary ?? [],
    warnings: body.warnings ?? [],
    logLines: Array.isArray(report.log) ? report.log.length : 0,
    ...(report.failed ? {failed: report.failed.error} : {}),
  };
}

export const ReportDialog: React.FC<Props> = ({request, onClose}) => {
  // The desktop app's own bridge, or the browser app's web one (a service on this computer): the same object each render.
  const bridge = diagnosticsBridge();
  const [report, setReport] = useState<{name: string; text: string; prompt: string} | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  useEffect(() => {
    bridge
      ?.report(request)
      .then(setReport)
      .catch((failure) => setError(message(failure)));
  }, [bridge, request]);

  const shown = useMemo(() => (report ? glance(report.text) : null), [report]);

  const save = async () => {
    if (!bridge || !report) return;
    try {
      const result = await bridge.save(report.text, report.name);
      if (result.saved) setSaved(result.name ?? 'the report');
    } catch (failure) {
      setError(message(failure));
    }
  };

  // The log folder, opened on this computer: the bridge answers with what went wrong, or nothing.
  const showLogs = async () => {
    try {
      const problem = await bridge?.showLogs();
      if (problem) setError(problem);
    } catch (failure) {
      setError(message(failure));
    }
  };

  // The prompt with the drawing's whole paths, for an agent on this computer; the saved report's writes the user's folder as ~.
  const copyPrompt = async () => {
    if (!report) return;
    try {
      await navigator.clipboard.writeText(report.prompt);
      setCopied(true);
    } catch (failure) {
      setError(message(failure));
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Report"
    >
      <div
        className="w-full max-w-3xl max-h-[88vh] bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col"
        data-testid="report"
      >
        <header className="px-5 py-3 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ClipboardList className="w-4 h-4 text-sky-400" />
            <h2 className="text-sm font-semibold text-slate-100">A report for the developers{report ? `: ${report.name}` : ''}</h2>
          </div>
          <button onClick={onClose} title="Close" className="text-slate-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </header>
        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-3 text-xs text-slate-300">
          <p className="leading-relaxed">
            It says what the drawing is made of (its layers, what each was read as, how many lines, fills, blocks and texts each holds), what the
            reading found and warned of, what you changed of it by hand since, the app&apos;s log about it, and a prompt for a coding agent. It holds no
            coordinates of the drawing, none of its texts beyond its labels and its layers&apos; and rooms&apos; names, and not the drawing itself. Nothing is
            sent: save it, look it over, and pass it on.
          </p>
          {error && (
            <div role="alert" className="flex items-start gap-2 p-2.5 rounded-lg bg-rose-950/50 border border-rose-900/70 text-rose-100">
              <AlertTriangle className="w-4 h-4 shrink-0 text-rose-300" />
              <span>{error}</span>
            </div>
          )}
          {!report && !error && (
            <div className="flex items-center gap-2 text-slate-400">
              <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
              Making the report
            </div>
          )}
          {shown && (
            <section className="space-y-1.5" data-testid="report-glance">
              {shown.failed && <div className="text-rose-200">The reading failed: {shown.failed}</div>}
              {shown.summary.length > 0 && (
                <div>
                  <div className="font-semibold text-slate-100">Changed by hand since it was read</div>
                  <ul className="list-disc pl-5">
                    {shown.summary.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                </div>
              )}
              {shown.warnings.length > 0 && (
                <div>
                  <div className="font-semibold text-slate-100">What the reading warned of</div>
                  <ul className="list-disc pl-5">
                    {shown.warnings.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="text-slate-400">{shown.logLines} lines of the app&apos;s log about it.</div>
            </section>
          )}
          {report && (
            <section className="rounded-lg border border-slate-800 bg-slate-950/50 p-2.5 space-y-1.5" data-testid="report-prompt">
              <div className="flex items-center gap-1.5 font-semibold text-slate-100">
                <Bot className="w-3.5 h-3.5 text-violet-300" />A prompt for a coding agent
              </div>
              <p className="leading-relaxed text-slate-400">
                For an agent working in a copy of {appIdentity().name}&apos;s code, on this computer or a developer&apos;s: it says what happened, what the drawing is made
                of and what you changed, where in the code to look, and how to check a change against the regression set without breaking how other
                drawings are read. Copied here, it names the drawing&apos;s files on this computer; the saved report&apos;s names them with your user folder as
                ~.
              </p>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => void copyPrompt()}
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-violet-700 hover:bg-violet-600 text-white font-semibold"
                  data-testid="report-copy-prompt"
                >
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'Copied' : 'Copy the prompt'}
                </button>
                <details className="flex-1">
                  <summary className="cursor-pointer text-slate-400 hover:text-slate-200">
                    Read it ({Math.round(report.prompt.length / 1024)} KB)
                  </summary>
                  <pre className="mt-2 p-2 max-h-[30vh] overflow-auto rounded bg-slate-950 border border-slate-800 text-[10px] leading-snug text-slate-300 whitespace-pre-wrap">
                    {report.prompt}
                  </pre>
                </details>
              </div>
            </section>
          )}
          {report && (
            <details>
              <summary className="cursor-pointer text-slate-400 hover:text-slate-200">All of it ({Math.round(report.text.length / 1024)} KB)</summary>
              <pre
                className="mt-2 p-2 max-h-[40vh] overflow-auto rounded bg-slate-950 border border-slate-800 text-[10px] leading-snug text-slate-300 whitespace-pre-wrap break-all"
                data-testid="report-text"
              >
                {report.text}
              </pre>
            </details>
          )}
          {saved && (
            <div className="text-emerald-300" data-testid="report-saved">
              Saved as {saved}.
            </div>
          )}
        </div>
        <footer className="px-5 py-3 border-t border-slate-800 flex items-center gap-2">
          <button
            onClick={() => void showLogs()}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-100"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            Show the log folder
          </button>
          <div className="flex-1" />
          <button
            onClick={() => void save()}
            disabled={!report}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-semibold"
            data-testid="report-save"
          >
            <Save className="w-3.5 h-3.5" />
            Save the report…
          </button>
        </footer>
      </div>
    </div>
  );
};
