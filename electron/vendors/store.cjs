/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The preferred vendors, app-wide, one list per kind of project (domestic,
 * industrial), in vendors.json in the app's data folder; each project ticks
 * which of them it searches (ProjectContent.vendorChoice). A vendor is a
 * website, searched live (its search address and its product pages' shape
 * learnt on its first search, or known for the listed shops), or a catalogue,
 * an imported price list searched on this computer (catalogues/<id>.json).
 * Each says its country, its currency and whether its prices include VAT.
 *
 * A website may be link only (`linkOnly`, why): it is never searched, and
 * its products are added by their link. DIEGO is, as its robots.txt forbids
 * its search pages to every robot, and so is RS Bútor, whose search and lists
 * are drawn by script with no address of their own (BLOK.STORES.HU-FURNITURE.MAKE),
 * and so are XXXLutz, Mömax and Möbelix, whose robots.txt forbids their search
 * (/s/) to every robot (BLOK.STORES.HU-FURNITURE.XXXL-GROUP).
 *
 * A shop added to the presets later reaches a list made before it once: the
 * list keeps which presets it was offered (`offered`), so one removed by
 * hand is not brought back. A list from before `offered` was offered the
 * first four.
 */

'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

/** Why the XXXLutz group's shops are link only. */
const XXXL_LINK_ONLY = 'its robots.txt forbids its search pages to every robot';

/** The shops the app already knows how to search: their results address and their product pages' shape. */
const PRESETS = [
  {name: 'eMAG', url: 'https://www.emag.hu/', search: 'https://www.emag.hu/search/{words}', product: '^\\/[^/]+\\/pd\\/[A-Z0-9]+\\/?$', modes: ['domestic', 'industrial']},
  {name: 'Praktiker', url: 'https://www.praktiker.hu/', search: 'https://www.praktiker.hu/search/{words}', product: '^\\/(?:[^/]+\\/)+[^/]+\\/p\\/\\d+\\/?$', modes: ['domestic', 'industrial']},
  {name: 'OBI', url: 'https://www.obi.hu/', search: 'https://www.obi.hu/search/{words}/', product: '^\\/[^/]+\\/[^/]+\\/p\\/\\d+\\/?$', modes: ['domestic', 'industrial']},
  {name: 'BAUHAUS', url: 'https://www.bauhaus.hu/', search: 'https://www.bauhaus.hu/prefixbox/search?q={words}', product: '^\\/[^/]+\\/[^/]+\\/\\d+\\.html$', modes: ['domestic', 'industrial']},
  // Flooring, carpets, curtains, wallpaper and some furniture; its pages are read for name, price, photo and size
  // (scraper/shops.cjs), its search never (robots.txt disallows /catalogsearch/, /luigisbox/, /plpsearch/, /*?q=).
  {name: 'DIEGO', url: 'https://www.diego.hu/', search: null, product: null, linkOnly: 'its robots.txt forbids its search pages to every robot', modes: ['domestic']},
  // Furniture and kitchens; its pages are read for name, price, photo and size (scraper/shops.cjs). Its search box asks
  // the shop's data service from the page's script and its lists are drawn the same way: no search address, no
  // product link on a list page the collector renders, so nothing to search.
  {name: 'RS Bútor', url: 'https://www.rs.hu/', search: null, product: null, linkOnly: 'its search and lists are drawn by script, with no address of their own', modes: ['domestic']},
  // The XXXLutz group's three shops, one platform: their product pages (/p/) are read for name, price, photo and size
  // (scraper/shops.cjs), their search never (each robots.txt disallows /s/, the search, to every robot).
  {name: 'XXXLutz', url: 'https://www.xxxlutz.hu/', search: null, product: null, linkOnly: XXXL_LINK_ONLY, modes: ['domestic']},
  {name: 'Mömax', url: 'https://www.moemax.hu/', search: null, product: null, linkOnly: XXXL_LINK_ONLY, modes: ['domestic']},
  {name: 'Möbelix', url: 'https://www.moebelix.hu/', search: null, product: null, linkOnly: XXXL_LINK_ONLY, modes: ['domestic']},
];

/** The presets a vendor list made before `offered` was kept had been given. */
const FIRST_PRESETS = ['eMAG', 'Praktiker', 'OBI', 'BAUHAUS'];

const hostOf = (url) => {
  try {
    return new URL(url).host.replace(/^www\./, '');
  } catch {
    return null;
  }
};

const slug = (name) => String(name || 'vendor').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'vendor';

function clean(input, existing = {}) {
  const kind = input.kind === 'catalogue' ? 'catalogue' : 'website';
  const mode = input.mode === 'domestic' ? 'domestic' : 'industrial';
  const name = String(input.name ?? existing.name ?? '').trim().slice(0, 80);
  if (!name) throw new Error('A vendor needs a name.');
  let url = String(input.url ?? existing.url ?? '').trim();
  if (kind === 'website') {
    if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
    try {
      url = new URL(url).toString();
    } catch {
      throw new Error('That is not a web address.');
    }
  }
  const vat = Number(input.vatRate ?? existing.vatRate ?? 0.27);
  return {
    ...existing,
    id: existing.id,
    name,
    kind,
    mode,
    url: kind === 'website' ? url : url || null,
    search: input.search !== undefined ? input.search || null : existing.search ?? null,
    product: input.product !== undefined ? input.product || null : existing.product ?? null,
    country: String(input.country ?? existing.country ?? 'HU').trim().slice(0, 2).toUpperCase() || 'HU',
    currency: String(input.currency ?? existing.currency ?? 'HUF').trim().slice(0, 3).toUpperCase() || 'HUF',
    pricesIncludeVat: (input.pricesIncludeVat ?? existing.pricesIncludeVat ?? true) !== false,
    vatRate: Number.isFinite(vat) && vat >= 0 && vat < 1 ? vat : 0.27,
    catalogue: existing.catalogue ?? null,
    linkOnly: kind === 'website' ? (input.linkOnly !== undefined ? input.linkOnly || null : existing.linkOnly ?? null) : null,
  };
}

function createVendorStore(dir) {
  const file = path.join(dir, 'vendors.json');
  const catalogues = path.join(dir, 'catalogues');
  /** A preset's vendor for one kind of project. */
  const fromPreset = (preset, mode) => ({...clean({...preset, kind: 'website', mode}), id: `${slug(preset.name)}-${mode}`, preset: true});
  const read = () => {
    let data = null;
    try {
      data = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      /* not yet made */
    }
    if (data && Array.isArray(data.vendors)) {
      // A shop listed since the list was made: added once, for the kinds of project it is for, unless the list has a
      // vendor of its own at the same address for that kind.
      const offered = Array.isArray(data.offered) ? data.offered : FIRST_PRESETS;
      const added = PRESETS.filter((preset) => !offered.includes(preset.name)).flatMap((preset) =>
        preset.modes
          .filter((mode) => !data.vendors.some((vendor) => vendor.mode === mode && vendor.url && hostOf(vendor.url) === hostOf(preset.url)))
          .map((mode) => fromPreset(preset, mode)),
      );
      const vendors = [...data.vendors, ...added];
      if (added.length || !Array.isArray(data.offered) || offered.length !== PRESETS.length) write(vendors);
      return vendors;
    }
    // The first time: the listed shops, for the kinds of project each is for.
    const seeded = PRESETS.flatMap((preset) => preset.modes.map((mode) => fromPreset(preset, mode)));
    write(seeded);
    return seeded;
  };
  const write = (vendors) => {
    fs.mkdirSync(dir, {recursive: true});
    const tmp = `${file}.${process.pid}.tmp`;
    // Every preset is offered once the list has been read, so one removed by hand stays removed.
    fs.writeFileSync(tmp, JSON.stringify({version: 1, offered: PRESETS.map((preset) => preset.name), vendors}, null, 2));
    fs.renameSync(tmp, file);
  };
  return {
    list: (mode) => read().filter((vendor) => !mode || vendor.mode === mode),
    get: (id) => read().find((vendor) => vendor.id === id) ?? null,
    save(input) {
      const vendors = read();
      const existing = input.id ? vendors.find((vendor) => vendor.id === input.id) : null;
      if (input.id && !existing) throw new Error('No such vendor.');
      const saved = clean(input, existing ?? {});
      if (!existing) saved.id = `${slug(saved.name)}-${crypto.randomBytes(3).toString('hex')}`;
      write(existing ? vendors.map((vendor) => (vendor.id === saved.id ? saved : vendor)) : [...vendors, saved]);
      return saved;
    },
    /** What was learnt of a website's search on its first search, kept for the next. */
    learnt(id, patch) {
      const vendors = read();
      write(vendors.map((vendor) => (vendor.id === id ? {...vendor, search: patch.search ?? vendor.search, product: patch.product ?? vendor.product} : vendor)));
    },
    remove(id) {
      write(read().filter((vendor) => vendor.id !== id));
      fs.rmSync(path.join(catalogues, `${id}.json`), {force: true});
    },
    /** A catalogue's rows, kept beside the list. */
    setCatalogue(id, catalogue) {
      fs.mkdirSync(catalogues, {recursive: true});
      fs.writeFileSync(path.join(catalogues, `${id}.json`), JSON.stringify(catalogue.rows));
      const vendors = read();
      write(vendors.map((vendor) => (vendor.id === id ? {...vendor, kind: 'catalogue', catalogue: {format: catalogue.format, file: catalogue.file, rows: catalogue.rows.length, importedAt: new Date().toISOString(), columns: catalogue.columns ?? null, warnings: catalogue.warnings ?? []}} : vendor)));
    },
    catalogueRows(id) {
      try {
        return JSON.parse(fs.readFileSync(path.join(catalogues, `${id}.json`), 'utf8'));
      } catch {
        return [];
      }
    },
  };
}

module.exports = {createVendorStore, PRESETS, FIRST_PRESETS};
