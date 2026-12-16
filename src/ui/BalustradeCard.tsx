/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Sets what the terrace's outer edge is made of and how tall it is. Shown in
 * the Room Inspector for the terrace.
 */

import React, {useState} from 'react';
import {Fence} from 'lucide-react';
import {
  BALUSTRADE_KINDS,
  balustradeTop,
  hasHandrail,
  MAX_PART_HEIGHT,
  MIN_PART_HEIGHT,
  withKind,
} from '../data/terrace';
import {Balustrade} from '../types/terrace';

type HeightField = 'height' | 'railingHeight';

const centimetres = (metres: number) => String(Math.round(metres * 100));

export const BalustradeCard: React.FC<{
  balustrade: Balustrade;
  onChange: (next: Balustrade) => void;
}> = ({balustrade, onChange}) => {
  /** In-progress text for a height field; committed when the field is left. */
  const [draft, setDraft] = useState<{field: HeightField; text: string} | null>(null);

  const commit = (field: HeightField, text: string) => {
    const cm = Number.parseFloat(text.replace(',', '.'));
    // Anything unreadable just puts the old figure back.
    if (!Number.isFinite(cm)) return;
    const metres = Number(Math.min(MAX_PART_HEIGHT, Math.max(MIN_PART_HEIGHT, cm / 100)).toFixed(2));
    if (metres !== balustrade[field]) onChange({...balustrade, [field]: metres});
  };

  const heightInput = (field: HeightField, label: string) => (
    <label className="flex-1 min-w-0">
      <span className="text-[9px] font-mono uppercase text-slate-500">{label}</span>
      <div className="mt-0.5 flex items-center gap-1">
        <input
          aria-label={`${label} (cm)`}
          value={draft?.field === field ? draft.text : centimetres(balustrade[field])}
          onChange={(event) => setDraft({field, text: event.target.value})}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
          }}
          onBlur={() => {
            if (draft?.field === field) commit(field, draft.text);
            setDraft(null);
          }}
          inputMode="decimal"
          className="w-full min-w-0 px-2 py-1 rounded-md bg-slate-900 border border-slate-800 text-xs font-mono text-slate-100 focus:outline-none focus:border-cyan-700"
        />
        <span className="text-[10px] font-mono text-slate-500">cm</span>
      </div>
    </label>
  );

  return (
    <div className="mt-3 p-3 rounded-lg bg-cyan-950/20 border border-cyan-900/50">
      <div className="flex items-center justify-between">
        <div className="text-[11px] text-cyan-300/90 uppercase tracking-wider font-mono flex items-center gap-1.5">
          <Fence className="w-3.5 h-3.5" /> Terrace edge
        </div>
        <span className="font-mono text-[10px] text-slate-400">{centimetres(balustradeTop(balustrade))} cm tall</span>
      </div>

      <div className="mt-2 grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="What the terrace edge is made of">
        {BALUSTRADE_KINDS.map((entry) => {
          const active = entry.kind === balustrade.kind;
          return (
            <button
              key={entry.kind}
              role="radio"
              aria-checked={active}
              title={entry.hint}
              onClick={() => onChange(withKind(balustrade, entry.kind))}
              className={`px-2 py-1.5 rounded-lg border text-[11px] font-semibold text-left transition-colors ${
                active
                  ? 'bg-cyan-900/60 border-cyan-600/80 text-cyan-50'
                  : 'bg-slate-900/60 border-slate-800 text-slate-300 hover:border-slate-700'
              }`}
            >
              {entry.label}
            </button>
          );
        })}
      </div>

      <div className="mt-2 flex gap-2">
        {balustrade.kind === 'solidRailing' ? (
          <>
            {heightInput('height', 'Wall')}
            {heightInput('railingHeight', 'Railing on top')}
          </>
        ) : (
          heightInput('height', 'Height')
        )}
      </div>

      <p className="mt-2 text-[10px] text-slate-500 leading-relaxed">
        Planters can go on top of it or at its foot: set that in the planter&apos;s editor under Items.
        {hasHandrail(balustrade)
          ? ' On top, a planter straddles the handrail like a two-way rail planter.'
          : ' On top, a planter stands on the flat top of the wall.'}
      </p>
    </div>
  );
};
