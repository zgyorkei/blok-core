/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The top bar's word on whether the project is saved. It subscribes to the
 * saver itself, so that its changes (pending, saving, saved) re-render this
 * chip and not the whole workspace around it.
 */

import {useSyncExternalStore} from 'react';
import {AlertTriangle, Check, Clock, Loader2} from 'lucide-react';
import {CALM_MS} from '../projects/autosaver';
import {Autosave, SaveStatus} from '../projects/useAutosave';

const SAVE_LABEL: Record<SaveStatus, string> = {
  saved: 'Saved',
  pending: 'Unsaved',
  saving: 'Saving',
  error: 'Not saved',
};

interface SaveStatusChipProps {
  autosave: Autosave;
  /** Where the project is kept, for the words of the tooltip. */
  storeKind: 'desktop' | 'browser';
}

export function SaveStatusChip({autosave, storeKind}: SaveStatusChipProps) {
  const {saver} = autosave;
  const {status, error} = useSyncExternalStore(saver.subscribe, saver.getState, saver.getState);
  const where = storeKind === 'desktop' ? 'the project file' : 'this browser';

  const title =
    status === 'error'
      ? (error ?? 'The project could not be saved.')
      : status === 'pending'
        ? `Saved to ${where} after ${CALM_MS / 1000} s without changes or input, or when you close the plan.`
        : status === 'saving'
          ? `Saving to ${where}`
          : `Saved to ${where}`;

  return (
    <span
      data-save-status={status}
      title={title}
      className={`flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.5 rounded border ${
        status === 'error' ? 'text-rose-300 bg-rose-950/60 border-rose-800/70' : 'text-slate-400 bg-slate-900 border-slate-800'
      }`}
    >
      {status === 'error' ? (
        <AlertTriangle className="w-3 h-3" />
      ) : status === 'saved' ? (
        <Check className="w-3 h-3 text-emerald-400" />
      ) : status === 'pending' ? (
        <Clock className="w-3 h-3" />
      ) : (
        <Loader2 className="w-3 h-3 animate-spin" />
      )}
      {SAVE_LABEL[status]}
    </span>
  );
}
