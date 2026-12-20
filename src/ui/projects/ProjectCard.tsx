/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, {useState} from 'react';
import {AlertTriangle, ClipboardList, Copy, Download, FolderOpen, Globe, Loader2, Pencil, Trash2} from 'lucide-react';
import {choosesItemMode} from '../../app/itemModes';
import {formatTotals} from '../../data/itemGrouping';
import {MAX_PROJECT_NAME} from '../../projects/format';
import {ItemMode} from '../../types/items';
import {ProjectSummary} from '../../types/project';
import {ItemModeSwitch} from './ItemModeSwitch';
import {PlanThumbnail} from './PlanThumbnail';

function edited(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? 'unknown'
    : date.toLocaleString('hu-HU', {dateStyle: 'medium', timeStyle: 'short'});
}

const iconButton =
  'p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 disabled:opacity-40 disabled:hover:bg-transparent transition-colors';

/**
 * Asks on the card itself rather than with window.confirm: in Electron on
 * Windows a native dialog can leave text fields unable to take focus
 * afterwards, and the cards are full of them.
 */
export const ConfirmDelete: React.FC<{
  name: string;
  toTrash: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}> = ({name, toTrash, onCancel, onConfirm}) => (
  <div className="mt-3 p-2.5 rounded-lg bg-rose-950/50 border border-rose-900/70 space-y-2">
    <p className="text-[11px] text-rose-100 leading-snug">
      {toTrash ? `Move "${name}" to the Recycle Bin?` : `Delete "${name}" permanently? This cannot be undone.`}
    </p>
    <div className="flex justify-end gap-2">
      <button
        onClick={onCancel}
        className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-semibold transition-colors"
      >
        Cancel
      </button>
      <button
        onClick={onConfirm}
        className="px-2.5 py-1 rounded-lg bg-rose-700 hover:bg-rose-600 text-white text-[11px] font-semibold transition-colors"
      >
        {toTrash ? 'Move to Recycle Bin' : 'Delete'}
      </button>
    </div>
  </div>
);

interface ProjectCardProps {
  summary: ProjectSummary;
  /** An action on this card is under way. */
  busy: boolean;
  /** Whether deleting moves the project to the Recycle Bin rather than erasing it. */
  deleteGoesToTrash: boolean;
  onOpen: () => void;
  onRename: (name: string) => void;
  /** Makes it domestic or industrial. */
  onItemMode: (mode: ItemMode) => void;
  onDuplicate: () => void;
  onExport: () => void;
  onDelete: () => void;
  /** A report on how its plan was derived and what was changed of it since, for the developers. */
  onReport?: () => void;
  /** Publishing it for viewing, through Google Drive; the desktop app's only. */
  onPublish?: () => void;
  /** It is published for viewing. */
  published?: boolean;
}

export const ProjectCard: React.FC<ProjectCardProps> = ({
  summary,
  busy,
  deleteGoesToTrash,
  onOpen,
  onRename,
  onItemMode,
  onDuplicate,
  onExport,
  onDelete,
  onReport,
  onPublish,
  published = false,
}) => {
  const [draft, setDraft] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const commitName = () => {
    if (draft === null) return;
    const name = draft.trim();
    setDraft(null);
    // An empty name is a slip, not a request; keep the old one.
    if (name && name !== summary.name) onRename(name);
  };

  const total = formatTotals(summary.totals);

  return (
    <article
      data-project-id={summary.id}
      className="rounded-xl bg-slate-900 border border-slate-800 hover:border-slate-700 transition-colors overflow-hidden flex flex-col"
    >
      <button
        onClick={onOpen}
        disabled={busy}
        title={`Open ${summary.name}`}
        className="h-40 bg-slate-950 border-b border-slate-800 p-3 hover:bg-slate-950/60 disabled:cursor-wait"
      >
        <PlanThumbnail outline={summary.outline} footprints={summary.footprints} />
      </button>

      <div className="p-3.5 flex-1 flex flex-col">
        {draft === null ? (
          <div className="flex items-start gap-1.5">
            <h2
              className="flex-1 min-w-0 text-sm font-bold text-white leading-snug truncate"
              title={summary.name}
              onDoubleClick={() => setDraft(summary.name)}
            >
              {summary.name}
            </h2>
            <button onClick={() => setDraft(summary.name)} title="Rename" className={`${iconButton} -mt-1`}>
              <Pencil className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <input
            autoFocus
            aria-label="Project name"
            value={draft}
            maxLength={MAX_PROJECT_NAME}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') commitName();
              if (event.key === 'Escape') setDraft(null);
            }}
            onBlur={commitName}
            className="w-full px-2 py-1 rounded-lg bg-slate-950 border border-rose-700 text-sm font-bold text-white focus:outline-none"
          />
        )}

        {/* Which item lists and functions it has: chosen here, fixed while it is open. An app of one kind has no choice to show. */}
        {choosesItemMode() && (
          <div className="mt-1.5" data-testid="project-item-mode">
            <ItemModeSwitch value={summary.itemMode} onChange={onItemMode} disabled={busy} label={`Type of `} />
          </div>
        )}

        <div className="mt-1.5 text-[11px] text-slate-400 space-y-0.5">
          <div>
            <span className="font-mono text-slate-300">{summary.planLabel}</span> ·{' '}
            {summary.netArea.toFixed(1).replace('.', ',')} m²
          </div>
          <div>
            {summary.pieceCount} {summary.pieceCount === 1 ? 'item' : 'items'} · {summary.flooredRooms}{' '}
            {summary.flooredRooms === 1 ? 'floor chosen' : 'floors chosen'}
          </div>
          <div>
            {total ? <span className="font-semibold text-emerald-300">{total}</span> : 'No prices yet'}
            {summary.unpricedCount > 0 && total && (
              <span className="text-slate-500"> · {summary.unpricedCount} unpriced</span>
            )}
          </div>
          <div className="text-slate-500">Edited {edited(summary.updatedAt)}</div>
        </div>

        {confirming ? (
          <ConfirmDelete
            name={summary.name}
            toTrash={deleteGoesToTrash}
            onCancel={() => setConfirming(false)}
            onConfirm={() => {
              setConfirming(false);
              onDelete();
            }}
          />
        ) : (
          <div className="mt-3 pt-2.5 border-t border-slate-800 flex items-center gap-1">
            <button
              onClick={onOpen}
              disabled={busy}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-semibold transition-colors"
            >
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FolderOpen className="w-3.5 h-3.5" />}
              Open
            </button>
            <div className="flex-1" />
            <button onClick={onDuplicate} disabled={busy} title="Duplicate" className={iconButton}>
              <Copy className="w-3.5 h-3.5" />
            </button>
            {onReport && (
              <button onClick={onReport} disabled={busy} title="A report for the developers: how its plan was derived" className={iconButton} data-testid="project-report">
                <ClipboardList className="w-3.5 h-3.5" />
              </button>
            )}
            {onPublish && (
              <button
                onClick={onPublish}
                disabled={busy}
                title={published ? 'Published for viewing: manage it' : 'Publish for viewing: its plan, 3D view and renders, to look at'}
                className={`${iconButton}${published ? ' text-sky-300' : ''}`}
                data-testid="project-publish"
                data-published={published ? 'yes' : 'no'}
              >
                <Globe className="w-3.5 h-3.5" />
              </button>
            )}
            <button onClick={onExport} disabled={busy} title="Export to a file" className={iconButton}>
              <Download className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => setConfirming(true)}
              disabled={busy}
              title="Delete"
              className={`${iconButton} hover:text-rose-300`}
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </article>
  );
};

/** A project that could not be read, shown rather than silently left out. */
export const BrokenProjectCard: React.FC<{
  id: string;
  name: string | null;
  message: string;
  busy: boolean;
  deleteGoesToTrash: boolean;
  onDelete: () => void;
}> = ({id, name, message, busy, deleteGoesToTrash, onDelete}) => {
  const [confirming, setConfirming] = useState(false);
  const label = name ?? `Project ${id.slice(0, 8)}`;

  return (
    <article
      data-project-id={id}
      className="rounded-xl bg-slate-900/60 border border-amber-900/60 p-3.5 flex flex-col"
    >
      <div className="flex items-center gap-1.5 text-amber-300 text-[11px] font-semibold">
        <AlertTriangle className="w-3.5 h-3.5" />
        Cannot be opened
      </div>
      <h2 className="mt-1 text-sm font-bold text-slate-200 truncate" title={label}>
        {label}
      </h2>
      <p className="mt-1 text-[11px] text-slate-400 leading-relaxed flex-1">{message}</p>
      {confirming ? (
        <ConfirmDelete
          name={label}
          toTrash={deleteGoesToTrash}
          onCancel={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            onDelete();
          }}
        />
      ) : (
        <div className="mt-3 flex justify-end">
          <button
            onClick={() => setConfirming(true)}
            disabled={busy}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-rose-900/60 text-slate-300 hover:text-rose-200 text-[11px] font-semibold transition-colors disabled:opacity-40"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Delete
          </button>
        </div>
      )}
    </article>
  );
};
