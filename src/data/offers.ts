/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Vendors' offers of a product as the app keeps and shows them: an offer made
 * an item (as if its page had been collected), the comparison an item keeps of
 * what it was chosen from, and net and gross prices written out.
 */

import {CollectedProduct} from '../types/items';
import {ComparedProduct, FindResult, ItemSourcing, Offer, OfferSummary, PriceBasis} from '../types/vendors';

/** A price as it is written here: "43 070 Ft", "8 450,00 €". */
export function money(value: number | null | undefined, currency: string | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const whole = !currency || currency === 'HUF';
  try {
    if (currency) return new Intl.NumberFormat('hu-HU', {style: 'currency', currency, maximumFractionDigits: whole ? 0 : 2, minimumFractionDigits: whole ? 0 : 2}).format(value);
  } catch {
    /* a code Intl does not know */
  }
  return `${new Intl.NumberFormat('hu-HU', {maximumFractionDigits: 2}).format(value)}${currency ? ` ${currency}` : ''}`;
}

export function summaryOf(offer: Offer): OfferSummary {
  return {
    vendorId: offer.vendorId,
    vendor: offer.vendor,
    url: offer.url,
    name: offer.name,
    brand: offer.brand,
    mpn: offer.mpn,
    gtin: offer.gtin,
    availability: offer.availability,
    net: offer.net,
    gross: offer.gross,
    currency: offer.price?.currency ?? null,
    match: offer.match,
  };
}

/** What an item found through the vendors keeps: the offer taken, and the others of the same product, then the rest of the exact matches. */
export function sourcingFrom(result: FindResult, chosen: Offer): ItemSourcing {
  const product = result.products.find((entry) => entry.offers.includes(chosen));
  const same = product ? product.offers.filter((offer) => offer !== chosen) : [];
  const exact = result.products.filter((entry) => entry !== product && entry.match === 'exact').flatMap((entry) => entry.offers);
  return {
    query: result.query,
    searchedAt: result.searchedAt,
    basis: result.basis,
    chosen: summaryOf(chosen),
    others: [...same, ...exact].slice(0, 20).map(summaryOf),
  };
}

/** An offer as the collector would have read its page: for one from a catalogue, which has no page, and for one whose page cannot be read again. */
export function collectedFromOffer(offer: Offer): CollectedProduct {
  if (offer.collected) return offer.collected;
  const dimensions = offer.dimensions ?? {};
  return {
    url: offer.url ?? '',
    finalUrl: offer.url ?? '',
    name: [offer.brand && !offer.name.toLowerCase().includes(offer.brand.toLowerCase()) ? offer.brand : null, offer.name, offer.mpn && !offer.name.includes(offer.mpn) ? offer.mpn : null].filter(Boolean).join(' '),
    price: offer.price,
    dimensions: {
      ...(typeof dimensions.width === 'number' ? {width: dimensions.width} : {}),
      ...(typeof dimensions.depth === 'number' ? {depth: dimensions.depth} : {}),
      ...(typeof dimensions.height === 'number' ? {height: dimensions.height} : {}),
    },
    dimensionEvidence: {},
    dimensionConfidence: 'none',
    imageUrl: offer.imageUrl,
    imageFile: null,
    description: null,
    identity: {brand: offer.brand, mpn: offer.mpn, gtin: offer.gtin, sku: offer.sku, availability: offer.availability},
    sources: {price: offer.source === 'catalogue' ? `catalogue: ${offer.vendor}` : 'vendor search'},
    collectedAt: new Date().toISOString(),
    browserChannel: null,
  };
}

/** The price an offer is compared by. */
export const priceOn = (offer: Pick<OfferSummary, 'net' | 'gross'>, basis: PriceBasis) => (basis === 'gross' ? offer.gross : offer.net);

/**
 * The comparison ranked on the other price: each product's offers cheapest
 * first on it, its cheapest and spread among those in the first currency
 * priced, the products best match first, then most vendors, then cheapest.
 */
export function rankOn(products: ComparedProduct[], basis: PriceBasis): ComparedProduct[] {
  const rank = {exact: 3, variant: 2, similar: 1};
  return products
    .map((product) => {
      const offers = [...product.offers].sort((a, b) => (priceOn(a, basis) ?? Infinity) - (priceOn(b, basis) ?? Infinity));
      const priced = offers.filter((offer) => priceOn(offer, basis) !== null);
      const currency = priced[0]?.price?.currency ?? null;
      const comparable = priced.filter((offer) => offer.price?.currency === currency);
      const cheapest = comparable[0];
      return {
        ...product,
        offers,
        cheapest: cheapest ? {vendorId: cheapest.vendorId, url: cheapest.url, value: priceOn(cheapest, basis)!, currency} : null,
        spread: comparable.length > 1 ? {low: priceOn(comparable[0], basis)!, high: priceOn(comparable[comparable.length - 1], basis)!, currency} : null,
      };
    })
    .sort((a, b) => rank[b.match] - rank[a.match] || b.vendors - a.vendors || (a.cheapest?.value ?? Infinity) - (b.cheapest?.value ?? Infinity));
}

export const MATCH_LABEL: Record<Offer['match'], string> = {
  exact: 'Exact model',
  variant: 'Another version',
  similar: 'Similar',
};

export const AVAILABILITY_LABEL: Record<NonNullable<Offer['availability']>, string> = {
  in_stock: 'In stock',
  out_of_stock: 'Out of stock',
  preorder: 'To order',
  unknown: 'Stock not said',
};
