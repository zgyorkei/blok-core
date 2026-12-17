/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Finding one exact model at every preferred vendor and comparing what they
 * offer. The vendors are searched side by side (the collector keeps one page
 * at a time per site): a website through its search (learnt on its first
 * search when only its home page is known), its result links ranked against
 * the model and the best few pages read for their price, stock and identity;
 * a catalogue on this computer. Each offer is marked exact, variant or similar
 * (match.cjs), priced net and gross, and the offers are grouped into products
 * for the comparison. Shared by the app and the MCP server.
 */

'use strict';

const {classify, rankLinks, netAndGross, compare, readQuery, RANK} = require('./match.cjs');

/** Product pages read per website vendor, at most. */
const READS = 3;
/** Catalogue rows offered per catalogue vendor, at most. */
const ROWS = 8;

/** A name taken from a page's title, without the shop's own at its end: "… akkumulátorokkal - eMAG.hu". */
function withoutShop(name, vendor) {
  const text = String(name || '').trim();
  const tail = /\s+[-|–—:]\s+([^-|–—:]{2,40})$/.exec(text);
  if (!tail) return text;
  const shop = tail[1].toLowerCase();
  const own = [vendor.name, vendor.url ? new URL(vendor.url).host.replace(/^www\./, '') : ''].filter(Boolean).map((s) => s.toLowerCase());
  return own.some((s) => shop.includes(s) || s.includes(shop)) || /\.(hu|com|de|at|sk|ro|eu|net)$/.test(shop) ? text.slice(0, tail.index).trim() : text;
}

function offerFrom(vendor, listing, matched) {
  // A page's price is {amount, currency}; a catalogue row's a number, its currency beside it.
  const amount = typeof listing.price === 'number' ? listing.price : listing.price?.amount;
  const currency = (typeof listing.price === 'number' ? listing.currency : listing.price?.currency) || vendor.currency || null;
  const price = amount > 0 ? {amount, currency} : null;
  // A catalogue row says net or gross itself where its column does; else the vendor's own setting stands.
  const vatVendor = listing.includesVat === true || listing.includesVat === false ? {...vendor, pricesIncludeVat: listing.includesVat} : vendor;
  return {
    vendorId: vendor.id,
    vendor: vendor.name,
    source: vendor.kind,
    url: listing.url || null,
    name: withoutShop(listing.name, vendor),
    brand: listing.identity?.brand ?? listing.brand ?? null,
    mpn: listing.identity?.mpn ?? listing.mpn ?? null,
    gtin: listing.identity?.gtin ?? listing.gtin ?? null,
    sku: listing.identity?.sku ?? listing.sku ?? null,
    availability: listing.identity?.availability ?? null,
    price,
    ...netAndGross(price, vatVendor),
    pricesIncludeVat: vatVendor.pricesIncludeVat !== false,
    match: matched.match,
    why: matched.why,
    imageUrl: listing.imageUrl ?? null,
    dimensions: listing.dimensions ?? null,
    check: Boolean(listing.check),
    collected: listing.collected ?? null,
  };
}

/** One catalogue's rows that match, best first. */
function searchCatalogue(vendor, rows, query) {
  return rows
    .map((row) => ({row, matched: classify({name: `${row.name} ${row.mpn ?? ''}`, identity: {brand: row.brand, mpn: row.mpn, sku: row.sku, gtin: row.gtin}}, query)}))
    .filter((entry) => entry.matched.match !== 'none')
    .sort((a, b) => RANK[b.matched.match] - RANK[a.matched.match])
    .slice(0, ROWS)
    .map(({row, matched}) => offerFrom(vendor, row, matched));
}

/**
 * One website's offers: its result links, the best of them read.
 * `deps` carries the collector: searchResults, learnSearch, fetchItem, and the store to keep what was learnt.
 */
async function searchWebsite(vendor, query, deps, progress) {
  let {search, product} = vendor;
  let links = [];
  if (!search || !product) {
    progress('learning', `Learning ${vendor.name}'s search from its home page`);
    const learnt = await deps.learnSearch(vendor.url, query);
    search = search || learnt.search;
    product = product || learnt.product;
    if (learnt.search || learnt.product) deps.learnt(vendor.id, {search: learnt.search, product: learnt.product});
    links = learnt.links;
    if (!product) throw new Error(`Could not tell ${vendor.name}'s product pages from its other links.`);
  }
  if (!links.length) {
    if (!search) throw new Error(`${vendor.name}'s search results could not be found.`);
    progress('searching', `Searching ${vendor.name}`);
    links = await deps.searchResults(search.replace('{words}', encodeURIComponent(query)), product);
    // Many shops' search finds a part number alone where the words beside it found nothing.
    const codes = readQuery(query).codes;
    if (!links.length && codes.length && codes.join(' ') !== query) {
      progress('searching', `Searching ${vendor.name} for ${codes.join(' ')} alone`);
      links = await deps.searchResults(search.replace('{words}', encodeURIComponent(codes.join(' '))), product);
    }
  }
  const chosen = rankLinks(links, query, deps.reads ?? READS);
  const offers = [];
  for (const link of chosen) {
    if (deps.stopped?.()) break;
    progress('reading', `Reading ${link.text.slice(0, 80)}`);
    const collected = await deps.fetchItem(link.url).catch(() => null);
    if (!collected) continue;
    const listing = {...collected, name: collected.name || link.text, url: collected.finalUrl || collected.url || link.url, collected};
    const matched = classify(listing, query);
    if (matched.match !== 'none') offers.push(offerFrom(vendor, listing, matched));
  }
  return {links: links.length, offers};
}

/**
 * Every vendor's offers for a model, and the comparison. `deps`: the collector
 * (searchResults, learnSearch, fetchItem), learnt(id, patch), catalogueRows(id),
 * stopped(), and onProgress({vendorId, state, message}).
 */
async function findProduct(query, vendors, deps, basis = 'net') {
  const words = String(query || '').trim();
  if (!words) throw new Error('Type the model to look for.');
  const perVendor = await Promise.all(
    vendors.map(async (vendor) => {
      const progress = (state, message) => deps.onProgress?.({vendorId: vendor.id, vendor: vendor.name, state, message});
      try {
        if (vendor.kind === 'catalogue') {
          const offers = searchCatalogue(vendor, deps.catalogueRows(vendor.id), words);
          progress('done', `${offers.length} in the catalogue`);
          return {id: vendor.id, name: vendor.name, kind: vendor.kind, status: 'done', error: null, looked: deps.catalogueRows(vendor.id).length, offers};
        }
        // Never searched (DIEGO: its robots.txt forbids its search pages; RS Bútor: its search has no address): its
        // products are added by their link.
        if (vendor.linkOnly) {
          const note = `${vendor.name} is not searched: ${vendor.linkOnly}. Add its products by pasting their link.`;
          progress('link-only', note);
          return {id: vendor.id, name: vendor.name, kind: vendor.kind, status: 'link-only', error: null, note, looked: 0, offers: []};
        }
        const {links, offers} = await searchWebsite(vendor, words, deps, progress);
        progress('done', `${offers.length} offer(s) from ${links} result(s)`);
        return {id: vendor.id, name: vendor.name, kind: vendor.kind, status: 'done', error: null, looked: links, offers};
      } catch (error) {
        const message = error instanceof Error ? error.message.split('\n')[0] : String(error);
        progress('failed', message);
        return {id: vendor.id, name: vendor.name, kind: vendor.kind, status: 'failed', error: message, looked: 0, offers: []};
      }
    }),
  );
  const offers = perVendor.flatMap((entry) => entry.offers);
  return {query: words, basis, searchedAt: new Date().toISOString(), vendors: perVendor, products: compare(offers, words, basis)};
}

module.exports = {findProduct, searchCatalogue, offerFrom};
