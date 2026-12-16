/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * One exact model looked for at the vendors the project ticks
 * (electron/vendors/search.cjs): each vendor's own list of what it has of it,
 * and the comparison, the offers of one product side by side, net and gross,
 * cheapest first on the price the project compares by. An offer is added as
 * an item, its page read in full, keeping what it was chosen from.
 */

import React, {useEffect, useMemo, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {AlertTriangle, Check, ExternalLink, FileSpreadsheet, Globe, Loader2, Plus, Search, Settings2, Square, X} from 'lucide-react';
import {Item, ItemMode} from '../../types/items';
import {FindProgress, FindResult, Offer, PriceBasis, Vendor, VendorChoice} from '../../types/vendors';
import {UseItemsResult} from '../hooks/useItems';
import {AVAILABILITY_LABEL, collectedFromOffer, MATCH_LABEL, money, priceOn, rankOn, sourcingFrom} from '../../data/offers';
import {VendorsDialog} from './VendorsDialog';

interface ProductFinderProps {
  mode: ItemMode;
  registry: UseItemsResult;
  choice: VendorChoice;
  onChoice: (choice: VendorChoice) => void;
  /** What was typed in the panel, searched straight away. */
  initialQuery: string;
  onAdded: (item: Item, offer: Offer) => void;
  onClose: () => void;
}

const MATCH_STYLE: Record<Offer['match'], string> = {
  exact: 'border-emerald-700 bg-emerald-950/60 text-emerald-200',
  variant: 'border-sky-700 bg-sky-950/60 text-sky-200',
  similar: 'border-slate-700 bg-slate-800/60 text-slate-300',
};

const cleanError = (err: unknown) => (err instanceof Error ? err.message : String(err)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

export const ProductFinder: React.FC<ProductFinderProps> = ({mode, registry, choice, onChoice, initialQuery, onAdded, onClose}) => {
  const products = typeof window !== 'undefined' ? window.desktop?.products : undefined;
  const vendorsBridge = typeof window !== 'undefined' ? window.desktop?.vendors : undefined;
  const items = typeof window !== 'undefined' ? window.desktop?.items : undefined;

  const [query, setQuery] = useState(initialQuery);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [showVendors, setShowVendors] = useState(false);
  const [searching, setSearching] = useState(false);
  const [progress, setProgress] = useState<Record<string, FindProgress>>({});
  const [result, setResult] = useState<FindResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<'compare' | 'vendors'>('compare');
  const [adding, setAdding] = useState<Offer | null>(null);
  const started = useRef(false);

  const basis: PriceBasis = choice.basis;
  const ticked = useMemo(() => vendors.filter((vendor) => choice.ids === null || choice.ids.includes(vendor.id)), [vendors, choice.ids]);

  const loadVendors = async () => {
    if (vendorsBridge) setVendors(await vendorsBridge.list(mode).catch(() => []));
  };
  useEffect(() => {
    void loadVendors();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  useEffect(() => (products ? products.onProgress((p) => setProgress((current) => ({...current, [p.vendorId]: p}))) : undefined), [products]);

  const search = async () => {
    const words = query.trim();
    if (!products || !words || searching) return;
    setSearching(true);
    setError(null);
    setResult(null);
    setProgress({});
    try {
      setResult(await products.find({query: words, mode, vendorIds: choice.ids, basis}));
    } catch (err) {
      setError(cleanError(err));
    } finally {
      setSearching(false);
    }
  };

  // The model typed in the panel is looked for as the dialog opens.
  useEffect(() => {
    if (started.current || !initialQuery.trim()) return;
    started.current = true;
    void search();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ranked = useMemo(() => (result ? rankOn(result.products, basis) : []), [result, basis]);

  const add = async (offer: Offer) => {
    if (!result) return;
    setAdding(offer);
    setError(null);
    try {
      // The page read again in full, its photo with it; what the search read stands in if it cannot be.
      const collected = offer.url && items ? await items.collect(offer.url).catch(() => collectedFromOffer(offer)) : collectedFromOffer(offer);
      const created = registry.addFromCollected(collected);
      registry.update(created.id, {sourcing: sourcingFrom(result, offer), ...(created.price ? {} : {price: offer.price, priceSource: collected.sources?.price ?? 'vendor search'})});
      registry.select(created.id);
      onAdded(created, offer);
    } catch (err) {
      setError(cleanError(err));
    } finally {
      setAdding(null);
    }
  };

  const offerRow = (offer: Offer, showVendor: boolean) => {
    const cheapest = ranked.some((product) => product.cheapest && product.offers[0] === offer && product.offers.length > 1);
    return (
      <tr key={`${offer.vendorId}:${offer.url ?? offer.name}`} className="border-t border-slate-800/70 align-top" data-testid="offer-row" data-match={offer.match}>
        {showVendor && (
          <td className="py-1 pr-2 whitespace-nowrap text-slate-200">
            {offer.source === 'catalogue' ? <FileSpreadsheet className="inline w-3 h-3 mr-1 text-amber-300" /> : <Globe className="inline w-3 h-3 mr-1 text-sky-300" />}
            {offer.vendor}
          </td>
        )}
        {!showVendor && (
          <td className="py-1 pr-2 text-slate-200">
            <div className="line-clamp-2">{offer.name}</div>
            <span className={`inline-block mt-0.5 px-1.5 rounded-full border text-[10px] ${MATCH_STYLE[offer.match]}`} title={offer.why}>
              {MATCH_LABEL[offer.match]}
            </span>
          </td>
        )}
        <td className={`py-1 pr-2 text-right whitespace-nowrap ${basis === 'net' ? 'text-white font-semibold' : 'text-slate-400'}`}>{money(offer.net, offer.price?.currency)}</td>
        <td className={`py-1 pr-2 text-right whitespace-nowrap ${basis === 'gross' ? 'text-white font-semibold' : 'text-slate-400'}`}>{money(offer.gross, offer.price?.currency)}</td>
        <td className="py-1 pr-2 whitespace-nowrap text-slate-400">
          {offer.availability ? AVAILABILITY_LABEL[offer.availability] : '—'}
          {cheapest && <div className="text-emerald-300">cheapest</div>}
          {offer.check && <div className="text-amber-300" title="Read from a PDF laid out for reading">check it</div>}
        </td>
        <td className="py-1 whitespace-nowrap text-right">
          {offer.url && (
            <a href={offer.url} target="_blank" rel="noreferrer" className="inline-flex p-1 rounded text-slate-400 hover:text-white" title={offer.url}>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
          <button
            onClick={() => { void add(offer); }}
            disabled={adding !== null}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-700 hover:bg-rose-600 disabled:bg-slate-800 text-white text-[11px] font-semibold"
            data-testid="offer-add"
            title={offer.url ? 'Read its page in full and add it to the plan' : 'Add it to the plan from the catalogue row'}
          >
            {adding === offer ? <Loader2 className="w-3 h-3 animate-spin" /> : <Plus className="w-3 h-3" />}
            Add
          </button>
        </td>
      </tr>
    );
  };

  const table = (offers: Offer[], showVendor: boolean) => (
    <table className="w-full text-[11px]">
      <thead>
        <tr className="text-[10px] uppercase tracking-wide text-slate-500">
          <th className="text-left font-normal pr-2">{showVendor ? 'Vendor' : 'Listing'}</th>
          <th className="text-right font-normal pr-2">Net</th>
          <th className="text-right font-normal pr-2">Gross</th>
          <th className="text-left font-normal pr-2">Stock</th>
          <th />
        </tr>
      </thead>
      <tbody>{offers.map((offer) => offerRow(offer, showVendor))}</tbody>
    </table>
  );

  // At the top of the page, not inside the side panel, whose stacking would leave the plan's controls over it.
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4" data-testid="product-finder" role="dialog" aria-label="Find a product">
      <div className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-start justify-between gap-3 p-4 border-b border-slate-800">
          <div className="min-w-0">
            <h3 className="font-bold text-white text-base flex items-center gap-2">
              <Search className="w-4 h-4 text-rose-300" /> Find a product at your vendors
            </h3>
            <p className="text-[11px] text-slate-400">
              Type the exact model, the maker&apos;s part number best. Each vendor is searched and its listings read; they are matched on the brand and part number,
              then compared {basis === 'net' ? 'net' : 'gross'} of VAT. Nothing is bought.
            </p>
          </div>
          <button onClick={onClose} className="p-1 rounded text-slate-500 hover:text-white" title="Close">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-2 border-b border-slate-800">
          <div className="flex gap-2">
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void search();
              }}
              placeholder={mode === 'industrial' ? 'e.g. Makita DHP485Z, Atlas Copco GA 11' : 'e.g. IKEA KALLAX 2x4, Philips Hue E27'}
              disabled={searching}
              className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-rose-700"
              data-testid="finder-query"
            />
            {searching ? (
              <button onClick={() => { void products?.stop(); }} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs" title="Stop reading further pages; what was found stays">
                <Square className="w-3 h-3" /> Stop
              </button>
            ) : (
              <button onClick={() => { void search(); }} disabled={!query.trim() || ticked.length === 0} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-semibold" data-testid="finder-search">
                <Search className="w-3.5 h-3.5" /> {result ? 'Search again' : 'Search'}
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1 text-[11px]">
            <span className="text-slate-400 mr-1">At</span>
            {ticked.map((vendor) => {
              const p = progress[vendor.id];
              return (
                <span
                  key={vendor.id}
                  className={`px-2 py-0.5 rounded-full border ${p?.state === 'failed' ? 'border-rose-800 text-rose-200' : p?.state === 'done' ? 'border-emerald-800 text-emerald-200' : 'border-slate-700 text-slate-300'}`}
                  title={p?.message ?? (vendor.kind === 'catalogue' ? 'Catalogue on this computer' : vendor.url ?? '')}
                  data-testid="finder-vendor"
                >
                  {searching && p && p.state !== 'done' && p.state !== 'failed' && p.state !== 'link-only' && <Loader2 className="inline w-3 h-3 mr-1 animate-spin" />}
                  {p?.state === 'done' && <Check className="inline w-3 h-3 mr-0.5" />}
                  {p?.state === 'failed' && <AlertTriangle className="inline w-3 h-3 mr-0.5" />}
                  {vendor.name}
                </span>
              );
            })}
            {ticked.length === 0 && <span className="text-amber-200">no vendor ticked</span>}
            <button onClick={() => setShowVendors(true)} disabled={searching} className="ml-1 flex items-center gap-1 px-2 py-0.5 rounded-full border border-slate-700 text-slate-400 hover:text-white disabled:opacity-50" data-testid="finder-vendors">
              <Settings2 className="w-3 h-3" /> Vendors
            </button>
          </div>
          {searching && (
            <div className="text-[11px] text-slate-500 space-y-0.5" data-testid="finder-progress">
              {Object.values(progress)
                .filter((p) => p.state !== 'done' && p.state !== 'link-only')
                .map((p) => (
                  <div key={p.vendorId} className="truncate">
                    {p.vendor}: {p.message}
                  </div>
                ))}
              {Object.keys(progress).length === 0 && <div>Opening the vendors&apos; searches. A website takes 20–60 seconds: its results, then its best listings, are read.</div>}
            </div>
          )}
          {error && (
            <p className="text-[11px] text-rose-300 flex items-start gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" />
              {error}
            </p>
          )}
        </div>

        {result && (
          <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3" data-testid="finder-results">
            <div className="flex items-center justify-between gap-2">
              <div className="flex gap-1 text-[11px]">
                {(['compare', 'vendors'] as const).map((tab) => (
                  <button
                    key={tab}
                    onClick={() => setView(tab)}
                    className={`px-2.5 py-1 rounded-lg ${view === tab ? 'bg-slate-700 text-white' : 'bg-slate-800/60 text-slate-400 hover:text-white'}`}
                    data-testid={`finder-tab-${tab}`}
                  >
                    {tab === 'compare' ? `Comparison · ${ranked.length}` : 'Vendor by vendor'}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1 text-[11px] text-slate-400">
                Rank by
                {(['net', 'gross'] as const).map((entry) => (
                  <button
                    key={entry}
                    onClick={() => onChoice({...choice, basis: entry})}
                    className={`px-2 py-0.5 rounded-full border ${basis === entry ? 'border-rose-600 bg-rose-950/60 text-rose-100' : 'border-slate-700 hover:text-white'}`}
                  >
                    {entry}
                  </button>
                ))}
              </div>
            </div>

            {view === 'compare' ? (
              ranked.length === 0 ? (
                <p className="text-[12px] text-slate-400">None of the vendors lists anything like it. Try the maker&apos;s part number alone, or another vendor.</p>
              ) : (
                ranked.map((product) => (
                  <div key={product.key} className="rounded-lg border border-slate-800 bg-slate-950/50 p-3 space-y-1.5" data-testid="compared-product" data-match={product.match}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[12px] text-slate-100 font-semibold line-clamp-2">{product.name}</div>
                        <div className="text-[11px] text-slate-400">
                          {[product.brand, product.mpn].filter(Boolean).join(' · ') || 'brand and part number not given'}
                          {' · '}
                          {product.vendors} vendor{product.vendors === 1 ? '' : 's'}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <span className={`inline-block px-1.5 rounded-full border text-[10px] ${MATCH_STYLE[product.match]}`}>{MATCH_LABEL[product.match]}</span>
                        {product.cheapest && (
                          <div className="text-[11px] text-slate-300 mt-0.5">
                            from <span className="text-white font-semibold">{money(product.cheapest.value, product.cheapest.currency)}</span> {basis}
                          </div>
                        )}
                        {product.spread && product.spread.high > product.spread.low && (
                          <div className="text-[10px] text-slate-500">
                            up to {money(product.spread.high, product.spread.currency)}, {Math.round(((product.spread.high - product.spread.low) / product.spread.low) * 100)}% more
                          </div>
                        )}
                      </div>
                    </div>
                    {table(product.offers, true)}
                  </div>
                ))
              )
            ) : (
              result.vendors.map((vendor) => (
                <div key={vendor.id} className="rounded-lg border border-slate-800 bg-slate-950/50 p-3 space-y-1.5" data-testid="vendor-result" data-status={vendor.status}>
                  <div className="flex items-center justify-between gap-2 text-[12px]">
                    <span className="text-slate-100 font-semibold">{vendor.name}</span>
                    <span className="text-[11px] text-slate-400">
                      {vendor.status === 'failed'
                        ? 'could not be searched'
                        : vendor.status === 'link-only'
                          ? 'not searched'
                          : `${vendor.offers.length} of ${vendor.looked} ${vendor.kind === 'catalogue' ? 'rows' : 'results'} kept`}
                    </span>
                  </div>
                  {vendor.error && <p className="text-[11px] text-rose-300">{vendor.error}</p>}
                  {vendor.note && (
                    <p className="text-[11px] text-slate-400" data-testid="vendor-link-only">
                      {vendor.note}
                    </p>
                  )}
                  {vendor.offers.length > 0 ? (
                    table(
                      [...vendor.offers].sort((a, b) => (priceOn(a, basis) ?? Infinity) - (priceOn(b, basis) ?? Infinity)),
                      false,
                    )
                  ) : (
                    vendor.status === 'done' && <p className="text-[11px] text-slate-500">Nothing like it here.</p>
                  )}
                </div>
              ))
            )}
          </div>
        )}
      </div>
      {showVendors && (
        <VendorsDialog
          mode={mode}
          choice={choice}
          onChoice={onChoice}
          onClose={() => {
            setShowVendors(false);
            void loadVendors();
          }}
        />
      )}
    </div>,
    document.body,
  );
};
