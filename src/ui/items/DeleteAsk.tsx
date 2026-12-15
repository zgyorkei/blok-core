/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * BLOK.ITEM-DESIGNER.TRY.FIX1: the one question before a designed item, or one
 * of its versions, is deleted, asked in place: what is to go, that the pieces
 * already placed in plans stay, and two buttons. Controlled and without state,
 * so the row or the dialog that shows it decides when.
 *
 * Its buttons carry data-testid `<testId>-sure` and `<testId>-keep`, the whole
 * question `<testId>-ask`.
 */

import {Trash2} from 'lucide-react';

interface AskProps {
  /** The question, as the person reads it. */
  question: string;
  /** The start of the two buttons' data-testid. */
  testId: string;
  /** Nothing can be deleted just now. */
  busy?: boolean;
  onSure: () => void;
  onKeep: () => void;
}

export function DeleteAsk({question, testId, busy = false, onSure, onKeep}: AskProps) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-2" role="alertdialog" aria-label={question} data-testid={`${testId}-ask`}>
      <span className="text-[11px] text-slate-300 flex-1 min-w-[10rem]">{question}</span>
      <button onClick={onSure} disabled={busy} className="px-2 py-1 rounded bg-rose-700 hover:bg-rose-600 text-white text-[11px] font-semibold disabled:opacity-40" data-testid={`${testId}-sure`}>
        Delete
      </button>
      <button onClick={onKeep} className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px]" data-testid={`${testId}-keep`}>
        Keep it
      </button>
    </div>
  );
}

interface FootProps {
  /** The design's name and how many versions it has. */
  name: string;
  versions: number;
  /** The question is shown. */
  asking: boolean;
  busy: boolean;
  question: string;
  onAsk: () => void;
  onSure: () => void;
  onKeep: () => void;
}

/** The foot of an open design's dialog: a plainly labelled button that deletes the whole design, and its question once it is pressed. */
export function DeleteDesignFoot({name, versions, asking, busy, question, onAsk, onSure, onKeep}: FootProps) {
  return (
    <div className="pt-2 border-t border-slate-800 flex items-center justify-end gap-2">
      {asking ? (
        <DeleteAsk question={question} testId="designer-delete" busy={busy} onSure={onSure} onKeep={onKeep} />
      ) : (
        <button
          onClick={onAsk}
          disabled={busy}
          title={`Delete ${name}${versions > 1 ? ` with all its ${versions} versions` : ''}`}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-rose-900 text-[11px] font-semibold text-rose-200 hover:bg-rose-950 disabled:opacity-40"
          data-testid="designer-delete"
        >
          <Trash2 className="w-3.5 h-3.5" /> Delete design
        </button>
      )}
    </div>
  );
}
