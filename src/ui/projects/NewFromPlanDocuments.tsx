/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * A new project from plan documents: the architect's PDFs, read by the
 * desktop app's floor plan tool. Three steps. The documents, every page with
 * what it is taken as, and the flat. The derivation, as it goes. And the
 * result: the plan, how it was read, and what each revised sheet changes,
 * each change to take or leave, before it becomes a project.
 */

import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Circle,
  ClipboardList,
  FilePlus2,
  FileText,
  Layers,
  Loader2,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {DeriveProgress, DeriveResult, PageRole, PickedDocument, PlanDocumentPage, Prepared, PreparedPage} from '../../types/planDocuments';
import {basePageOf, buildRequest, floorPlanPage, needsPreparing, PageRoles, preparedFor, problemsWith, suggestRoles} from '../../projects/planDocumentRoles';
import {PreparePage} from './prepare/PreparePage';
import {applyRevisions, ceilingKey, ceilingsFrom, changeKey, describeSheet, suggestedChoices} from '../../projects/planRevision';
import {PlanThumbnail} from './PlanThumbnail';
import {startingItemMode} from '../../app/itemModes';
import {ItemModeSwitch} from './ItemModeSwitch';
import {ItemMode, ReportRequest} from '../../types/items';
import {ReportDialog} from '../diagnostics/ReportDialog';
import {diagnosticsBridge} from '../../app/diagnosticsBridge';
import {planDocumentsBridge} from '../../app/planDocumentsBridge';
import {crossOriginFor} from '../crossOriginFor';

interface Props {
  onClose: () => void;
  /** The new project's id, once it is made. */
  onCreated: (id: string) => void;
}

const ROLE_LABELS: Record<PageRole, string> = {
  floorPlan: 'Floor plan sheet',
  revision: 'Revised floor plan',
  electrical: 'Electrical sheet',
  mechanical: 'Mechanical sheet',
  unused: 'Not used',
};

const ROLE_HINTS: Record<PageRole, string> = {
  floorPlan: 'The plan is derived from this page: rooms, walls, doors, windows, fittings and dimensions.',
  revision: 'Compared with the floor plan sheet: the fittings it moves and the areas it restates are offered for you to take.',
  electrical: 'Its sockets, switches and lights become a layer over the plan.',
  mechanical: 'Its pipes, drains and ducts become a layer over the plan.',
  unused: 'Left out.',
};

const megabytes = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
const m2 = (value: number | null | undefined) => (typeof value === 'number' ? `${value.toFixed(2).replace('.', ',')} m²` : '—');
const message = (error: unknown) => (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

type Phase = 'documents' | 'deriving' | 'review';

interface Step {
  key: string;
  title: string;
  state: 'waiting' | 'running' | 'done';
}

export const NewFromPlanDocuments: React.FC<Props> = ({onClose, onCreated}) => {
  const bridge = planDocumentsBridge();
  const [documents, setDocuments] = useState<PickedDocument[]>([]);
  const [roles, setRoles] = useState<PageRoles>({});
  const [flat, setFlat] = useState<string | null>(null);
  const [name, setName] = useState('');
  // Domestic or industrial: chosen with the name, as on the project list; the one kind an app offers, when it offers one.
  const [itemMode, setItemMode] = useState<ItemMode>(startingItemMode);
  const [nameTouched, setNameTouched] = useState(false);
  const [phase, setPhase] = useState<Phase>('documents');
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [steps, setSteps] = useState<Step[]>([]);
  const [log, setLog] = useState<string[]>([]);
  const [showLog, setShowLog] = useState(false);
  const [started, setStarted] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [result, setResult] = useState<DeriveResult | null>(null);
  const [taken, setTaken] = useState<Record<string, boolean>>({});
  const [creating, setCreating] = useState(false);
  const [enlarged, setEnlarged] = useState<{url: string; title: string} | null>(null);
  const jobRef = useRef<string | null>(null);
  const settledRef = useRef(false);
  // The floor plan sheet as prepared by hand, and the page open to prepare.
  const [prepared, setPrepared] = useState<PreparedPage | null>(null);
  const [editing, setEditing] = useState<{doc: PickedDocument; page: number; data: Prepared} | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  // A report for the developers: on the derivation under review, or on the last that failed.
  const [reporting, setReporting] = useState<ReportRequest | null>(null);
  const [deriveFailed, setDeriveFailed] = useState(false);
  const canReport = Boolean(diagnosticsBridge());
  const preparedRef = useRef<PreparedPage | null>(null);
  preparedRef.current = prepared;

  const floor = floorPlanPage(documents, roles);
  const floorPrepared = floor && preparedFor(prepared, floor.doc, floor.page) ? prepared : null;
  const preparedFlats = useMemo(() => (floorPrepared ? [{code: floorPrepared.flat, rooms: floorPrepared.rooms.length}] : null), [floorPrepared]);
  const flats = preparedFlats ?? (floor && !needsPreparing(floor.page) ? floor.page.flats : []);
  const problems = problemsWith(documents, roles, flat, prepared);

  // A preparation of a page that is no longer the floor plan sheet is let go.
  useEffect(() => {
    if (prepared && !floorPrepared) {
      void bridge?.dropPrepared(prepared.prepId);
      setPrepared(null);
    }
  }, [prepared, floorPrepared, bridge]);
  useEffect(
    () => () => {
      if (preparedRef.current && !settledRef.current) void bridge?.dropPrepared(preparedRef.current.prepId);
    },
    [bridge],
  );

  const openPrepare = async (doc: PickedDocument, page: number, kind: 'vector' | 'scan') => {
    if (!bridge) return;
    setError(null);
    // The same page, prepared the same way, opens where it was left.
    if (prepared && prepared.docId === doc.id && prepared.page === page && prepared.kind === kind) {
      setEditing({doc, page, data: prepared.prepared});
      return;
    }
    setOpening(`${doc.id}:${page}`);
    try {
      const data = await bridge.prepare(doc.id, page, kind);
      setEditing({doc, page, data});
    } catch (failure) {
      setError(message(failure));
    } finally {
      setOpening(null);
    }
  };

  // A flat that is not on the floor plan sheet any more is no choice.
  useEffect(() => {
    if (flat && !flats.some((f) => f.code === flat)) setFlat(null);
    if (!flat && flats.length === 1) setFlat(flats[0].code);
  }, [flats, flat]);
  useEffect(() => {
    if (!nameTouched) setName(flat ?? '');
  }, [flat, nameTouched]);

  // What the tool reports as it derives.
  useEffect(() => {
    if (!bridge) return undefined;
    return bridge.onProgress((progress: DeriveProgress) => {
      if (jobRef.current && progress.jobId !== jobRef.current) return;
      jobRef.current = progress.jobId;
      if (progress.event === 'step' && progress.step) {
        setSteps((current) =>
          current.map((s) =>
            s.key === progress.step ? {...s, state: 'running'} : s.state === 'running' ? {...s, state: 'done'} : s,
          ),
        );
      } else if (progress.event === 'log' && progress.text) {
        setLog((current) => [...current.slice(-400), progress.text!]);
      }
    });
  }, [bridge]);

  useEffect(() => {
    if (phase !== 'deriving') return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [phase]);

  // Leaving without making the project lets the derivation go.
  useEffect(
    () => () => {
      if (jobRef.current && !settledRef.current) void bridge?.cancel(jobRef.current);
    },
    [bridge],
  );

  const add = async () => {
    if (!bridge) return;
    setError(null);
    setAdding(true);
    try {
      const picked = await bridge.pick();
      if (picked.canceled) return;
      const merged = [...documents];
      for (const doc of picked.documents) if (!merged.some((d) => d.id === doc.id)) merged.push(doc);
      setDocuments(merged);
      setRoles((current) => suggestRoles(merged, current));
    } catch (failure) {
      setError(message(failure));
    } finally {
      setAdding(false);
    }
  };

  const removeDocument = (id: string) => {
    const rest = documents.filter((d) => d.id !== id);
    setDocuments(rest);
    setRoles((current) => {
      const next = {...current};
      delete next[id];
      return suggestRoles(rest, next);
    });
  };

  const setRole = (docId: string, page: number, role: PageRole) =>
    setRoles((current) => {
      const next: PageRoles = Object.fromEntries(Object.entries(current).map(([id, pages]) => [id, {...pages}]));
      // One floor plan sheet: choosing another sets the old one aside.
      if (role === 'floorPlan') {
        for (const pages of Object.values(next)) for (const p of Object.keys(pages)) if (pages[Number(p)] === 'floorPlan') pages[Number(p)] = 'unused';
      }
      next[docId] = {...(next[docId] ?? {}), [page]: role};
      return next;
    });

  const derive = async () => {
    if (!bridge || !flat || problems.length) return;
    setError(null);
    setDeriveFailed(false);
    const request = buildRequest(documents, roles, flat, prepared);
    const titles = [
      {key: 'survey', title: request.floorPlan.prepared ? 'Reading the prepared floor plan sheet' : 'Reading the floor plan sheet'},
      {key: 'derive', title: 'Tracing the rooms and walls'},
      {key: 'build', title: 'Building the plan: walls, doors, windows, fittings, dimensions'},
      ...request.trades.map((t, i) => ({
        key: `trade-${i}`,
        title: `Adding the ${Object.values(t.pages).sort().join(' and ')} sheet from ${documents.find((d) => d.id === t.document)?.name}`,
      })),
      ...request.revisions.map((r, i) => ({
        key: `revision-${i}`,
        title: `Comparing the revised sheet ${documents.find((d) => d.id === r.document)?.name}, page ${r.page}`,
      })),
    ];
    setSteps(titles.map((t) => ({...t, state: 'waiting'})));
    setLog([]);
    setStarted(Date.now());
    setNow(Date.now());
    jobRef.current = null;
    settledRef.current = false;
    setPhase('deriving');
    try {
      const derived = await bridge.derive(request);
      jobRef.current = derived.jobId;
      setSteps((current) => current.map((s) => ({...s, state: 'done'})));
      setResult(derived);
      setTaken(suggestedChoices(derived.revisions));
      setPhase('review');
    } catch (failure) {
      jobRef.current = null;
      setPhase('documents');
      const text = message(failure);
      if (text !== 'Stopped.') {
        setError(text);
        setDeriveFailed(true);
      }
    }
  };

  const stop = () => {
    if (jobRef.current) void bridge?.cancel(jobRef.current);
  };

  const back = () => {
    if (jobRef.current) void bridge?.cancel(jobRef.current);
    jobRef.current = null;
    setResult(null);
    setPhase('documents');
  };

  const create = async () => {
    if (!bridge || !result) return;
    setError(null);
    setCreating(true);
    try {
      const plan = applyRevisions(result.plan, result.revisions, taken);
      const ceilings = ceilingsFrom(result.plan, result.revisions, taken);
      const created = (await bridge.commit(result.jobId, {name: name.trim() || result.flat, plan, ceilings, itemMode})) as {id: string};
      // The prepared page went with the project.
      settledRef.current = true;
      preparedRef.current = null;
      onCreated(created.id);
    } catch (failure) {
      setError(message(failure));
    } finally {
      setCreating(false);
    }
  };

  const close = () => {
    if (phase === 'deriving') stop();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4" role="dialog" aria-modal="true" aria-label="New project from plan documents">
      <div className="w-full max-w-6xl h-[90vh] bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col" data-testid="plan-documents">
        <header className="flex items-center gap-3 px-5 py-3.5 border-b border-slate-800 shrink-0">
          <FilePlus2 className="w-5 h-5 text-rose-400" />
          <div className="flex-1 min-w-0">
            <h2 className="text-sm font-bold text-white">New project from plan documents</h2>
            <p className="text-[11px] text-slate-400">
              {phase === 'documents' && 'The architect\'s PDFs: the floor plan sheet, and any revised, electrical or mechanical sheets of the flat.'}
              {phase === 'deriving' && 'The floor plan tool is reading the documents. It runs on this computer; nothing is sent anywhere.'}
              {phase === 'review' && 'The plan as derived. Check it, choose what to take from the revised sheets, and make the project.'}
              {phase === 'review' && result && canReport && (
                <button
                  onClick={() => setReporting({kind: 'plan-reading', jobId: result.jobId})}
                  className="ml-2 inline-flex items-center gap-1 underline text-slate-400 hover:text-slate-200"
                  data-testid="plan-report-reading"
                >
                  <ClipboardList className="w-3 h-3" />
                  Not what you expected? A report on this derivation
                </button>
              )}
            </p>
          </div>
          <ol className="hidden md:flex items-center gap-2 text-[10px] font-mono uppercase tracking-wider">
            {(['documents', 'deriving', 'review'] as Phase[]).map((p, i) => (
              <li key={p} className={`px-2 py-0.5 rounded ${phase === p ? 'bg-rose-950 text-rose-200 border border-rose-800' : 'text-slate-500'}`}>
                {i + 1}. {p === 'documents' ? 'Documents' : p === 'deriving' ? 'Deriving' : 'Review'}
              </li>
            ))}
          </ol>
          <button onClick={close} title="Close" className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800">
            <X className="w-4 h-4" />
          </button>
        </header>

        {error && (
          <div role="alert" className="mx-5 mt-3 flex items-start gap-2 p-3 rounded-lg bg-rose-950/50 border border-rose-900/70 text-xs text-rose-100">
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-300" />
            <span className="flex-1 whitespace-pre-line">
              {error}
              {deriveFailed && canReport && (
                <button
                  onClick={() => setReporting({kind: 'plan-reading'})}
                  className="mt-1 flex items-center gap-1 text-[11px] text-rose-200 underline hover:text-white"
                  data-testid="plan-report-failure"
                >
                  <ClipboardList className="w-3 h-3" />
                  A report on what went wrong, for the developers
                </button>
              )}
            </span>
            <button onClick={() => setError(null)} title="Dismiss" className="text-rose-300 hover:text-white">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4">
          {phase === 'documents' && (
            <DocumentsStep
              documents={documents}
              roles={roles}
              onRole={setRole}
              onRemove={removeDocument}
              onAdd={() => void add()}
              adding={adding}
              flats={flats}
              flat={flat}
              onFlat={setFlat}
              name={name}
              onName={(value) => {
                setName(value);
                setNameTouched(true);
              }}
              problems={documents.length ? problems : []}
              onEnlarge={setEnlarged}
              prepared={prepared}
              opening={opening}
              onPrepare={(doc, page, kind) => void openPrepare(doc, page, kind)}
            />
          )}
          {phase === 'deriving' && <DerivingStep steps={steps} log={log} showLog={showLog} onToggleLog={() => setShowLog((v) => !v)} seconds={(now - started) / 1000} />}
          {phase === 'review' && result && <ReviewStep result={result} taken={taken} onTake={(key, value) => setTaken((t) => ({...t, [key]: value}))} onEnlarge={setEnlarged} />}
        </div>

        <footer className="flex items-center gap-2 px-5 py-3 border-t border-slate-800 bg-slate-900/60 shrink-0">
          {phase === 'documents' && (
            <>
              <span className="text-[11px] text-slate-500 flex-1">
                {documents.length
                  ? problems.length
                    ? `${problems.length} thing${problems.length > 1 ? 's' : ''} to settle before deriving`
                    : 'Ready to derive the plan. It takes a minute or two.'
                  : 'Add the documents to start.'}
              </span>
              <button onClick={close} className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200">
                Cancel
              </button>
              <button
                onClick={() => void derive()}
                disabled={!documents.length || problems.length > 0}
                className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-xs font-semibold text-white"
              >
                Derive the plan
              </button>
            </>
          )}
          {phase === 'deriving' && (
            <>
              <span className="text-[11px] text-slate-500 flex-1">A large sheet takes a minute or two to read.</span>
              <button onClick={stop} className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200">
                Stop
              </button>
            </>
          )}
          {phase === 'review' && (
            <>
              <ItemModeSwitch value={itemMode} onChange={setItemMode} disabled={creating} label="Type of the new project" />
              <label className="flex items-center gap-2 text-[11px] text-slate-400 flex-1">
                Project name
                <input
                  value={name}
                  onChange={(event) => {
                    setName(event.target.value);
                    setNameTouched(true);
                  }}
                  maxLength={120}
                  aria-label="Project name"
                  className="w-64 px-2 py-1 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 focus:outline-none focus:border-rose-700"
                />
              </label>
              <button onClick={back} disabled={creating} className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs font-semibold text-slate-200">
                Back to the documents
              </button>
              <button
                onClick={() => void create()}
                disabled={creating || !name.trim()}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-xs font-semibold text-white"
              >
                {creating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Make the project
              </button>
            </>
          )}
        </footer>
      </div>

      {enlarged && (
        <div className="fixed inset-0 z-[60] bg-black/85 flex flex-col items-center justify-center p-6" onClick={() => setEnlarged(null)} data-testid="plan-documents-lightbox">
          <div className="text-sm text-slate-200 mb-3">{enlarged.title}</div>
          <img src={enlarged.url} alt={enlarged.title} crossOrigin={crossOriginFor(enlarged.url)} className="max-w-full max-h-[85vh] object-contain bg-white rounded-lg" />
          <div className="text-[11px] text-slate-500 mt-2">Click anywhere or press Esc to close</div>
        </div>
      )}
      <EscapeCloses onEscape={() => (enlarged ? setEnlarged(null) : undefined)} />

      {reporting && <ReportDialog request={reporting} onClose={() => setReporting(null)} />}

      {editing && (
        <PreparePage
          documentId={editing.doc.id}
          documentName={editing.doc.name}
          page={editing.page}
          prepared={editing.data}
          earlier={prepared}
          onCancel={() => {
            // A page opened afresh and left is let go; one prepared before stays as it was.
            if (!prepared || prepared.prepId !== editing.data.prepId) void bridge?.dropPrepared(editing.data.prepId);
            setEditing(null);
          }}
          onDone={(page) => {
            if (prepared && prepared.prepId !== page.prepId) void bridge?.dropPrepared(prepared.prepId);
            setPrepared(page);
            setFlat(page.flat);
            setEditing(null);
          }}
        />
      )}
    </div>
  );
};

const EscapeCloses: React.FC<{onEscape: () => void}> = ({onEscape}) => {
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onEscape();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onEscape]);
  return null;
};

// ---- step 1: the documents ------------------------------------------------------

const DocumentsStep: React.FC<{
  documents: PickedDocument[];
  roles: PageRoles;
  onRole: (docId: string, page: number, role: PageRole) => void;
  onRemove: (id: string) => void;
  onAdd: () => void;
  adding: boolean;
  flats: {code: string; rooms: number}[];
  flat: string | null;
  onFlat: (code: string) => void;
  name: string;
  onName: (value: string) => void;
  problems: string[];
  onEnlarge: (picture: {url: string; title: string}) => void;
  prepared: PreparedPage | null;
  opening: string | null;
  onPrepare: (doc: PickedDocument, page: number, kind: 'vector' | 'scan') => void;
}> = ({documents, roles, onRole, onRemove, onAdd, adding, flats, flat, onFlat, name, onName, problems, onEnlarge, prepared, opening, onPrepare}) => (
  <div className="space-y-4">
    <div className="flex items-start gap-3">
      <button
        onClick={onAdd}
        disabled={adding}
        className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-xs font-semibold text-white shrink-0"
      >
        {adding ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
        {adding ? 'Reading the documents…' : 'Add plan documents'}
      </button>
      <p className="text-[11px] text-slate-400 leading-relaxed">
        PDFs exported from the architect&apos;s CAD program, several at once if you like: the floor plan sheet the flat is on, and
        any later revised sheets of it, or its electrical and mechanical sheets. Each page is read for what it is; check what
        each is taken as below. A floor plan sheet the tool cannot read as it is, one printed through another program or a scan
        or photo of one, is prepared by hand first: you say what its lines are, or trace it.
      </p>
    </div>

    {documents.map((doc) => (
      <section key={doc.id} className="rounded-xl border border-slate-800 bg-slate-950/40" data-document={doc.name}>
        <div className="flex items-center gap-2 px-4 py-2.5 border-b border-slate-800">
          <FileText className="w-4 h-4 text-slate-400" />
          <span className="text-xs font-semibold text-slate-100 truncate">{doc.name}</span>
          <span className="text-[10px] font-mono text-slate-500">
            {megabytes(doc.bytes)}
            {doc.pageCount ? ` · ${doc.pageCount} page${doc.pageCount > 1 ? 's' : ''}` : ''}
          </span>
          <button onClick={() => onRemove(doc.id)} title="Take this document out" aria-label={`Remove ${doc.name}`} className="ml-auto p-1 rounded text-slate-500 hover:text-rose-300 hover:bg-slate-800">
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
        {doc.error ? (
          <p className="px-4 py-3 text-xs text-rose-200 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-300" /> {doc.error}
          </p>
        ) : (
          <div className="p-3 grid grid-cols-1 lg:grid-cols-2 gap-3">
            {(doc.pages ?? []).map((page) => (
              <PageCard
                key={page.index}
                doc={doc}
                page={page}
                role={roles[doc.id]?.[page.index] ?? 'unused'}
                isBase={basePageOf(doc, roles) === page.index && (doc.pages ?? []).some((p) => ['electrical', 'mechanical'].includes(roles[doc.id]?.[p.index] ?? ''))}
                onRole={(role) => onRole(doc.id, page.index, role)}
                onEnlarge={onEnlarge}
                prepared={preparedFor(prepared, doc, page) ? prepared : null}
                opening={opening === `${doc.id}:${page.index}`}
                onPrepare={(kind) => onPrepare(doc, page.index, kind)}
              />
            ))}
          </div>
        )}
      </section>
    ))}

    {flats.length > 0 && (
      <section className="rounded-xl border border-slate-800 bg-slate-950/40 p-4 space-y-3">
        <div>
          <div className="text-xs font-semibold text-slate-100">The flat</div>
          <p className="text-[11px] text-slate-400">Flats labelled on the floor plan sheet, with how many rooms each has there.</p>
        </div>
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Flat">
          {flats.map((f) => (
            <button
              key={f.code}
              role="radio"
              aria-checked={flat === f.code}
              onClick={() => onFlat(f.code)}
              className={`px-2.5 py-1 rounded-lg border text-xs font-mono ${
                flat === f.code ? 'bg-rose-950/80 border-rose-700 text-rose-100' : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-600'
              }`}
            >
              {f.code} <span className="text-[10px] text-slate-500">· {f.rooms} rooms</span>
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-[11px] text-slate-400">
          Project name
          <input
            value={name}
            onChange={(event) => onName(event.target.value)}
            maxLength={120}
            aria-label="Project name"
            className="w-64 px-2 py-1 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 focus:outline-none focus:border-rose-700"
          />
        </label>
      </section>
    )}

    {problems.length > 0 && (
      <ul className="space-y-1" data-testid="plan-documents-problems">
        {problems.map((p) => (
          <li key={p} className="flex items-start gap-2 text-[11px] text-amber-200">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-400 mt-0.5" /> {p}
          </li>
        ))}
      </ul>
    )}
  </div>
);

const PageCard: React.FC<{
  doc: PickedDocument;
  page: PlanDocumentPage;
  role: PageRole;
  isBase: boolean;
  onRole: (role: PageRole) => void;
  onEnlarge: (picture: {url: string; title: string}) => void;
  prepared: PreparedPage | null;
  opening: boolean;
  onPrepare: (kind: 'vector' | 'scan') => void;
}> = ({doc, page, role, isBase, onRole, onEnlarge, prepared, opening, onPrepare}) => {
  const need = role === 'floorPlan' ? needsPreparing(page) : null;
  const facts = [page.paper, page.scale ? `1:${page.scale}` : null, page.date].filter(Boolean).join(' · ');
  const flatsText = page.flats.length
    ? `Flats: ${page.flats.map((f) => f.code).join(', ')}`
    : page.shortCodes
      ? `One flat's rooms (${page.shortCodes} labels)`
      : page.textSpans === 0
        ? 'No text: a scan?'
        : 'No room labels';
  return (
    <div className={`flex gap-3 p-2.5 rounded-lg border ${role === 'unused' ? 'border-slate-800 opacity-70' : 'border-slate-700 bg-slate-900'}`} data-page={page.index}>
      <button
        onClick={() => onEnlarge({url: page.thumbnail, title: `${doc.name}, page ${page.index}`})}
        title="See it larger"
        className="w-28 h-24 shrink-0 rounded bg-white overflow-hidden flex items-center justify-center"
      >
        <img src={page.thumbnail} alt={`Page ${page.index}`} crossOrigin={crossOriginFor(page.thumbnail)} className="max-w-full max-h-full object-contain" />
      </button>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold text-slate-100">Page {page.index}</span>
          {page.title && <span className="text-[11px] text-slate-300 truncate">{page.title}</span>}
        </div>
        <div className="text-[10px] font-mono text-slate-500">{facts || '—'}</div>
        <div className="text-[10px] text-slate-400">{flatsText}</div>
        <select
          value={role}
          onChange={(event) => onRole(event.target.value as PageRole)}
          aria-label={`Page ${page.index} of ${doc.name} is`}
          className="mt-1 w-full px-2 py-1 rounded bg-slate-950 border border-slate-800 text-[11px] text-slate-200"
        >
          {(Object.keys(ROLE_LABELS) as PageRole[]).map((r) => (
            <option key={r} value={r}>
              {ROLE_LABELS[r]}
            </option>
          ))}
        </select>
        <p className="text-[10px] text-slate-500 leading-snug">
          {ROLE_HINTS[role]}
          {isBase && ' The electrical and mechanical sheets of this document are read against it.'}
        </p>
        {role === 'floorPlan' && prepared && (
          <div className="flex items-center gap-2 p-1.5 rounded bg-emerald-950/40 border border-emerald-900/60 text-[10px] text-emerald-200" data-testid="page-prepared">
            <Check className="w-3 h-3 shrink-0" />
            <span className="flex-1">
              {prepared.kind === 'scan' ? 'Traced' : 'Prepared'}: {prepared.rooms.filter((r) => !r.leaked).length} of {prepared.rooms.length} rooms close, as flat {prepared.flat}.
            </span>
            <button onClick={() => onPrepare(prepared.kind)} className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-100">
              Change
            </button>
          </div>
        )}
        {need && !prepared && (
          <div className="p-1.5 rounded bg-amber-950/40 border border-amber-900/60 text-[10px] text-amber-100 space-y-1" data-testid="page-needs-preparing">
            <div>
              {need === 'scan'
                ? 'A picture, with no lines or text to read: trace it, with the walls found for you.'
                : page.knownStyles
                  ? 'It labels no flat the way the tool finds one: say which flat it is, and check what its lines are.'
                  : 'Its walls are not in the pens the tool reads them by, as a sheet printed through another program draws them: say what its lines are.'}
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => onPrepare(need)}
                disabled={opening}
                className="flex items-center gap-1 px-2 py-0.5 rounded bg-amber-700 hover:bg-amber-600 disabled:opacity-50 text-white font-semibold"
              >
                {opening && <Loader2 className="w-3 h-3 animate-spin" />}
                {need === 'scan' ? 'Trace this scan' : 'Prepare this page'}
              </button>
              {need === 'vector' && (
                <button onClick={() => onPrepare('scan')} disabled={opening} className="text-amber-300 hover:text-amber-100 underline">
                  or trace it from its picture
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

// ---- step 2: deriving -------------------------------------------------------------

const DerivingStep: React.FC<{steps: Step[]; log: string[]; showLog: boolean; onToggleLog: () => void; seconds: number}> = ({
  steps,
  log,
  showLog,
  onToggleLog,
  seconds,
}) => (
  <div className="max-w-2xl mx-auto space-y-4 py-4" data-testid="plan-documents-progress">
    <ol className="space-y-2">
      {steps.map((s) => (
        <li key={s.key} className="flex items-center gap-2.5 text-xs" data-step={s.key} data-state={s.state}>
          {s.state === 'done' ? (
            <Check className="w-4 h-4 text-emerald-400" />
          ) : s.state === 'running' ? (
            <Loader2 className="w-4 h-4 text-rose-400 animate-spin" />
          ) : (
            <Circle className="w-4 h-4 text-slate-700" />
          )}
          <span className={s.state === 'waiting' ? 'text-slate-500' : 'text-slate-100'}>{s.title}</span>
        </li>
      ))}
    </ol>
    <div className="text-[11px] font-mono text-slate-500">{Math.floor(seconds)} s</div>
    <button onClick={onToggleLog} className="flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-200">
      {showLog ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />} What the tool is saying
    </button>
    {showLog && (
      <pre className="max-h-72 overflow-y-auto p-3 rounded-lg bg-slate-950 border border-slate-800 text-[10px] leading-relaxed text-slate-400 whitespace-pre-wrap">
        {log.join('\n') || '…'}
      </pre>
    )}
  </div>
);

// ---- step 3: review ---------------------------------------------------------------------

interface RawPlan {
  rooms: {id: string; code: string; name: string; color?: string; polygon: {x: number; y: number}[]; statedArea?: number | null; calculatedArea?: number}[];
  walls?: {type?: string}[];
  openings?: {type?: string}[];
  appliances?: {x: number; y: number; width: number; height: number; rotation?: number}[];
  dimensions?: unknown[];
  boundingBox: {minX: number; minY: number; width: number; height: number};
  netLivingArea?: number;
  balconyArea?: number;
  services?: Record<string, unknown>;
  source?: {sheet?: string; scale?: string; stages?: {id: string; order: number; title: string; imageFile?: string}[]};
}

const ReviewStep: React.FC<{
  result: DeriveResult;
  taken: Record<string, boolean>;
  onTake: (key: string, value: boolean) => void;
  onEnlarge: (picture: {url: string; title: string}) => void;
}> = ({result, taken, onTake, onEnlarge}) => {
  // The plan as it will be, with what is taken so far.
  const plan = useMemo(() => applyRevisions(result.plan, result.revisions, taken) as RawPlan, [result, taken]);
  const walls = (plan.walls ?? []).filter((w) => w.type !== 'balcony_parapet').length;
  const windows = (plan.openings ?? []).filter((o) => o.type === 'window').length;
  const doors = (plan.openings ?? []).length - windows;
  const layers = Object.keys(plan.services ?? {});
  const stages = plan.source?.stages ?? [];
  const outline = {
    boundingBox: plan.boundingBox,
    rooms: plan.rooms.map((r) => ({id: r.id, color: r.color ?? '#64748b', polygon: r.polygon})),
  };
  const footprints = (plan.appliances ?? []).map((a) => ({
    x: a.x + a.width / 2,
    y: a.y + a.height / 2,
    width: a.width,
    depth: a.height,
    rotation: a.rotation ?? 0,
  }));
  const tiles: [string, string][] = [
    ['Rooms', String(plan.rooms.length)],
    ['Net living area', m2(plan.netLivingArea)],
    ['Terrace', m2(plan.balconyArea)],
    ['Walls', String(walls)],
    ['Doors · windows', `${doors} · ${windows}`],
    ['Fittings', String((plan.appliances ?? []).length)],
    ['Dimensions read', String((plan.dimensions ?? []).length)],
    ['Layers', layers.length ? layers.join(', ') : 'none'],
  ];

  return (
    <div className="space-y-5" data-testid="plan-documents-review">
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_20rem] gap-4">
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {tiles.map(([label, value]) => (
              <div key={label} className="p-2.5 rounded-lg bg-slate-950/60 border border-slate-800">
                <div className="text-[9px] font-mono uppercase tracking-wider text-slate-500">{label}</div>
                <div className="text-sm font-semibold text-slate-100 mt-0.5" data-tile={label}>
                  {value}
                </div>
              </div>
            ))}
          </div>
          <table className="w-full text-[11px]">
            <thead>
              <tr className="text-left text-slate-500 border-b border-slate-800">
                <th className="py-1.5 font-medium">Room</th>
                <th className="py-1.5 font-medium text-right">As the label states</th>
                <th className="py-1.5 font-medium text-right">As traced</th>
                <th className="py-1.5 font-medium text-right" />
              </tr>
            </thead>
            <tbody>
              {result.rooms.map((r) => {
                const diff = r.stated ? ((r.derived - r.stated) / r.stated) * 100 : null;
                return (
                  <tr key={r.code} className="border-b border-slate-800/60">
                    <td className="py-1.5 text-slate-200">
                      {r.code.slice(result.flat.length)} {r.name}
                    </td>
                    <td className="py-1.5 text-right font-mono text-slate-300">{m2(r.stated)}</td>
                    <td className="py-1.5 text-right font-mono text-slate-300">{m2(r.derived)}</td>
                    <td className={`py-1.5 text-right font-mono ${r.leaked || (diff !== null && Math.abs(diff) > 5) ? 'text-amber-300' : 'text-slate-500'}`}>
                      {r.leaked ? 'not traced' : diff !== null ? `${diff >= 0 ? '+' : ''}${diff.toFixed(1)}%` : ''}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="space-y-2">
          <div className="aspect-square rounded-lg bg-slate-950 border border-slate-800 p-2">
            <PlanThumbnail outline={outline} footprints={footprints} />
          </div>
          <p className="text-[10px] text-slate-500">
            {plan.source?.sheet}
            {plan.source?.scale ? `, ${plan.source.scale}` : ''}. Read in {Math.round(result.seconds)} s.
          </p>
        </div>
      </div>

      {result.warnings.length > 0 && (
        <ul className="space-y-1" data-testid="plan-documents-warnings">
          {result.warnings.map((w) => (
            <li key={w} className="flex items-start gap-2 text-[11px] text-amber-200">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-400 mt-0.5" /> {w}
            </li>
          ))}
        </ul>
      )}

      {result.revisions.map((revision, i) => {
        const stage = stages.find((s) => s.id === revision.stage.id);
        const picture = stage?.imageFile ? result.pictures[stage.imageFile] : undefined;
        return (
          <section key={i} className="rounded-xl border border-slate-800 bg-slate-950/40 p-4 space-y-3" data-revision={i}>
            <div>
              <div className="text-xs font-semibold text-slate-100">{describeSheet(revision).replace(/^the/, 'The')}</div>
              <p className="text-[11px] text-slate-400">
                Placed on the floor plan sheet by {revision.placement.agreeing} shared lines. Its walls, doors and windows are not
                taken: the plan keeps those of the floor plan sheet.
              </p>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-[1fr_22rem] gap-4">
              <div className="space-y-2">
                {revision.changes.length === 0 && revision.ceilings.length === 0 && (
                  <p className="text-[11px] text-slate-400">It changes no fitting and no stated area.</p>
                )}
                {revision.changes.map((change) => {
                  const key = changeKey(i, change);
                  return (
                    <label key={key} className="flex items-start gap-2 p-2 rounded-lg bg-slate-900 border border-slate-800 cursor-pointer" data-change={key}>
                      <input type="checkbox" checked={Boolean(taken[key])} onChange={(event) => onTake(key, event.target.checked)} className="mt-0.5 accent-rose-500" />
                      <span className="text-[11px] text-slate-200 space-y-0.5">
                        <span className="block font-semibold">
                          {change.kind === 'fittings' ? `The fittings of ${change.room}` : `The area of ${change.room}: ${m2(change.before)} → ${m2(change.after)}`}
                        </span>
                        {change.kind === 'fittings' && change.moves.map((move) => <span key={move} className="block text-slate-400">{move}</span>)}
                        {change.kind === 'fittings' && change.note && <span className="block text-amber-300">{change.note}</span>}
                      </span>
                    </label>
                  );
                })}
                {revision.ceilings.map((note) => {
                  const key = ceilingKey(i, note.roomId);
                  return (
                    <label key={key} className="flex items-start gap-2 p-2 rounded-lg bg-slate-900 border border-slate-800 cursor-pointer" data-change={key}>
                      <input type="checkbox" checked={Boolean(taken[key])} onChange={(event) => onTake(key, event.target.checked)} className="mt-0.5 accent-rose-500" />
                      <span className="text-[11px] text-slate-200">
                        <span className="block font-semibold">
                          The ceiling of {note.room}: {note.height.toFixed(2).replace('.', ',')} m{note.suspended ? ', suspended' : ''}
                        </span>
                        <span className="block text-slate-400">As noted on the sheet: &quot;{note.text}&quot;</span>
                      </span>
                    </label>
                  );
                })}
                <p className={`text-[11px] ${revision.walls.same ? 'text-slate-400' : 'text-amber-200'}`}>
                  {revision.walls.same
                    ? 'Its walls are where the plan has them, to 3 cm.'
                    : `Its walls differ by ${revision.walls.differences.map((d) => d.room).join(', ')}. The plan keeps its own; the picture shows where.`}
                </p>
              </div>
              {picture && (
                <button onClick={() => onEnlarge({url: picture, title: stage!.title})} title="See it larger" className="rounded-lg overflow-hidden bg-white border border-slate-800">
                  <img src={picture} alt={stage!.title} crossOrigin={crossOriginFor(picture)} className="w-full object-contain" data-testid="revision-picture" />
                </button>
              )}
            </div>
          </section>
        );
      })}

      {stages.some((s) => s.imageFile) && (
        <section className="space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
            <Layers className="w-3.5 h-3.5 text-slate-400" /> How it was read
          </div>
          <p className="text-[11px] text-slate-400">
            A picture of each stage, kept with the project: Blueprint Interpretation shows them with what each found.
          </p>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {stages
              .filter((s) => s.imageFile && result.pictures[s.imageFile])
              .map((s) => (
                <button
                  key={s.id}
                  onClick={() => onEnlarge({url: result.pictures[s.imageFile!], title: `${s.order}. ${s.title}`})}
                  className="shrink-0 w-36 rounded-lg overflow-hidden border border-slate-800 bg-white text-left"
                  title={s.title}
                >
                  <img src={result.pictures[s.imageFile!]} alt={s.title} crossOrigin={crossOriginFor(result.pictures[s.imageFile!])} className="w-36 h-24 object-cover" />
                  <span className="block px-1.5 py-1 text-[9px] text-slate-700 truncate bg-slate-100">
                    {s.order}. {s.title}
                  </span>
                </button>
              ))}
          </div>
        </section>
      )}
    </div>
  );
};
