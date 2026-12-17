/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Start from a sample (src/data/samples.ts): typical places, made up and
 * furnished with real products, homes and workplaces, each made a project of
 * its own when chosen, to try the app on or to start from.
 */

import React, {useEffect, useState} from 'react';
import {Factory, Home, Loader2, X} from 'lucide-react';
import {offersItemMode} from '../../app/itemModes';
import {listSamples, loadSample, projectFromSample, SampleEntry} from '../../data/samples';
import {CreateProjectInput} from '../../projects/store';
import {PlanThumbnail} from './PlanThumbnail';
import {formatTotals} from '../../data/itemGrouping';

interface SampleGalleryProps {
  onCreate: (input: CreateProjectInput) => Promise<void>;
  onClose: () => void;
}

export const SampleGallery: React.FC<SampleGalleryProps> = ({onCreate, onClose}) => {
  const [samples, setSamples] = useState<SampleEntry[] | null>(null);
  const [collectedAt, setCollectedAt] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void listSamples().then(({samples: list, collectedAt: when}) => {
      setSamples(list);
      setCollectedAt(when);
    });
  }, []);

  const start = async (id: string) => {
    setBusy(id);
    setError(null);
    try {
      await onCreate(projectFromSample(await loadSample(id)));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(null);
    }
  };

  // An app that offers one kind of project offers only its samples.
  const group = (kind: 'domestic' | 'industrial') => (samples ?? []).filter((sample) => sample.kind === kind && offersItemMode(kind));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4" role="dialog" aria-label="Start from a sample" data-testid="sample-gallery">
      <div className="w-full max-w-5xl max-h-[90vh] flex flex-col rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-start justify-between gap-3 p-4 border-b border-slate-800">
          <div>
            <h3 className="font-bold text-white text-base">Start from a sample</h3>
            <p className="text-[11px] text-slate-400">
              Typical places, made up, furnished with real products: their names, sizes, prices and shop links as the shops listed them
              {collectedAt ? ` on ${new Date(collectedAt).toLocaleDateString()}` : ''}. The one chosen becomes a project of your own.
            </p>
          </div>
          <button onClick={onClose} className="p-1 rounded text-slate-500 hover:text-white" title="Close">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-5">
          {samples === null && (
            <p className="text-[12px] text-slate-400 flex items-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> Reading the samples
            </p>
          )}
          {samples?.length === 0 && <p className="text-[12px] text-slate-400">The samples are not with this copy of the app.</p>}
          {(['industrial', 'domestic'] as const).map((kind) =>
            group(kind).length ? (
              <section key={kind} className="space-y-2">
                <h4 className="text-[11px] font-mono uppercase tracking-wide text-slate-400 flex items-center gap-1.5">
                  {kind === 'domestic' ? <Home className="w-3.5 h-3.5" /> : <Factory className="w-3.5 h-3.5" />}
                  {kind === 'domestic' ? 'Homes' : 'Workplaces and public places'}
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {group(kind).map((sample) => (
                    <button
                      key={sample.id}
                      onClick={() => { void start(sample.id); }}
                      disabled={busy !== null}
                      className="text-left rounded-xl border border-slate-700 hover:border-rose-600 bg-slate-950/60 overflow-hidden disabled:opacity-60 flex flex-col"
                      data-testid="sample-card"
                      data-sample={sample.id}
                    >
                      <div className="h-32 bg-slate-950">
                        <PlanThumbnail outline={sample.outline} footprints={sample.footprints} />
                      </div>
                      <div className="p-3 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[13px] font-semibold text-white">{sample.title}</span>
                          {busy === sample.id && <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-400" />}
                        </div>
                        <p className="text-[11px] text-slate-400 leading-snug">{sample.summary}</p>
                        <p className="text-[10px] text-slate-500">
                          {Math.round(sample.area)} m² indoors{sample.outdoor ? ` · ${Math.round(sample.outdoor)} m² outdoors` : ''} · {sample.rooms} rooms · {sample.items} items
                          {sample.total ? ` · ${formatTotals([{amount: sample.total, currency: sample.currency}])} listed` : ''}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            ) : null,
          )}
          {error && <p className="text-[11px] text-rose-300">{error}</p>}
        </div>
      </div>
    </div>
  );
};
