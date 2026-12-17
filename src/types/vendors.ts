/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Preferred vendors and what they offer of one exact model (electron/vendors/):
 * the vendors kept app-wide, which of them a project searches, each vendor's
 * offers, and the comparison of them.
 */

import type {CollectedProduct, ItemMode} from './items';

/** A vendor: a website searched live, or a catalogue imported and searched on this computer. */
export interface Vendor {
  id: string;
  name: string;
  kind: 'website' | 'catalogue';
  mode: ItemMode;
  /** Its website; for a catalogue, where it is from, if anywhere. */
  url: string | null;
  /** Its search results' address, the words marked {words}; learnt on its first search when not known. */
  search: string | null;
  /** The pattern its product pages' paths follow, learnt with the search. */
  product: string | null;
  country: string;
  currency: string;
  /** Whether the prices it shows include VAT; a catalogue row that says net or gross says so itself. */
  pricesIncludeVat: boolean;
  vatRate: number;
  /** One of the shops the app already knows. */
  preset?: boolean;
  /**
   * Never searched, and why (DIEGO: its robots.txt forbids its search pages; RS Bútor: its search and lists are drawn by
   * script, with no address of their own); its products are added by their link.
   */
  linkOnly?: string | null;
  catalogue: {format: 'csv' | 'xlsx' | 'bmecat' | 'pdf'; file: string; rows: number; importedAt: string; columns: Record<string, string> | null; warnings: string[]} | null;
}

export type VendorInput = Partial<Pick<Vendor, 'id' | 'name' | 'kind' | 'mode' | 'url' | 'search' | 'product' | 'country' | 'currency' | 'pricesIncludeVat' | 'vatRate'>>;

/** A catalogue's row as imported. */
export interface CatalogueRow {
  name: string;
  mpn: string | null;
  sku: string | null;
  brand: string | null;
  gtin: string | null;
  price: number | null;
  currency: string | null;
  includesVat: boolean | null;
  url: string | null;
  imageUrl: string | null;
  unit: string | null;
  classification?: string | null;
  /** From a PDF: its page, and that it is to be checked. */
  page?: number;
  check?: boolean;
}

/** How well an offer is the model asked for. */
export type OfferMatch = 'exact' | 'variant' | 'similar';

/** Which price the comparison ranks by; both are always shown. */
export type PriceBasis = 'net' | 'gross';

/** One vendor's listing of a product, priced net and gross. */
export interface Offer {
  vendorId: string;
  vendor: string;
  source: 'website' | 'catalogue';
  url: string | null;
  name: string;
  brand: string | null;
  mpn: string | null;
  gtin: string | null;
  sku: string | null;
  availability: 'in_stock' | 'out_of_stock' | 'preorder' | 'unknown' | null;
  price: {amount: number; currency: string | null} | null;
  net: number | null;
  gross: number | null;
  pricesIncludeVat: boolean;
  match: OfferMatch;
  why: string;
  imageUrl: string | null;
  dimensions: Record<string, number> | null;
  /** Read from a PDF laid out for reading: worth a look before relying on it. */
  check: boolean;
  /** The vendor's page as the search read it, without its photo; null for a catalogue's row. */
  collected?: CollectedProduct | null;
}

/** One product as several vendors offer it, its offers cheapest first. */
export interface ComparedProduct {
  key: string;
  name: string;
  brand: string | null;
  mpn: string | null;
  match: OfferMatch;
  offers: Offer[];
  vendors: number;
  cheapest: {vendorId: string; url: string | null; value: number; currency: string | null} | null;
  spread: {low: number; high: number; currency: string | null} | null;
}

export interface VendorResult {
  id: string;
  name: string;
  kind: 'website' | 'catalogue';
  /** link-only: not searched (Vendor.linkOnly), its products added by their link; `note` says so. */
  status: 'done' | 'failed' | 'link-only';
  error: string | null;
  note?: string;
  /** Results or rows looked through. */
  looked: number;
  offers: Offer[];
}

export interface FindResult {
  query: string;
  basis: PriceBasis;
  searchedAt: string;
  vendors: VendorResult[];
  products: ComparedProduct[];
}

export interface FindProgress {
  vendorId: string;
  vendor: string;
  state: 'learning' | 'searching' | 'reading' | 'done' | 'failed' | 'link-only';
  message: string;
}

/** Which vendors a project searches: all of its kind's (null), or these; and the price it ranks by. */
export interface VendorChoice {
  ids: string[] | null;
  basis: PriceBasis;
}

/**
 * What an item was chosen from: the model looked for, when, the offer taken
 * and the others, so the comparison can be seen again and checked later.
 */
export interface ItemSourcing {
  query: string;
  searchedAt: string;
  basis: PriceBasis;
  chosen: OfferSummary;
  others: OfferSummary[];
}

/** An offer as an item keeps it. */
export type OfferSummary = Pick<Offer, 'vendorId' | 'vendor' | 'url' | 'name' | 'brand' | 'mpn' | 'gtin' | 'availability' | 'net' | 'gross' | 'match'> & {currency: string | null};

export interface VendorsBridge {
  list: (mode?: ItemMode) => Promise<Vendor[]>;
  save: (input: VendorInput) => Promise<Vendor>;
  remove: (id: string) => Promise<void>;
  importCatalogue: (id: string) => Promise<{vendor: Vendor; rows: number; warnings: string[]; sample: CatalogueRow[]} | null>;
  catalogueSample: (id: string) => Promise<CatalogueRow[]>;
}

export interface ProductsBridge {
  find: (request: {query: string; mode: ItemMode; vendorIds: string[] | null; basis: PriceBasis}) => Promise<FindResult>;
  stop: () => Promise<void>;
  onProgress: (listener: (progress: FindProgress) => void) => () => void;
}
