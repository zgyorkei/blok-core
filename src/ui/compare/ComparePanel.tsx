/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Switch & check's side panel (blok-core/src/data/compare.ts): the pieces of the two
 * projects paired, each shown from one or the other; those of only one, shown
 * or not; what would not fit together, and what would have to move; the cost
 * of what is shown against each project's own; and a piece of the other
 * project taken into this one.
 */

import React, {useMemo, useState} from 'react';
import {AlertTriangle, ArrowLeftRight, ChevronDown, ChevronRight, Eye, EyeOff, Import, X} from 'lucide-react';
import {Item} from '../../types/items';
import {clashes, Comparison, CompareChoice, describePush, ShownPiece, Side} from '../../data/compare';
import {formatTotals, sumPrices} from '../../data/itemGrouping';
import {getCategory} from '../../data/itemCategories';

interface ComparePanelProps {
  nameA: string;
  nameB: string;
  comparison: Comparison;
  choice: CompareChoice;
  shown: ShownPiece[];
  bItems: Item[];
  highlight: string | null;
  onHighlight: (id: string | null) => void;
  onAll: (side: Side) => void;
  onSwitch: (key: string, side: Side) => void;
  onToggleA: (id: string) => void;
  onToggleB: (id: string) => void;
  /** Takes these of the other project's pieces into this one, in place of what they are paired with. */
  onTake: (items: Item[]) => void;
  onExit: () => void;
}

const price = (item: Item) => (item.price ? formatTotals([{amount: item.price.amount, currency: item.price.currency}]) : 'no price');

export const ComparePanel: React.FC<ComparePanelProps> = ({nameA, nameB, comparison, choice, shown, highlight, onHighlight, onAll, onSwitch, onToggleA, onToggleB, onTake, onExit}) => {
  const [showSame, setShowSame] = useState(false);
  const found = useMemo(() => clashes(shown), [shown]);
  const switchable = comparison.pairs.filter((pair) => !pair.same);
  const same = comparison.pairs.filter((pair) => pair.same);
  const total = (items: Item[]) => formatTotals(sumPrices(items).totals) ?? 'nothing priced';
  const shownIds = new Set(shown.map((piece) => piece.item.id));
  const allA = shown.every((piece) => piece.from === 'a') && comparison.onlyA.every((item) => shownIds.has(item.id));
  const allB = switchable.every((pair) => choice.sides[pair.key] === 'b') && comparison.onlyB.every((item) => shownIds.has(item.id)) && comparison.onlyA.every((item) => !shownIds.has(item.id));
  const fromB = switchable.filter((pair) => choice.sides[pair.key] === 'b').map((pair) => pair.b);

  const row = (item: Item, active: boolean, children: React.ReactNode, testId: string) => (
    <div
      key={item.id}
      onMouseEnter={() => onHighlight(item.id)}
      onMouseLeave={() => onHighlight(null)}
      className={`rounded-lg border px-2.5 py-2 text-[11px] ${highlight === item.id ? 'border-sky-600 bg-sky-950/30' : 'border-slate-800 bg-slate-950/50'} ${active ? '' : 'opacity-60'}`}
      data-testid={testId}
    >
      {children}
    </div>
  );

  return (
    <div className="flex flex-col h-full overflow-hidden" data-testid="compare-panel">
      <div className="px-4 py-3 border-b border-slate-800 shrink-0 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-white flex items-center gap-1.5">
            <ArrowLeftRight className="w-4 h-4 text-sky-300" /> Switch &amp; check
          </h2>
          <button onClick={onExit} className="flex items-center gap-1 text-[11px] text-slate-400 hover:text-white" data-testid="compare-exit">
            <X className="w-3.5 h-3.5" /> Done
          </button>
        </div>
        <div className="grid grid-cols-2 gap-1.5 text-[11px]">
          {(['a', 'b'] as const).map((side) => (
            <button
              key={side}
              onClick={() => onAll(side)}
              className={`rounded-lg border px-2 py-1.5 text-left ${(side === 'a' ? allA : allB) ? 'border-sky-600 bg-sky-950/50 text-white' : 'border-slate-700 text-slate-300 hover:text-white'}`}
              data-testid={`compare-all-${side}`}
            >
              <span className="block text-[10px] uppercase tracking-wide text-slate-500">All from {side === 'a' ? 'this one' : 'the other'}</span>
              <span className="block truncate font-semibold">{side === 'a' ? nameA : nameB}</span>
            </button>
          ))}
        </div>
        <div className="text-[11px] text-slate-400" data-testid="compare-totals">
          Shown: <span className="text-slate-200">{total(shown.map((piece) => piece.item))}</span>
          <span className="text-slate-500">
            {' '}
            · {nameA}: {total([...comparison.pairs.map((pair) => pair.a), ...comparison.onlyA])} · {nameB}: {total([...comparison.pairs.map((pair) => pair.b), ...comparison.onlyB])}
          </span>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {found.length > 0 && (
          <div className="rounded-lg border border-amber-800/80 bg-amber-950/30 p-2.5 space-y-1.5" data-testid="compare-clashes">
            <div className="text-[11px] font-semibold text-amber-200 flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5" /> {found.length} would not fit as shown
            </div>
            {found.map(({shown: piece, other, push}) => (
              <p key={`${piece.item.id}|${other.item.id}`} className="text-[11px] text-amber-100/90 leading-snug" onMouseEnter={() => onHighlight(other.item.id)} onMouseLeave={() => onHighlight(null)}>
                <span className="text-amber-50">{piece.item.name}</span> ({piece.from === 'a' ? nameA : nameB}) overlaps{' '}
                <span className="text-amber-50">{other.item.name}</span> ({other.from === 'a' ? nameA : nameB}). To have both, move the {other.item.name.toLowerCase()}{' '}
                {describePush(push)}, or the {piece.item.name.toLowerCase()} as far the other way.
              </p>
            ))}
            <p className="text-[10px] text-amber-200/70">They are drawn through each other here.</p>
          </div>
        )}

        <section className="space-y-1.5">
          <div className="text-[11px] font-mono uppercase tracking-wide text-slate-400">To switch · {switchable.length}</div>
          {switchable.length === 0 && <p className="text-[11px] text-slate-500">No piece stands in the other&apos;s place.</p>}
          {switchable.map((pair) => {
            const side = choice.sides[pair.key] ?? 'a';
            const item = side === 'a' ? pair.a : pair.b;
            return row(
              item,
              true,
              <>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-slate-400 text-[10px] uppercase tracking-wide">{getCategory(pair.a.category).label}</div>
                    {(['a', 'b'] as const).map((s) => {
                      const piece = s === 'a' ? pair.a : pair.b;
                      return (
                        <div key={s} className={`truncate ${side === s ? 'text-white font-semibold' : 'text-slate-500'}`} title={piece.name}>
                          {s === 'a' ? 'A' : 'B'} · {piece.name} <span className="font-normal text-slate-500">· {price(piece)}</span>
                        </div>
                      );
                    })}
                  </div>
                  <div className="flex shrink-0 rounded-md border border-slate-700 overflow-hidden" role="group">
                    {(['a', 'b'] as const).map((s) => (
                      <button
                        key={s}
                        onClick={() => onSwitch(pair.key, s)}
                        className={`px-2 py-0.5 text-[11px] font-bold ${side === s ? 'bg-sky-700 text-white' : 'text-slate-400 hover:text-white'}`}
                        data-testid={`compare-side-${s}`}
                        title={s === 'a' ? `${nameA}'s` : `${nameB}'s`}
                      >
                        {s.toUpperCase()}
                      </button>
                    ))}
                  </div>
                </div>
                {side === 'b' && (
                  <button onClick={() => onTake([pair.b])} className="mt-1 flex items-center gap-1 text-[11px] text-sky-300 hover:text-sky-200" data-testid="compare-take">
                    <Import className="w-3 h-3" /> Use it in {nameA}, in place of its own
                  </button>
                )}
              </>,
              'compare-pair',
            );
          })}
          {fromB.length > 1 && (
            <button onClick={() => onTake(fromB)} className="w-full rounded-lg border border-sky-800 bg-sky-950/40 px-2 py-1.5 text-[11px] text-sky-200 hover:bg-sky-900/40" data-testid="compare-take-all">
              Use all {fromB.length} switched to B in {nameA}
            </button>
          )}
        </section>

        {([
          ['a', comparison.onlyA, nameA],
          ['b', comparison.onlyB, nameB],
        ] as const).map(([side, items, name]) =>
          items.length ? (
            <section key={side} className="space-y-1.5">
              <div className="text-[11px] font-mono uppercase tracking-wide text-slate-400">
                Only in {name} · {items.length}
              </div>
              {items.map((item) => {
                const on = shownIds.has(item.id);
                return row(
                  item,
                  on,
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 truncate" title={item.name}>
                      <span className="text-slate-200">{item.name}</span> <span className="text-slate-500">· {price(item)}</span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {side === 'b' && on && (
                        <button onClick={() => onTake([item])} className="p-1 rounded text-sky-300 hover:text-sky-200" title={`Add it to ${nameA}`} data-testid="compare-take">
                          <Import className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        onClick={() => (side === 'a' ? onToggleA(item.id) : onToggleB(item.id))}
                        className="p-1 rounded text-slate-400 hover:text-white"
                        title={on ? 'Hide it' : 'Show it'}
                        data-testid={`compare-only-${side}`}
                      >
                        {on ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>,
                  `compare-only-${side}-row`,
                );
              })}
            </section>
          ) : null,
        )}

        {same.length > 0 && (
          <section>
            <button onClick={() => setShowSame((open) => !open)} className="flex items-center gap-1 text-[11px] font-mono uppercase tracking-wide text-slate-500 hover:text-slate-300">
              {showSame ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />} The same in both · {same.length}
            </button>
            {showSame && (
              <ul className="mt-1 space-y-0.5 text-[11px] text-slate-500">
                {same.map((pair) => (
                  <li key={pair.key} className="truncate">
                    {pair.a.name}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
        <p className="text-[10px] text-slate-500 leading-snug">
          Pieces are paired where they are the same kind of thing in much the same place. The rooms, floors and walls are {nameA}&apos;s. Nothing changes in
          either project until a piece is used here.
        </p>
      </div>
    </div>
  );
};
