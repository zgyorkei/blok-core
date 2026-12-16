/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Which project to switch & check this one against: the others on the same
 * floor plan, the same rooms in the same places. A duplicate of this project,
 * furnished another way, is the usual one.
 */

import React, {useEffect, useState} from 'react';
import {ArrowLeftRight, Loader2, X} from 'lucide-react';
import {ProjectStore} from '../../projects/store';
import {ProjectDocument, ProjectSummary} from '../../types/project';
import {planKey} from '../../data/compare';
import {formatTotals} from '../../data/itemGrouping';

interface CompareStartProps {
  store: ProjectStore;
  project: ProjectDocument;
  onPick: (other: ProjectDocument) => void;
  onClose: () => void;
}

export const CompareStart: React.FC<CompareStartProps> = ({store, project, onPick, onClose}) => {
  const [candidates, setCandidates] = useState<ProjectSummary[] | null>(null);
  const [others, setOthers] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const own = planKey(project.plan.rooms);
    store
      .list()
      .then((entries) => {
        const summaries = entries.flatMap((entry) => (entry.ok && entry.summary.id !== project.id ? [entry.summary] : []));
        setOthers(summaries.length);
        setCandidates(summaries.filter((summary) => summary.outline && planKey(summary.outline.rooms) === own));
      })
      .catch((err) => setError(err instanceof Error ? err.message : String(err)));
  }, [store, project]);

  const pick = async (id: string) => {
    setBusy(id);
    setError(null);
    try {
      onPick(await store.open(id));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4" role="dialog" aria-label="Switch and check" data-testid="compare-start">
      <div className="w-full max-w-lg rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-start justify-between gap-3 p-4 border-b border-slate-800">
          <div>
            <h3 className="font-bold text-white text-base flex items-center gap-2">
              <ArrowLeftRight className="w-4 h-4 text-sky-300" /> Switch &amp; check
            </h3>
            <p className="text-[11px] text-slate-400">
              See {project.name} in 3D or walking through, and switch its pieces, one by one or all at once, for another project&apos;s on the same floor plan.
            </p>
          </div>
          <button onClick={onClose} className="p-1 rounded text-slate-500 hover:text-white" title="Close">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-4 space-y-2 max-h-[60vh] overflow-y-auto">
          {candidates === null && !error && (
            <p className="text-[12px] text-slate-400 flex items-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> Looking for projects on this plan
            </p>
          )}
          {candidates?.length === 0 && (
            <p className="text-[12px] text-slate-400">
              No other project is on this floor plan{others ? ` (${others} on others)` : ''}. Duplicate this one on the project list, furnish the copy another way, and
              compare the two.
            </p>
          )}
          {candidates?.map((summary) => (
            <button
              key={summary.id}
              onClick={() => { void pick(summary.id); }}
              disabled={busy !== null}
              className="w-full text-left rounded-lg border border-slate-700 hover:border-sky-600 hover:bg-sky-950/30 p-3 disabled:opacity-60"
              data-testid="compare-candidate"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-semibold text-white">{summary.name}</span>
                {busy === summary.id && <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-400" />}
              </div>
              <div className="text-[11px] text-slate-400">
                {summary.pieceCount} items · {formatTotals(summary.totals) ?? 'nothing priced'} · {summary.itemMode} · changed {new Date(summary.updatedAt).toLocaleDateString()}
              </div>
            </button>
          ))}
          {error && <p className="text-[11px] text-rose-300">{error}</p>}
        </div>
      </div>
    </div>
  );
};
