/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Sets and shows the flooring product chosen for a room.
 *
 * Reuses the item collector: paste the product page and it reads the
 * name, price and tile image. The image link is shown in full rather than
 * hidden behind the thumbnail, because keeping it is the point — it is what a
 * later room render will draw the floor from.
 */

import React, {useState} from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  Image as ImageIcon,
  Layers,
  Loader2,
  Trash2,
} from 'lucide-react';
import {typedPrice} from '../data/itemGrouping';
import {RoomData} from '../types/floorplan';
import {UseFlooringResult} from './hooks/useFlooring';
import {useItemsBridge} from './hooks/useItemsBridge';
import {crossOriginFor} from './crossOriginFor';

interface RoomFlooringCardProps {
  room: RoomData;
  flooring: UseFlooringResult;
  /** Currency for a price typed where the floor had none. */
  fallbackCurrency: string | null;
}

export const RoomFlooringCard: React.FC<RoomFlooringCardProps> = ({room, flooring, fallbackCurrency}) => {
  // The desktop app's bridge, or in a browser the collector service an app set, with what keeps the page from it.
  const {bridge, web, missing, check} = useItemsBridge();
  const canCollect = Boolean(bridge);
  const current = flooring.get(room.id);

  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [showManual, setShowManual] = useState(false);
  const [manual, setManual] = useState({name: '', imageUrl: ''});
  const [copied, setCopied] = useState(false);
  /** In-progress text for the price field, for the room it was typed in. */
  const [priceDraft, setPriceDraft] = useState<{roomId: string; text: string} | null>(null);

  const collect = async () => {
    const target = url.trim();
    if (!target || !bridge) return;

    setBusy(true);
    setError(null);
    try {
      const collected = await bridge.collect(target, {showBotCheck: true});
      flooring.setFromCollected(room.id, collected);
      setUrl('');
      setEditing(false);
      setShowManual(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      // The collector service may have been started or stopped since the card asked.
      if (web) check();
    }
  };

  const saveManual = () => {
    if (!manual.name.trim() && !manual.imageUrl.trim()) {
      setError('Give the flooring a name or an image link.');
      return;
    }
    flooring.setManual(room.id, {name: manual.name, url: url.trim(), imageUrl: manual.imageUrl});
    setManual({name: '', imageUrl: ''});
    setUrl('');
    setError(null);
    setEditing(false);
    setShowManual(false);
  };

  const thumbnail = current?.imageFile && bridge ? bridge.mediaUrl(current.imageFile) : null;
  const showForm = !current || editing;

  return (
    <div className="mt-3 p-3 rounded-lg bg-sky-950/25 border border-sky-900/50">
      <div className="flex items-center justify-between">
        <div className="text-[11px] text-sky-300/90 uppercase tracking-wider font-mono flex items-center gap-1.5">
          <Layers className="w-3.5 h-3.5" /> Flooring
        </div>
        <span className="font-mono text-[10px] text-slate-400">{room.floorFinish}</span>
      </div>

      {current && !editing && (
        <>
          <div className="flex gap-2.5 mt-2">
            <div className="w-14 h-14 shrink-0 rounded-lg bg-slate-900 border border-slate-800 overflow-hidden flex items-center justify-center">
              {thumbnail ? (
                <img src={thumbnail} alt="" crossOrigin={crossOriginFor(thumbnail)} className="w-full h-full object-cover" />
              ) : (
                <ImageIcon className="w-4 h-4 text-slate-700" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-slate-100 leading-snug">{current.name}</div>
              {/* Committed on the way out, as in the item editor, so a
                  click in and out leaves a page price as it was. */}
              <div className="flex items-center gap-1.5 mt-1">
                <input
                  aria-label="Flooring price"
                  value={
                    priceDraft?.roomId === room.id
                      ? priceDraft.text
                      : current.price
                      ? String(current.price.amount)
                      : ''
                  }
                  onChange={(event) => setPriceDraft({roomId: room.id, text: event.target.value})}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') event.currentTarget.blur();
                  }}
                  onBlur={() => {
                    if (priceDraft?.roomId === room.id) {
                      const next = typedPrice(current.price, priceDraft.text, fallbackCurrency);
                      if (next !== undefined) flooring.setPrice(room.id, next);
                    }
                    setPriceDraft(null);
                  }}
                  inputMode="decimal"
                  placeholder="No price"
                  title="Type over it to set your own; 0 is a price too"
                  className="w-24 min-w-0 px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-[11px] font-mono font-semibold text-emerald-300 placeholder:text-slate-600 placeholder:font-normal focus:outline-none focus:border-sky-700"
                />
                <span className="font-mono text-[10px] text-slate-400">
                  {current.price?.currency ?? fallbackCurrency ?? ''}
                </span>
                {current.priceSource === 'page-layout' && (
                  <span className="text-[11px] font-semibold text-amber-300" title="Read off the page layout — worth checking">
                    ?
                  </span>
                )}
                {current.priceSource === 'manual' && (
                  <span
                    className="text-[9px] font-mono text-slate-500"
                    title={`Refreshing prices leaves it alone.${
                      current.url ? ' Clear it and refresh to take the page price again.' : ''
                    }`}
                  >
                    set by hand
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 mt-1">
                {current.url && (
                  <a
                    href={current.url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[10px] text-sky-300 hover:text-sky-200 flex items-center gap-1"
                  >
                    <ExternalLink className="w-3 h-3" /> product page
                  </a>
                )}
                <button
                  onClick={() => setEditing(true)}
                  className="text-[10px] text-slate-400 hover:text-slate-200 underline underline-offset-2"
                >
                  replace
                </button>
                <button
                  onClick={() => flooring.clear(room.id)}
                  title="Remove the flooring from this room"
                  className="text-[10px] text-slate-500 hover:text-rose-300 flex items-center gap-1"
                >
                  <Trash2 className="w-3 h-3" /> remove
                </button>
              </div>
            </div>
          </div>

          {/* The stored image link, in full. */}
          <div className="mt-2 pt-2 border-t border-sky-900/40">
            <div className="text-[9px] font-mono uppercase text-slate-500 mb-0.5">Tile image link</div>
            {current.imageUrl ? (
              <div className="flex items-center gap-1.5">
                <code
                  className="flex-1 min-w-0 truncate text-[10px] font-mono text-slate-300 bg-slate-900/80 rounded px-1.5 py-1"
                  title={current.imageUrl}
                >
                  {current.imageUrl}
                </code>
                <button
                  onClick={() => {
                    void navigator.clipboard.writeText(current.imageUrl!);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  }}
                  title="Copy the image link"
                  className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800 transition-colors shrink-0"
                >
                  {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                </button>
              </div>
            ) : (
              <div className="text-[10px] text-amber-300/90">
                No image link was found on the page — add one via replace.
              </div>
            )}
            {current.imageFile && (
              <div className="text-[9px] font-mono text-slate-600 mt-1">cached locally as {current.imageFile}</div>
            )}
          </div>
        </>
      )}

      {showForm && (
        <div className="mt-2 space-y-2">
          <div className="flex gap-2">
            <input
              type="url"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void collect();
              }}
              placeholder={canCollect ? 'Link to the floor tile product page' : 'Desktop app required'}
              disabled={!canCollect || busy}
              className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-sky-700 disabled:opacity-50"
            />
            <button
              onClick={() => { void collect(); }}
              disabled={!canCollect || busy || !url.trim()}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-600 disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-semibold transition-colors shrink-0"
            >
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Layers className="w-3.5 h-3.5" />}
              {busy ? 'Reading' : 'Set'}
            </button>
          </div>

          {!canCollect && (
            <p className="text-[10px] text-amber-300/90">
              Reading a product page needs the desktop app. Enter the details by hand instead.
            </p>
          )}
          {web && missing && missing !== error && !busy && (
            <p className="text-[10px] text-amber-300/90" data-testid="flooring-collector-missing">
              {missing} Until then, enter the details by hand.
            </p>
          )}
          {error && (
            <p className="text-[10px] text-rose-300 flex items-start gap-1.5">
              <AlertTriangle className="w-3 h-3 shrink-0 mt-px" />
              <span>{error}</span>
            </p>
          )}

          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowManual((value) => !value)}
              className="text-[10px] text-slate-400 hover:text-slate-200 underline underline-offset-2"
            >
              {showManual ? 'hide manual entry' : 'enter manually'}
            </button>
            {current && (
              <button
                onClick={() => {
                  setEditing(false);
                  setShowManual(false);
                  setError(null);
                }}
                className="text-[10px] text-slate-500 hover:text-slate-300"
              >
                cancel
              </button>
            )}
          </div>

          {showManual && (
            <div className="space-y-2">
              <input
                value={manual.name}
                onChange={(event) => setManual({...manual, name: event.target.value})}
                placeholder="Name, e.g. Oak effect SPC 1220x180"
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-sky-700"
              />
              <input
                value={manual.imageUrl}
                onChange={(event) => setManual({...manual, imageUrl: event.target.value})}
                placeholder="Direct link to the tile image"
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-sky-700"
              />
              <button
                onClick={saveManual}
                className="w-full px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-semibold transition-colors"
              >
                Save flooring
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
