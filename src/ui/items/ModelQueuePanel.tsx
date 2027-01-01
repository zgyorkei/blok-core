/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The project's 3D models, made in a batch (src/hooks/useModelQueue.ts):
 *
 *   - a chip in the header, how many products are still without one, or how
 *     far a batch has got, which opens the list;
 *   - a notice when products are without one, to make them all or choose;
 *   - the list, to choose which;
 *   - a card while they are made: how many are done, how long the rest
 *     should take, the one under way, and what failed.
 */

import React, {useEffect, useMemo, useState} from 'react';
import {AlertTriangle, Box, Check, ChevronDown, ChevronUp, Loader2, SkipForward, Square, Wand2, X} from 'lucide-react';
import {describeDuration, ModelProduct, piecesWithoutModelSource, productSeconds} from '../../data/modelQueue';
import {ModelJob, ModelQueue} from '../hooks/useModelQueue';
import {Item, ModelToolProgress} from '../../types/items';
import {itemsBridge} from '../../app/itemsBridge';
import {crossOriginFor} from '../crossOriginFor';

const STEPS: Record<string, string> = {
  unpack: 'Unpacking the 3D model tool, the first time only',
  page: "Looking on its product page for the maker's own model",
  load: 'Loading the model',
  prepare: 'Preparing the photo',
  reconstruct: 'Reconstructing it in 3D',
  mesh: 'Building its surface',
  straighten: 'Standing it upright',
  outline: 'Simplifying it to straight lines',
  write: 'Saving it',
};

export const megabytes = (bytes: number) => `${Math.round(bytes / 1e6).toLocaleString()} MB`;

/** What the model tool is doing, as it says. */
export function describeProgress(progress: ModelToolProgress | null): string {
  if (!progress) return 'Starting';
  if (progress.kind === 'fetch' && progress.step === 'fetch') {
    return progress.total
      ? `Downloading the model, once: ${megabytes(progress.bytes ?? 0)} of ${megabytes(progress.total)}`
      : 'Downloading the model, once';
  }
  return (progress.step && STEPS[progress.step]) ?? 'Working';
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What some products should take: their pages looked at, and models made where those have none. */
const estimateOf = (products: ModelProduct[], average: number) =>
  products.reduce((sum, product) => sum + productSeconds({...product, pageChecked: product.model?.pageChecked}, average), 0);

function counts(jobs: ModelJob[]) {
  const by = (state: ModelJob['state']) => jobs.filter((job) => job.state === state).length;
  return {total: jobs.length, done: by('done'), failed: by('failed'), skipped: by('skipped'), stopped: by('stopped'), waiting: by('waiting')};
}

/** The share of a batch done, the model under way counted by how far it has got. */
function batchShare(queue: ModelQueue): number {
  const {total, waiting} = counts(queue.jobs);
  if (!total) return 0;
  const finished = total - waiting - (queue.current ? 1 : 0);
  let partial = 0;
  if (queue.download && queue.download.total) partial = 0.5 * (queue.download.bytes / queue.download.total);
  else if (queue.elapsed !== null) partial = Math.min(0.95, queue.elapsed / queue.averageSeconds);
  return Math.min(1, (finished + partial) / total);
}

// ---- the header chip ---------------------------------------------------------------

export const ModelsChip: React.FC<{queue: ModelQueue; onOpen: () => void}> = ({queue, onOpen}) => {
  if (!queue.available) return null;
  const {total, done, waiting} = counts(queue.jobs);
  const active = queue.current || waiting > 0;
  if (!active && !queue.missing.length) return null;
  return (
    <button
      onClick={onOpen}
      data-testid="models-chip"
      title="3D models made from the products' photos"
      className="flex items-center gap-1 shrink-0 whitespace-nowrap text-[10px] font-mono px-1.5 py-0.5 rounded border text-sky-200 bg-sky-950/50 border-sky-800/70 hover:bg-sky-900/60"
    >
      {active ? <Loader2 className="w-3 h-3 animate-spin" /> : <Box className="w-3 h-3" />}
      {active
        ? `3D ${done}/${total}${queue.secondsLeft !== null ? ` · ${describeDuration(queue.secondsLeft).replace('about ', '')}` : ''}`
        : `3D · ${queue.missing.length} to make`}
    </button>
  );
};

// ---- the notice and the progress card, bottom left of the view ---------------------

export const ModelsOverlay: React.FC<{queue: ModelQueue; onOpen: () => void}> = ({queue, onOpen}) => {
  // Products the notice was put away for; one added later brings it back.
  const [dismissed, setDismissed] = useState<Set<string>>(() => new Set());
  const [listOpen, setListOpen] = useState(false);
  if (!queue.available) return null;

  const frame = 'absolute left-4 bottom-12 z-30 w-[22rem] max-w-[calc(100%-2rem)] rounded-xl bg-slate-900/95 backdrop-blur-md border shadow-2xl text-[11px]';
  const {total, done, failed, skipped, stopped, waiting} = counts(queue.jobs);

  if (total > 0) {
    const active = Boolean(queue.current) || waiting > 0;
    const problems = queue.jobs.filter((job) => job.state === 'failed');
    return (
      <div className={`${frame} border-sky-900/80 p-3 space-y-2`} data-testid="models-progress">
        <div className="flex items-center gap-2">
          {active ? (
            <Loader2 className="w-4 h-4 animate-spin text-sky-300 shrink-0" />
          ) : failed ? (
            <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0" />
          ) : (
            <Check className="w-4 h-4 text-emerald-400 shrink-0" />
          )}
          <div className="flex-1 min-w-0">
            <div className="font-semibold text-slate-100">
              {active ? 'Making 3D models' : stopped ? 'Stopped making 3D models' : '3D models made'}
            </div>
            <div className="text-slate-400" data-testid="models-progress-summary">
              {done} of {total} made
              {failed ? ` · ${failed} failed` : ''}
              {skipped ? ` · ${skipped} skipped` : ''}
              {active && queue.secondsLeft !== null ? ` · ${describeDuration(queue.secondsLeft)} left` : ''}
            </div>
          </div>
          {!active && (
            <button onClick={queue.clear} className="p-1 rounded text-slate-500 hover:text-slate-200 hover:bg-slate-800" title="Close">
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
          <div
            className={`h-full rounded-full transition-[width] duration-700 ${active ? 'bg-sky-500' : failed ? 'bg-amber-400' : 'bg-emerald-500'}`}
            style={{width: `${Math.round((active ? batchShare(queue) : done / total) * 100)}%`}}
          />
        </div>

        {queue.current && (
          <div className="text-slate-300">
            <div className="truncate" title={queue.current.name}>
              <span className="text-slate-500">Now: </span>
              {queue.current.name}
            </div>
            <div className="text-slate-500">
              {describeProgress(queue.progress)}
              {queue.download && queue.download.bytesPerSecond > 0
                ? ` · ${(queue.download.bytesPerSecond / 1e6).toFixed(1)} MB/s`
                : ''}
            </div>
          </div>
        )}

        {!active && problems.length > 0 && (
          <p className="text-amber-200/90">
            {problems.length === 1 ? `${problems[0].name}: ${problems[0].message}` : 'Some could not be made; see the list.'}
          </p>
        )}

        <div className="flex items-center gap-1.5 flex-wrap">
          {queue.current && (
            <button
              onClick={queue.skip}
              className="flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
              title="Stop this one and go on with the next"
            >
              <SkipForward className="w-3 h-3" /> Skip this one
            </button>
          )}
          {active && (
            <button onClick={queue.stopAll} className="flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-rose-900/70 text-slate-200">
              <Square className="w-3 h-3" /> Stop all
            </button>
          )}
          <button
            onClick={() => setListOpen((open) => !open)}
            className="ml-auto flex items-center gap-1 px-2 py-1 rounded text-slate-400 hover:text-slate-200 hover:bg-slate-800"
          >
            {listOpen ? <ChevronDown className="w-3 h-3" /> : <ChevronUp className="w-3 h-3" />} {listOpen ? 'Hide' : 'Show'} list
          </button>
        </div>

        {listOpen && (
          <ul className="max-h-48 overflow-y-auto space-y-0.5 pr-1" data-testid="models-progress-list">
            {queue.jobs.map((job, index) => (
              <li key={`${job.photo}-${index}`} className="flex items-center gap-1.5">
                <JobIcon job={job} />
                <span className="flex-1 truncate text-slate-300" title={job.name}>
                  {job.name}
                  {job.count > 1 ? <span className="text-slate-500"> ×{job.count}</span> : null}
                </span>
                <span className="shrink-0 text-slate-500 font-mono text-[10px]" title={job.message}>
                  {job.state === 'done'
                    ? job.how === 'page'
                      ? `maker's · ${job.seconds}s`
                      : job.how === 'kept'
                        ? 'kept'
                        : `${job.seconds}s`
                    : job.state === 'waiting'
                      ? 'waiting'
                      : job.state === 'running'
                        ? ''
                        : job.state}
                </span>
                {job.state === 'waiting' && (
                  <button onClick={() => queue.remove(job.photo)} className="text-slate-500 hover:text-slate-200" title="Take out of the queue">
                    <X className="w-3 h-3" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  const fresh = queue.missing.filter((product) => !dismissed.has(product.photo));
  if (!fresh.length) return null;
  const n = queue.missing.length;
  const restyle = queue.missing.filter((product) => product.stale === 'style').length;
  const outdated = queue.missing.filter((product) => product.stale === 'outdated').length;
  const pages = queue.missing.filter((product) => product.stale === 'page').length;
  // A page is looked at only where it has not been before.
  const withPage = queue.missing.filter((product) => product.page && !product.model?.pageChecked).length;
  const unmodelled = n - restyle - outdated - pages - queue.missing.filter((product) => product.stale === 'photo').length;
  const estimate = estimateOf(queue.missing, queue.averageSeconds);
  return (
    <div className={`${frame} border-slate-700 p-3 space-y-2`} data-testid="models-notice">
      <div className="flex items-start gap-2">
        <Box className="w-4 h-4 text-sky-300 shrink-0 mt-0.5" />
        <div className="flex-1">
          <div className="font-semibold text-slate-100">
            {pages === n
              ? `${plural(n, 'product')} whose page may have the maker's own 3D model`
              : restyle === n
                ? `${plural(n, 'model')} in the earlier, clay-like style`
                : outdated === n && !withPage
                  ? `${plural(n, 'model')} made before they took the photo's colours`
                  : unmodelled === n
                    ? `${plural(n, 'product')} without a 3D model`
                    : unmodelled === 0
                      ? `${plural(n, 'model')} to make again`
                      : `${plural(n, 'product')} to model, ${n - unmodelled} again`}
          </div>
          <div className="text-slate-400">
            {withPage
              ? `Taken from ${withPage === n ? 'their' : 'the'} product pages where they publish the maker's own, else made from their photos on this computer, `
              : restyle || outdated
                ? "Made again in straight lines and the photo's own colours, "
                : 'Made from their photos on this computer, '}
            {describeDuration(estimate)} for {n === 1 ? 'it' : 'all of them'}
            {queue.status && !queue.status.weights && unmodelled + restyle + outdated > 0
              ? `, after a download of about ${megabytes(queue.status.download)}, once, if one is made`
              : ''}
            .{unmodelled ? ' Until then they show as the shape of their type.' : pages && !outdated ? ' Those whose page has none keep the model they have.' : ''}
          </div>
        </div>
      </div>
      <div className="flex items-center gap-1.5">
        <button
          onClick={() => queue.enqueue(queue.missing.map((product) => product.photo))}
          className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-700 hover:bg-sky-600 text-white font-semibold"
        >
          <Wand2 className="w-3.5 h-3.5" /> Make all {n}
        </button>
        <button onClick={onOpen} className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200">
          Choose…
        </button>
        <button
          onClick={() => setDismissed(new Set(queue.missing.map((product) => product.photo)))}
          className="ml-auto px-2 py-1 rounded text-slate-400 hover:text-slate-200 hover:bg-slate-800"
        >
          Not now
        </button>
      </div>
    </div>
  );
};

const JobIcon: React.FC<{job: ModelJob}> = ({job}) => {
  switch (job.state) {
    case 'done':
      return <Check className="w-3 h-3 text-emerald-400 shrink-0" />;
    case 'running':
      return <Loader2 className="w-3 h-3 text-sky-300 animate-spin shrink-0" />;
    case 'failed':
      return <AlertTriangle className="w-3 h-3 text-amber-300 shrink-0" />;
    case 'waiting':
      return <span className="w-3 h-3 rounded-full border border-slate-600 shrink-0" />;
    default:
      return <X className="w-3 h-3 text-slate-500 shrink-0" />;
  }
};

// ---- the list ------------------------------------------------------------------------

export const ModelsDialog: React.FC<{queue: ModelQueue; items: Item[]; open: boolean; onClose: () => void}> = ({queue, items, open, onClose}) => {
  const [chosen, setChosen] = useState<Set<string>>(() => new Set());
  const photos = useMemo(() => queue.missing.map((product) => product.photo), [queue.missing]);
  // Everything chosen each time it opens.
  useEffect(() => {
    if (open) setChosen(new Set(photos));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  if (!open || !queue.available) return null;

  const mediaUrl = itemsBridge()?.mediaUrl;
  const picked = photos.filter((photo) => chosen.has(photo));
  const none = piecesWithoutModelSource(items);
  const running = Boolean(queue.current) || queue.jobs.some((job) => job.state === 'waiting');
  const toggle = (photo: string) =>
    setChosen((current) => {
      const next = new Set(current);
      if (next.has(photo)) next.delete(photo);
      else next.add(photo);
      return next;
    });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4" data-testid="models-dialog">
      <div className="w-full max-w-xl bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        <div className="flex items-center justify-between p-4 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <Box className="w-5 h-5 text-sky-300" />
            <div>
              <h3 className="font-bold text-white text-base">3D models</h3>
              <p className="text-[11px] text-slate-400">
                The maker&apos;s own, from each product&apos;s page where it publishes one; else made from its photo on this computer. One after another.
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>

        {photos.length === 0 ? (
          <p className="p-4 text-sm text-slate-300">
            {running ? 'Every product still to model is in the queue.' : 'Every product with a usable photo has its 3D model.'}
          </p>
        ) : (
          <>
            <div className="flex items-center justify-between px-4 py-2 bg-slate-950 border-b border-slate-800 text-[11px] text-slate-400">
              <span>
                {plural(photos.length, 'product')} to model · {picked.length} chosen
              </span>
              <span className="flex gap-2">
                <button onClick={() => setChosen(new Set(photos))} className="hover:text-slate-200">
                  All
                </button>
                <button onClick={() => setChosen(new Set())} className="hover:text-slate-200">
                  None
                </button>
              </span>
            </div>
            <ul className="flex-1 overflow-y-auto p-2 space-y-1" data-testid="models-dialog-list">
              {queue.missing.map((product) => (
                <li key={product.photo}>
                  <label className="flex items-center gap-3 p-2 rounded-lg hover:bg-slate-800/70 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={chosen.has(product.photo)}
                      onChange={() => toggle(product.photo)}
                      className="accent-sky-500"
                    />
                    <span className="w-10 h-10 rounded bg-slate-800 shrink-0 flex items-center justify-center overflow-hidden">
                      {mediaUrl ? <img src={mediaUrl(product.cutout)} crossOrigin={crossOriginFor(mediaUrl(product.cutout))} alt="" className="max-w-full max-h-full object-contain" /> : null}
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block truncate text-[12px] text-slate-100" title={product.name}>
                        {product.name}
                      </span>
                      <span className="text-[10px] text-slate-500">
                        {product.count > 1 ? `${product.count} pieces show it` : '1 piece'}
                        {product.stale === 'photo'
                          ? ' · its photo has changed since its model was made'
                          : product.stale === 'style'
                            ? ' · its model is in the earlier, clay-like style'
                            : product.stale === 'outdated'
                              ? " · its model was made before models took the photo's colours"
                              : product.stale === 'page'
                                ? " · its product page may have the maker's own model"
                                : ''}
                      </span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </>
        )}

        {(none.noPhoto > 0 || none.scene > 0 || none.reading > 0) && (
          <p className="px-4 py-2 text-[10px] text-slate-500 border-t border-slate-800">
            Not listed:{' '}
            {[
              none.noPhoto ? `${plural(none.noPhoto, 'piece')} with no photo` : '',
              none.scene ? `${plural(none.scene, 'piece')} whose photo shows more than the product` : '',
              none.reading ? `${plural(none.reading, 'piece')} whose photo is still being read` : '',
            ]
              .filter(Boolean)
              .join(', ')}
            .
          </p>
        )}

        <div className="flex items-center gap-2 p-4 border-t border-slate-800">
          <span className="flex-1 text-[11px] text-slate-400">
            {picked.length
              ? `${describeDuration(estimateOf(queue.missing.filter((product) => chosen.has(product.photo)), queue.averageSeconds))}${
                  queue.status && !queue.status.weights ? `, after a download of about ${megabytes(queue.status.download)}, once` : ''
                }${running ? ', after the ones already queued' : ''}`
              : 'Choose the products to make models of.'}
          </span>
          <button onClick={onClose} className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs">
            Cancel
          </button>
          <button
            disabled={!picked.length}
            onClick={() => {
              queue.enqueue(picked);
              onClose();
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-600 disabled:opacity-40 text-white text-xs font-semibold"
          >
            <Wand2 className="w-3.5 h-3.5" /> Make {picked.length ? plural(picked.length, 'model') : 'models'}
          </button>
        </div>
      </div>
    </div>
  );
};
