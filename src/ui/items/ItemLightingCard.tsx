/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * What a lamp's product page says about its light: luminous flux, colour temperature, power, dimmable,
 * smart, number of light sources, how it throws the light and its beam angle. Each value shows where on
 * the page it was read from; one the page does not state shows "not given" (it is never guessed, and a
 * later step lets the user type it).
 *
 * Shown in the desktop app and the web build alike (the web build shows what the lamp was saved with).
 * The "Read again" action reads the page afresh and changes nothing else on the lamp; it needs the
 * desktop app's own browser, so the web build has none.
 */

import React from 'react';
import {Lightbulb, Loader2, RefreshCw} from 'lucide-react';
import {hasLightingValues, lightingRows} from '../../data/itemLighting';
import {UseItemsResult} from '../hooks/useItems';
import {Item} from '../../types/items';

export const ItemLightingCard: React.FC<{item: Item; recordLighting: UseItemsResult['recordLighting']}> = ({item, recordLighting}) => {
  const [busy, setBusy] = React.useState(false);
  const [note, setNote] = React.useState<{id: string; text: string; failed: boolean} | null>(null);
  const bridge = typeof window !== 'undefined' ? window.desktop?.items : undefined;
  const hasPage = /^https?:\/\//i.test(item.url);
  const rows = lightingRows(item.lighting);

  const readAgain = async () => {
    if (!bridge || !hasPage) return;
    setBusy(true);
    setNote(null);
    try {
      const collected = await bridge.collect(item.url, {skipImage: true});
      if (!collected.lighting) {
        setNote({id: item.id, text: 'This version of the app could not read lighting data from the page.', failed: true});
      } else {
        recordLighting(item.url, collected.lighting);
        const given = Object.values(collected.lighting).filter(Boolean).length;
        setNote({
          id: item.id,
          text: given > 0 ? `Read again: the page gives ${given} value${given === 1 ? '' : 's'}.` : 'Read again: the page gives no lighting data.',
          failed: false,
        });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']*': (Error: )?/, '') : '';
      setNote({id: item.id, text: `The page could not be read${message ? `: ${message}` : '.'}`, failed: true});
    } finally {
      setBusy(false);
    }
  };

  const readOn = item.lighting?.readAt ? item.lighting.readAt.slice(0, 10) : null;

  return (
    <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 text-[11px] text-slate-400 space-y-1.5" data-testid="item-lighting">
      <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase text-slate-500">
        <Lightbulb className="w-3 h-3" /> Light from its product page
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
        {rows.map((row) => (
          <React.Fragment key={row.key}>
            <dt className="text-slate-500">{row.label}</dt>
            <dd className="min-w-0" data-testid={`item-lighting-${row.key}`}>
              {row.text === null ? (
                <span className="text-slate-600 italic">not given</span>
              ) : (
                <>
                  <span className="text-slate-200">{row.text}</span>
                  {row.source && (
                    <span className="ml-1.5 text-[10px] text-slate-600 font-mono break-words" title={`Read from: ${row.source}`}>
                      {row.source}
                    </span>
                  )}
                </>
              )}
            </dd>
          </React.Fragment>
        ))}
      </dl>
      {item.lighting === undefined && (
        <p className="text-slate-500" data-testid="item-lighting-unread">
          {bridge && hasPage
            ? 'Its page has not been read for this yet; the app does it by itself, or use Read again.'
            : 'Its page has not been read for this yet.'}
        </p>
      )}
      {item.lighting !== undefined && !hasLightingValues(item.lighting) && (
        <p className="text-slate-500" data-testid="item-lighting-none">
          Its page gives no lighting data{readOn ? ` (read ${readOn})` : ''}.
        </p>
      )}
      {item.lighting !== undefined && hasLightingValues(item.lighting) && readOn && <p className="text-slate-600">Read from the page on {readOn}.</p>}
      {bridge && hasPage && (
        <button
          onClick={() => { void readAgain(); }}
          disabled={busy}
          className="flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 disabled:opacity-60"
          title="Reads the product page again for these values; nothing else on the lamp changes"
          data-testid="item-lighting-read"
        >
          {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />} Read again
        </button>
      )}
      {note && note.id === item.id && <p className={note.failed ? 'text-rose-300' : 'text-slate-400'}>{note.text}</p>}
    </div>
  );
};
