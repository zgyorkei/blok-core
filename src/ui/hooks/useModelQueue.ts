/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Gets 3D models one after another: the products asked for, from the notice,
 * the list or a piece's own card, queued and done in turn. For each, the
 * model its product page publishes, the maker's own, where it has one
 * (electron/productModels.cjs); else one made from its photo by the model
 * tool (electron/models.cjs), which runs one at a time. A product already
 * modelled from its photo keeps that model when its page has none. Says how
 * far a batch has got and how long the rest should take, from how long
 * models take on this machine, learnt as they are made and kept between
 * sessions.
 *
 * One per open project, in the workspace; leaving the project stops it.
 * In the desktop app, or in a browser whose app set a web models bridge (a
 * service on this computer: src/app/modelsBridge.ts).
 */

import {createContext, useCallback, useContext, useEffect, useMemo, useRef, useState} from 'react';
import {
  DEFAULT_MODEL_SECONDS,
  isTodaysOutline,
  ModelProduct,
  nextAverage,
  productOf,
  productSeconds,
  productsWithoutModel,
  secondsLeft,
} from '../../data/modelQueue';
import {modelsBridge} from '../../app/modelsBridge';
import {Item, MODEL_STYLE, ModelToolProgress, ModelToolStatus} from '../../types/items';
import {UseItemsResult} from './useItems';

export type ModelJobState = 'waiting' | 'running' | 'done' | 'failed' | 'skipped' | 'stopped';

export interface ModelJob {
  photo: string;
  name: string;
  count: number;
  state: ModelJobState;
  /** Made from the photo, without looking at the product page; else the page first. */
  from?: 'photo';
  /** The page looked at again, though it was before. */
  force?: boolean;
  /** Its product page, whether that was looked at before, and why it was listed, when queued: what it should take. */
  page: string | null;
  pageChecked?: boolean;
  stale: ModelProduct['stale'];
  /** How it ended: the page's own model, one made from the photo, or the one it had kept. */
  how?: 'page' | 'photo' | 'kept';
  /** Seconds it took, once made. */
  seconds?: number;
  message?: string;
}

/** How a product is asked for: from its photo only, or with its page looked at again. */
export interface EnqueueOptions {
  from?: 'photo';
  force?: boolean;
}

export interface ModelQueue {
  /** Models can be made here: the desktop app, with its model tool. */
  available: boolean;
  status: ModelToolStatus | null;
  /** Products with no model that are not in the queue. */
  missing: ModelProduct[];
  /** This batch, in order: made, under way and waiting. */
  jobs: ModelJob[];
  /** The model under way. */
  current: ModelJob | null;
  progress: ModelToolProgress | null;
  /** The first download, while it runs. */
  download: {bytes: number; total: number; bytesPerSecond: number} | null;
  /** Seconds the model under way has been reconstructing; null while none is, or while it downloads. */
  elapsed: number | null;
  averageSeconds: number;
  secondsLeft: number | null;
  enqueue: (photos: string[], options?: EnqueueOptions) => void;
  /** Takes a waiting product out of the queue. */
  remove: (photo: string) => void;
  /** Stops the model under way and goes on with the next. */
  skip: () => void;
  /** Stops the model under way and empties the queue. */
  stopAll: () => void;
  /** Clears a finished batch. */
  clear: () => void;
  /** The latest job for a photo in this batch. */
  jobFor: (photo: string) => ModelJob | undefined;
}

export const ModelQueueContext = createContext<ModelQueue | null>(null);
export const useModelQueueContext = () => useContext(ModelQueueContext);

/** Seconds a model takes here, kept per machine. */
const AVERAGE_KEY = 'blok-ai.modelSeconds';
/** Where it was kept as BluePrAInt: read until it is learnt again. */
const OLD_AVERAGE_KEY = 'bluepraint.modelSeconds';

function storedAverage(): number {
  try {
    const value = Number(window.localStorage.getItem(AVERAGE_KEY) ?? window.localStorage.getItem(OLD_AVERAGE_KEY));
    return value > 5 && value < 3600 ? value : DEFAULT_MODEL_SECONDS;
  } catch {
    return DEFAULT_MODEL_SECONDS;
  }
}

const isActive = (job: ModelJob) => job.state === 'waiting' || job.state === 'running';

function failureMessage(failure: unknown): string {
  const message = failure instanceof Error ? failure.message : String(failure);
  return message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}

export function useModelQueue(items: Item[], applyToPhoto: UseItemsResult['applyToPhoto']): ModelQueue {
  // The desktop app's own bridge, else a browser's web one (src/app/modelsBridge.ts), the same object while it is set.
  const models = modelsBridge();
  const [status, setStatus] = useState<ModelToolStatus | null>(null);
  const [jobs, setJobs] = useState<ModelJob[]>([]);
  const [progress, setProgress] = useState<ModelToolProgress | null>(null);
  const [download, setDownload] = useState<ModelQueue['download']>(null);
  const [averageSeconds, setAverageSeconds] = useState(storedAverage);
  const [now, setNow] = useState(() => Date.now());

  const itemsRef = useRef(items);
  itemsRef.current = items;
  const applyRef = useRef(applyToPhoto);
  applyRef.current = applyToPhoto;
  /** A model under way, and when it began, and began reconstructing. */
  const busy = useRef(false);
  const jobStart = useRef<number | null>(null);
  const makeStart = useRef<number | null>(null);
  const downloadStart = useRef<{at: number; bytes: number} | null>(null);
  /** Why the model under way is being stopped. */
  const stopping = useRef<'skip' | 'all' | null>(null);

  const refreshStatus = useCallback(() => {
    models?.status().then(setStatus).catch(() => setStatus(null));
  }, [models]);

  useEffect(() => {
    if (!models) return undefined;
    refreshStatus();
    return models.onProgress((next) => {
      setProgress(next);
      // A model's time starts with the model, not with unpacking the tool the first time.
      if (next.kind === 'make' && next.step !== 'unpack' && makeStart.current === null) {
        makeStart.current = Date.now();
        setDownload(null);
      }
      if (next.kind === 'fetch' && next.step === 'fetch' && next.total) {
        const at = Date.now();
        const bytes = next.bytes ?? 0;
        if (!downloadStart.current) downloadStart.current = {at, bytes};
        const seconds = (at - downloadStart.current.at) / 1000;
        const bytesPerSecond = seconds >= 2 ? (bytes - downloadStart.current.bytes) / seconds : 0;
        setDownload({bytes, total: next.total, bytesPerSecond});
      }
    });
  }, [models, refreshStatus]);

  // Leaving the project stops the model under way: it would have nowhere to go.
  useEffect(
    () => () => {
      if (busy.current) {
        stopping.current = 'all';
        void models?.cancel();
      }
    },
    [models],
  );

  // The next waiting product, whenever none is under way.
  useEffect(() => {
    if (!models || busy.current) return;
    const next = jobs.find((job) => job.state === 'waiting');
    if (!next) return;
    const settle = (state: ModelJobState, extra: Partial<ModelJob> = {}) =>
      setJobs((list) => list.map((job) => (job.photo === next.photo && isActive(job) ? {...job, state, ...extra} : job)));
    const product = productOf(itemsRef.current, next.photo);
    if (!product) {
      settle('skipped', {message: 'Its photo has changed or gone since it was queued.'});
      return;
    }
    busy.current = true;
    jobStart.current = Date.now();
    makeStart.current = null;
    downloadStart.current = null;
    setProgress(null);
    setDownload(null);
    settle('running');
    const took = () => Math.round((Date.now() - (jobStart.current ?? Date.now())) / 1000);
    const stopped = (message: string): {state: ModelJobState; extra: Partial<ModelJob>} => ({
      state: message !== 'Stopped.' ? 'failed' : stopping.current === 'skip' ? 'skipped' : 'stopped',
      extra: {message},
    });

    const run = async (): Promise<{state: ModelJobState; extra: Partial<ModelJob>}> => {
      // The product page's own model first: the maker's, with every shelf and door a photo hides.
      let pageLooked = false;
      let pageFailure: string | null = null;
      // A model from this photo, of today's making, to keep should the page have none.
      const kept = product.model && product.model.source === product.photo && isTodaysOutline(product.model) ? product.model : null;
      if (next.from !== 'photo' && product.page && models.fromProductPage && (next.force || !product.model?.pageChecked)) {
        setProgress({kind: 'page', event: 'step', step: 'page'});
        try {
          const found = await models.fromProductPage({url: product.page, photo: product.photo});
          pageLooked = true;
          if (found.found) {
            applyRef.current(product.photo, {
              model: {
                file: found.file,
                source: product.photo,
                turn: 0,
                use: true,
                maker: found.publisher,
                createdAt: new Date().toISOString(),
                style: 'product',
                from: found.url,
              },
            });
            return {state: 'done', extra: {how: 'page', seconds: took()}};
          }
        } catch (failure) {
          pageFailure = failureMessage(failure);
        }
        if (stopping.current) return stopped('Stopped.');
        // No model of its own: the one made from the photo is the best there is, and says so.
        if (pageLooked && kept) {
          applyRef.current(product.photo, {model: {...kept, pageChecked: true}});
          return {state: 'done', extra: {how: 'kept', seconds: took(), message: 'Its product page has no 3D model; the one made from its photo stays.'}};
        }
        if (pageFailure && kept) return {state: 'failed', extra: {message: pageFailure}};
      }
      try {
        const made = await models.make({cutout: product.cutout, width: product.width, depth: product.depth, form: product.form, style: MODEL_STYLE});
        // One that came out too uncertain is kept, but not drawn: the shape stands in, and says why.
        applyRef.current(product.photo, {
          model: {
            file: made.file,
            source: product.photo,
            turn: 0,
            use: made.confident,
            maker: 'TripoSR',
            createdAt: new Date().toISOString(),
            style: made.style,
            ...(made.version ? {version: made.version} : {}),
            ...(made.confident ? {} : {uncertain: true}),
            ...(pageLooked || (product.model?.pageChecked && next.from !== 'photo') ? {pageChecked: true} : {}),
          },
        });
      } catch (failure) {
        return stopped(failureMessage(failure));
      }
      // Time reconstructing only: a first download, or a page, is not what the next ones will take.
      const seconds = (Date.now() - (makeStart.current ?? jobStart.current ?? Date.now())) / 1000;
      setAverageSeconds((average) => {
        const learnt = nextAverage(average, seconds);
        try {
          window.localStorage.setItem(AVERAGE_KEY, String(learnt));
        } catch {
          // Not kept; it is learnt again next time.
        }
        return learnt;
      });
      return {state: 'done', extra: {how: 'photo', seconds: took(), ...(pageFailure ? {message: `Made from its photo: ${pageFailure}`} : {})}};
    };

    void (async () => {
      const {state, extra} = await run();
      stopping.current = null;
      busy.current = false;
      jobStart.current = null;
      makeStart.current = null;
      setProgress(null);
      setDownload(null);
      settle(state, extra);
      refreshStatus();
    })();
  }, [jobs, models, refreshStatus]);

  const running = jobs.some((job) => job.state === 'running');
  // A clock for the time left, while a model is under way.
  useEffect(() => {
    if (!running) return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [running]);

  const enqueue = useCallback((photos: string[], options: EnqueueOptions = {}) => {
    setJobs((list) => {
      // A new batch once the last has finished, so its count starts afresh.
      const base = list.some(isActive) ? list : [];
      const queued = new Set(base.filter(isActive).map((job) => job.photo));
      const added: ModelJob[] = [];
      for (const photo of photos) {
        if (queued.has(photo)) continue;
        const product = productOf(itemsRef.current, photo);
        if (!product) continue;
        queued.add(photo);
        added.push({
          photo,
          name: product.name,
          count: product.count,
          state: 'waiting',
          page: product.page,
          ...(product.model?.pageChecked ? {pageChecked: true} : {}),
          stale: product.stale,
          ...(options.from ? {from: options.from} : {}),
          ...(options.force ? {force: true} : {}),
        });
      }
      return added.length ? [...base, ...added] : list;
    });
  }, []);

  const remove = useCallback((photo: string) => {
    setJobs((list) => list.filter((job) => !(job.photo === photo && job.state === 'waiting')));
  }, []);

  const skip = useCallback(() => {
    if (!busy.current) return;
    stopping.current = 'skip';
    void models?.cancel();
  }, [models]);

  const stopAll = useCallback(() => {
    setJobs((list) => list.map((job) => (job.state === 'waiting' ? {...job, state: 'stopped'} : job)));
    if (busy.current) {
      stopping.current = 'all';
      void models?.cancel();
    }
  }, [models]);

  const clear = useCallback(() => setJobs((list) => (list.some(isActive) ? list : [])), []);

  const missing = useMemo(() => {
    const queued = new Set(jobs.filter(isActive).map((job) => job.photo));
    return productsWithoutModel(items).filter((product) => !queued.has(product.photo));
  }, [items, jobs]);

  const current = jobs.find((job) => job.state === 'running') ?? null;
  const elapsed = current && !download && makeStart.current !== null ? Math.max(0, (now - makeStart.current) / 1000) : null;
  const waiting = jobs.filter((job) => job.state === 'waiting');
  const left = current
    ? secondsLeft({
        waiting: waiting.length,
        average: averageSeconds,
        waitingSeconds: waiting.reduce((sum, job) => sum + productSeconds({...job, pageChecked: job.pageChecked && !job.force}, averageSeconds, job.from === 'photo'), 0),
        elapsed: elapsed ?? 0,
        download,
      })
    : null;

  return {
    available: Boolean(models) && Boolean(status?.tool),
    status,
    missing,
    jobs,
    current,
    progress,
    download,
    elapsed,
    averageSeconds,
    secondsLeft: left,
    enqueue,
    remove,
    skip,
    stopAll,
    clear,
    jobFor: (photo) => [...jobs].reverse().find((job) => job.photo === photo),
  };
}
