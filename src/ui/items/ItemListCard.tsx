/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The project's item list, to take elsewhere: saved as a CSV for a
 * spreadsheet (blok-core/src/data/itemListCsv.ts), or shared with BrickBudget as a
 * wishlist feed (electron/wishlistFeed.cjs): one link for this project and no
 * other, served on this computer by the desktop app while it runs, or by an
 * app's local service where the page is in a browser (src/app/feedBridge.ts). A new
 * link stops the old one answering; so does stopping the share. The link is
 * shown only here, as it opens the list to whoever has it.
 *
 * It folds shut on its own, the rest of the panel as it is, and stays so on
 * this computer.
 */

import {useEffect, useState} from 'react';
import {Check, ChevronDown, ChevronRight, Copy, FileSpreadsheet, Link2, List, Loader2, RotateCcw, X} from 'lucide-react';
import {itemListFile, itemListFileName} from '../../data/itemListCsv';
import {feedBridge, usingWebFeedBridge} from '../../app/feedBridge';
import {Item, WishlistFeedState} from '../../types/items';

const FOLDED_KEY = 'blok-ai.items.itemListFolded';

function storedFolded(): boolean {
  try {
    return window.localStorage.getItem(FOLDED_KEY) === '1';
  } catch {
    return false;
  }
}

interface Props {
  /** The open project, whose list can be shared; absent, only the CSV is offered. */
  projectId?: string;
  /** Its name, for the CSV's file name. */
  projectName?: string;
  items: Item[];
}

export function ItemListCard({projectId, projectName, items}: Props) {
  const bridge = feedBridge();
  const [state, setState] = useState<WishlistFeedState | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [folded, setFolded] = useState(storedFolded);

  useEffect(() => {
    if (!bridge || !projectId) return;
    let live = true;
    // Where the state cannot be read (a web bridge whose service is not there) the card says why, as a failed share does.
    bridge
      .state(projectId)
      .then((next) => live && setState(next))
      .catch((reason: unknown) => live && setError(reason instanceof Error ? reason.message : String(reason)));
    return () => {
      live = false;
    };
  }, [bridge, projectId]);

  const toggle = () =>
    setFolded((current) => {
      try {
        window.localStorage.setItem(FOLDED_KEY, current ? '0' : '1');
      } catch {
        /* not kept, then */
      }
      return !current;
    });

  const run = async (action: (id: string) => Promise<WishlistFeedState>) => {
    if (!projectId) return;
    setBusy(true);
    setError(null);
    try {
      setState(await action(projectId));
      setCopied(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  };
  const copy = async () => {
    if (!state?.url) return;
    await navigator.clipboard.writeText(state.url);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  const exportCsv = () => {
    const url = URL.createObjectURL(itemListFile(items));
    const link = document.createElement('a');
    link.href = url;
    link.download = itemListFileName(projectName);
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const canShare = Boolean(bridge && projectId);

  return (
    <div className="p-4 space-y-2 border-b border-slate-800" data-testid="item-list">
      <button
        onClick={toggle}
        aria-expanded={!folded}
        className="w-full flex items-center justify-between gap-2 text-left hover:brightness-125"
        data-testid="item-list-fold"
      >
        <span className="text-[11px] font-mono uppercase tracking-wide text-slate-400 flex items-center gap-1.5">
          {folded ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          <List className="w-3.5 h-3.5" /> Item list
        </span>
        {folded && state?.shared && <span className="text-[10px] text-emerald-300">shared with BrickBudget</span>}
      </button>

      {!folded && (
        <>
          <div className="flex items-center justify-between gap-2">
            <p className="text-[10px] text-slate-500 leading-snug">Every product by room: how many, its price, size and link, for a spreadsheet.</p>
            <button
              onClick={exportCsv}
              disabled={items.length === 0}
              className="shrink-0 flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-semibold disabled:opacity-40"
              data-testid="item-list-csv"
            >
              <FileSpreadsheet className="w-3 h-3" /> Export CSV
            </button>
          </div>

          {canShare && (
            <div className="space-y-2 pt-1" data-testid="wishlist-feed">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] text-slate-400 flex items-center gap-1.5">
                  <Link2 className="w-3 h-3" /> Wishlist feed
                </span>
                {state?.shared ? (
                  <div className="flex items-center gap-1">
                    <button onClick={() => { void run(bridge!.renew); }} disabled={busy} title="A new link; the old one stops working" className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] text-slate-400 hover:text-white">
                      <RotateCcw className="w-3 h-3" /> New link
                    </button>
                    <button onClick={() => { void run(bridge!.unshare); }} disabled={busy} title="Stop sharing; the link stops working" className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] text-rose-300 hover:text-rose-100" data-testid="wishlist-feed-stop">
                      <X className="w-3 h-3" /> Stop
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={() => { void run(bridge!.share); }}
                    disabled={busy || !state}
                    className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-semibold disabled:opacity-40"
                    data-testid="wishlist-feed-share"
                  >
                    {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Link2 className="w-3 h-3" />} Share with BrickBudget
                  </button>
                )}
              </div>
              {state?.shared && state.url && (
                <div className="flex items-center gap-1.5">
                  <input readOnly value={state.url} onFocus={(event) => event.target.select()} className="flex-1 min-w-0 px-2 py-1 rounded bg-slate-950 border border-slate-800 text-[10px] font-mono text-slate-300" data-testid="wishlist-feed-url" />
                  <button onClick={() => { void copy(); }} title="Copy the link" className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200">
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
              )}
              <p className="text-[10px] text-slate-500 leading-snug">
                {state?.shared
                  ? `Paste the link into BrickBudget. It lists this project’s items, one per product with their number, and nothing of any other project. It works on this computer ${usingWebFeedBridge() ? 'while the local service runs' : 'while BLOK.AI is open'}. Treat it as a password: whoever has it sees the list.`
                  : 'Lists this project’s items for BrickBudget’s wishlist, with their prices, pictures and shop links, at a link of its own on this computer.'}
              </p>
              {state?.shared && !state.running && <p className="text-[10px] text-amber-300">The feed is not being served{state.error ? `: ${state.error}` : '.'}</p>}
              {error && <p className="text-[10px] text-rose-300">{error}</p>}
            </div>
          )}
        </>
      )}
    </div>
  );
}
