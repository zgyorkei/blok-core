/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The preferred vendors: kept for every project of a kind (domestic or
 * industrial), each ticked or not for this project. A vendor is a website,
 * searched live through the collector's browser, or a catalogue imported from
 * a price list (CSV or Excel), BMEcat XML or a PDF and searched here. Each says
 * whether its prices include VAT, so every offer can be shown net and gross.
 */

import React, {useEffect, useState} from 'react';
import {AlertTriangle, Check, FileSpreadsheet, Globe, Loader2, Pencil, Plus, Trash2, Upload, X} from 'lucide-react';
import {ItemMode} from '../../types/items';
import {CatalogueRow, PriceBasis, Vendor, VendorChoice, VendorInput} from '../../types/vendors';
import {money} from '../../data/offers';
import {vendorsBridge} from '../../app/vendorsBridge';

interface VendorsDialogProps {
  mode: ItemMode;
  choice: VendorChoice;
  onChoice: (choice: VendorChoice) => void;
  onClose: () => void;
}

const host = (url: string | null) => {
  try {
    return url ? new URL(url).host.replace(/^www\./, '') : '';
  } catch {
    return url ?? '';
  }
};

const EMPTY: VendorInput = {kind: 'website', name: '', url: '', currency: 'HUF', pricesIncludeVat: true, vatRate: 0.27};

export const VendorsDialog: React.FC<VendorsDialogProps> = ({mode, choice, onChoice, onClose}) => {
  const bridge = vendorsBridge();
  const [vendors, setVendors] = useState<Vendor[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<VendorInput | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [imported, setImported] = useState<{vendorId: string; rows: number; warnings: string[]; sample: CatalogueRow[]} | null>(null);

  const load = async () => {
    if (!bridge) return;
    try {
      setVendors(await bridge.list(mode));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  const ticked = (id: string) => choice.ids === null || choice.ids.includes(id);
  const toggle = (id: string) => {
    const all = (vendors ?? []).map((vendor) => vendor.id);
    const current = choice.ids ?? all;
    const next = current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id];
    // Every vendor ticked is kept as "all", so a vendor added later is searched too.
    onChoice({...choice, ids: all.every((entry) => next.includes(entry)) ? null : next});
  };
  const setBasis = (basis: PriceBasis) => onChoice({...choice, basis});

  const run = async (label: string, action: () => Promise<void>) => {
    setBusy(label);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(err));
    } finally {
      setBusy(null);
    }
  };

  const importInto = (vendor: Vendor) =>
    run(`import:${vendor.id}`, async () => {
      const result = await bridge!.importCatalogue(vendor.id);
      if (!result) return;
      setImported({vendorId: vendor.id, rows: result.rows, warnings: result.warnings, sample: result.sample});
      await load();
    });

  const save = () =>
    run('save', async () => {
      if (!draft) return;
      const saved = await bridge!.save({...draft, mode});
      const isNew = !draft.id;
      setDraft(null);
      // A vendor added while only some are ticked is ticked too: it was added to be searched.
      if (isNew && choice.ids !== null) onChoice({...choice, ids: [...choice.ids, saved.id]});
      await load();
      if (isNew && saved.kind === 'catalogue') await importInto(saved);
    });

  const remove = (vendor: Vendor) =>
    run(`remove:${vendor.id}`, async () => {
      if (!window.confirm(`Remove ${vendor.name} from the ${mode} vendors? Every ${mode} project stops searching it${vendor.catalogue ? ', and its imported catalogue is deleted' : ''}.`)) return;
      await bridge!.remove(vendor.id);
      if (choice.ids) onChoice({...choice, ids: choice.ids.filter((id) => id !== vendor.id)});
      await load();
    });

  const field = 'px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-rose-700';

  return (
    <div className="fixed inset-0 z-[55] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4" data-testid="vendors-dialog" role="dialog" aria-label="Vendors">
      <div className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-start justify-between gap-3 p-4 border-b border-slate-800">
          <div>
            <h3 className="font-bold text-white text-base">Vendors · {mode === 'industrial' ? 'industrial' : 'domestic'} projects</h3>
            <p className="text-[11px] text-slate-400">
              Kept for every {mode} project on this computer. Tick the ones this project looks for products at. A website is searched live; a catalogue is
              imported once and searched here.
            </p>
          </div>
          <button onClick={onClose} className="p-1 rounded text-slate-500 hover:text-white" title="Close">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
          {!bridge ? (
            <p className="text-[12px] text-slate-400">Vendors are searched through the desktop app&apos;s browser, so they are kept in the desktop app only.</p>
          ) : (
            <>
              <div className="flex items-center gap-2 text-[11px] text-slate-400">
                <span>Compare by</span>
                {(['net', 'gross'] as const).map((basis) => (
                  <button
                    key={basis}
                    onClick={() => setBasis(basis)}
                    className={`px-2 py-0.5 rounded-full border ${choice.basis === basis ? 'border-rose-600 bg-rose-950/60 text-rose-100' : 'border-slate-700 hover:text-white'}`}
                    data-testid={`basis-${basis}`}
                  >
                    {basis === 'net' ? 'Net price' : 'Gross price'}
                  </button>
                ))}
                <span className="text-slate-500">Both are always shown.</span>
              </div>

              {vendors === null ? (
                <p className="text-[12px] text-slate-400 flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Reading the vendors
                </p>
              ) : (
                <ul className="space-y-1.5" data-testid="vendor-list">
                  {vendors.map((vendor) => (
                    <li key={vendor.id} className="rounded-lg border border-slate-800 bg-slate-950/50 p-2.5" data-testid="vendor-row" data-vendor={vendor.id}>
                      <div className="flex items-start gap-2">
                        <input type="checkbox" checked={ticked(vendor.id)} onChange={() => toggle(vendor.id)} className="mt-0.5 accent-rose-500" title="Searched for this project" />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5 text-[12px] text-slate-100 font-semibold">
                            {vendor.kind === 'catalogue' ? <FileSpreadsheet className="w-3.5 h-3.5 text-amber-300" /> : <Globe className="w-3.5 h-3.5 text-sky-300" />}
                            {vendor.name}
                            {vendor.url && <span className="font-normal text-slate-500">{host(vendor.url)}</span>}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {vendor.currency} · {vendor.pricesIncludeVat ? `prices include ${Math.round(vendor.vatRate * 100)}% VAT` : `net prices, ${Math.round(vendor.vatRate * 100)}% VAT on top`}
                            {vendor.kind === 'website' && vendor.linkOnly && ` · link only, never searched: ${vendor.linkOnly}; its products are added by their link`}
                            {vendor.kind === 'website' && !vendor.linkOnly && !vendor.search && ' · its search is learnt on the first search'}
                            {vendor.kind === 'catalogue' &&
                              (vendor.catalogue
                                ? ` · ${vendor.catalogue.rows} rows from ${vendor.catalogue.file}, ${new Date(vendor.catalogue.importedAt).toLocaleDateString()}`
                                : ' · no catalogue imported yet')}
                          </div>
                          {vendor.catalogue?.warnings.map((warning) => (
                            <div key={warning} className="text-[11px] text-amber-200/90">
                              {warning}
                            </div>
                          ))}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {vendor.kind === 'catalogue' && (
                            <button
                              onClick={() => { void importInto(vendor); }}
                              disabled={busy !== null}
                              className="flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-200 disabled:opacity-50"
                              title="Read a CSV or Excel price list, BMEcat XML or a PDF catalogue"
                              data-testid="vendor-import"
                            >
                              {busy === `import:${vendor.id}` ? <Loader2 className="w-3 h-3 animate-spin" /> : <Upload className="w-3 h-3" />}
                              {vendor.catalogue ? 'Import again' : 'Import'}
                            </button>
                          )}
                          <button onClick={() => setDraft({...vendor})} disabled={busy !== null} className="p-1 rounded text-slate-400 hover:text-white" title="Change">
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button onClick={() => { void remove(vendor); }} disabled={busy !== null} className="p-1 rounded text-slate-400 hover:text-rose-300" title="Remove">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      {imported?.vendorId === vendor.id && (
                        <div className="mt-2 rounded border border-slate-800 p-2 space-y-1" data-testid="vendor-imported">
                          <div className="text-[11px] text-emerald-300 flex items-center gap-1">
                            <Check className="w-3 h-3" /> {imported.rows} rows read. The first of them:
                          </div>
                          {imported.warnings.map((warning) => (
                            <div key={warning} className="text-[11px] text-amber-200/90">
                              {warning}
                            </div>
                          ))}
                          <table className="w-full text-[10px] text-slate-300">
                            <tbody>
                              {imported.sample.slice(0, 8).map((row, index) => (
                                <tr key={index} className="border-t border-slate-800/70">
                                  <td className="py-0.5 pr-2 font-mono text-slate-400">{row.mpn ?? row.sku ?? ''}</td>
                                  <td className="py-0.5 pr-2 truncate max-w-[16rem]">{row.name}</td>
                                  <td className="py-0.5 pr-2 text-slate-400">{row.brand ?? ''}</td>
                                  <td className="py-0.5 text-right whitespace-nowrap">
                                    {money(row.price, row.currency ?? vendor.currency)}
                                    {row.includesVat === false ? ' net' : row.includesVat ? ' gross' : ''}
                                    {row.page ? ` · p. ${row.page}` : ''}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}

              {draft ? (
                <div className="rounded-lg border border-slate-700 p-3 space-y-2" data-testid="vendor-form">
                  <div className="flex items-center gap-1.5 text-[11px]">
                    {(['website', 'catalogue'] as const).map((kind) => (
                      <button
                        key={kind}
                        disabled={Boolean(draft.id)}
                        onClick={() => setDraft({...draft, kind})}
                        className={`px-2 py-0.5 rounded-full border ${draft.kind === kind ? 'border-rose-600 bg-rose-950/60 text-rose-100' : 'border-slate-700 text-slate-400 hover:text-white'} disabled:opacity-60`}
                      >
                        {kind === 'website' ? 'A website' : 'A catalogue'}
                      </button>
                    ))}
                  </div>
                  <input value={draft.name ?? ''} onChange={(event) => setDraft({...draft, name: event.target.value})} placeholder="Name, e.g. Würth" className={`w-full ${field}`} data-testid="vendor-name" />
                  <input
                    value={draft.url ?? ''}
                    onChange={(event) => setDraft({...draft, url: event.target.value})}
                    placeholder={draft.kind === 'catalogue' ? 'Its website, if any' : 'Its website, e.g. https://eshop.wuerth.hu/'}
                    className={`w-full ${field}`}
                    data-testid="vendor-url"
                  />
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-300">
                    <label className="flex items-center gap-1">
                      Currency
                      <input value={draft.currency ?? ''} onChange={(event) => setDraft({...draft, currency: event.target.value.toUpperCase().slice(0, 3)})} className={`w-14 ${field}`} />
                    </label>
                    <label className="flex items-center gap-1">
                      VAT
                      <input
                        value={Math.round((draft.vatRate ?? 0.27) * 100)}
                        onChange={(event) => setDraft({...draft, vatRate: Math.min(99, Math.max(0, Number(event.target.value) || 0)) / 100})}
                        className={`w-12 ${field}`}
                      />
                      %
                    </label>
                    <label className="flex items-center gap-1">
                      <input type="checkbox" checked={draft.pricesIncludeVat !== false} onChange={(event) => setDraft({...draft, pricesIncludeVat: event.target.checked})} className="accent-rose-500" />
                      Its prices include VAT
                    </label>
                  </div>
                  {draft.kind === 'catalogue' && !draft.id && <p className="text-[11px] text-slate-400">Once saved, pick its catalogue: a CSV or Excel price list, BMEcat XML or a PDF.</p>}
                  {draft.kind === 'website' && (
                    <p className="text-[11px] text-slate-400">Its search box is found on its home page on the first search, and where its results and product pages are is kept for the next.</p>
                  )}
                  <div className="flex gap-2">
                    <button onClick={() => { void save(); }} disabled={busy !== null || !draft.name?.trim()} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:bg-slate-800 text-white text-xs font-semibold" data-testid="vendor-save">
                      {busy === 'save' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                      Save
                    </button>
                    <button onClick={() => setDraft(null)} className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs">
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <button onClick={() => setDraft({...EMPTY})} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs" data-testid="vendor-add">
                  <Plus className="w-3.5 h-3.5" /> Add a vendor
                </button>
              )}
              {error && (
                <p className="text-[11px] text-rose-300 flex items-start gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" />
                  {error}
                </p>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
