/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * A ceiling height in metres, typed in and committed when the field is left.
 * Shared by the flat-wide height and a single room's.
 */

import React, {useState} from 'react';
import {MAX_CEILING_HEIGHT, MIN_CEILING_HEIGHT} from '../data/ceilings';

export const CeilingHeightField: React.FC<{
  label: string;
  value: number;
  onCommit: (metres: number) => void;
}> = ({label, value, onCommit}) => {
  const [draft, setDraft] = useState<string | null>(null);

  const commit = () => {
    if (draft === null) return;
    const metres = Number.parseFloat(draft.replace(',', '.'));
    setDraft(null);
    if (!Number.isFinite(metres)) return;
    const clamped = Number(Math.min(MAX_CEILING_HEIGHT, Math.max(MIN_CEILING_HEIGHT, metres)).toFixed(2));
    if (clamped !== value) onCommit(clamped);
  };

  return (
    <span className="inline-flex items-baseline gap-1">
      <input
        aria-label={label}
        title={`${MIN_CEILING_HEIGHT.toFixed(2)}–${MAX_CEILING_HEIGHT.toFixed(2)} m`}
        value={draft ?? value.toFixed(2)}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
          if (event.key === 'Escape') {
            setDraft(null);
            event.currentTarget.blur();
          }
        }}
        onBlur={commit}
        inputMode="decimal"
        className="w-16 px-1.5 py-0.5 rounded-md bg-slate-900 border border-slate-700 text-xl font-bold text-slate-100 focus:outline-none focus:border-rose-600"
      />
      <span className="text-xs font-normal text-slate-400">m</span>
    </span>
  );
};
