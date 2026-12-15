/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Hungarian shops that sell pots, planters and saucers online, for the pot
 * finder (potFinder.ts) to search beside the shop a pot came from: each with
 * where its search results are and what its product pages' addresses look
 * like, as their own sites had them in October 2026. A shop that changes its
 * site needs its entry changed here; one that is not listed is still searched
 * when a pot came from it, through its own search box.
 *
 * `usual` shops are searched unless left out in the finder; the marketplaces,
 * whose many sellers give many near-identical listings and seldom a height,
 * only when asked for.
 */

export interface Shop {
  id: string;
  name: string;
  /** Its own address, which a pot's product link is matched against. */
  host: string;
  /** Its search results for some words: `{words}` is where they go, encoded. */
  search: string;
  /** What one of its product pages' paths looks like. */
  product: RegExp;
  /** Searched by default. */
  usual: boolean;
  /** What it is, for the finder to say. */
  kind: string;
  /** It sells live plants too, so a plant's price is looked for there (plantPrice.ts). */
  plants: boolean;
}

export const SHOPS: Shop[] = [
  {id: 'obi', name: 'OBI', host: 'www.obi.hu', search: 'https://www.obi.hu/search/{words}/', product: /^\/[^/]+\/[^/]+\/p\/\d+\/?$/, usual: true, kind: 'DIY and garden', plants: true},
  {
    id: 'praktiker',
    name: 'Praktiker',
    host: 'www.praktiker.hu',
    search: 'https://www.praktiker.hu/search/{words}',
    product: /^\/(?:[^/]+\/)+[^/]+\/p\/\d+\/?$/,
    usual: true,
    kind: 'DIY and garden',
    plants: true,
  },
  {
    id: 'bauhaus',
    name: 'BAUHAUS',
    host: 'www.bauhaus.hu',
    search: 'https://www.bauhaus.hu/prefixbox/search?q={words}',
    product: /^\/[^/]+\/[^/]+\/\d+\.html$/,
    usual: true,
    kind: 'DIY and garden',
    plants: true,
  },
  {
    id: 'lelkeskertes',
    name: 'Lelkes Kertes',
    host: 'lelkeskertes.hu',
    search: 'https://lelkeskertes.hu/shop_search.php?search={words}',
    product: /^\/[A-Za-z0-9][A-Za-z0-9-]{3,}\/?$/,
    usual: true,
    kind: 'garden shop',
    plants: false,
  },
  {
    id: 'profibarkacs',
    name: 'Profi Barkács',
    host: 'profibarkacs.hu',
    search: 'https://profibarkacs.hu/shop_search.php?search={words}',
    product: /^\/[a-z0-9][a-z0-9-]{3,}\/?$/,
    usual: true,
    kind: 'DIY and garden',
    plants: false,
  },
  {
    id: 'emag',
    name: 'eMAG',
    host: 'www.emag.hu',
    search: 'https://www.emag.hu/search/{words}',
    product: /^\/[^/]+\/pd\/[A-Z0-9]+\/?$/,
    usual: false,
    kind: 'marketplace',
    plants: true,
  },
  {
    id: 'pepita',
    name: 'Pepita',
    host: 'pepita.hu',
    search: 'https://pepita.hu/search?q={words}',
    product: /^\/[^/]+-c\d+\/[^/]+-p\d+\/?$/,
    usual: false,
    kind: 'marketplace',
    plants: true,
  },
];

/** The listed shop a product link is from, if any; "www." aside. */
export function shopOf(url: string): Shop | null {
  try {
    const host = new URL(url).host.replace(/^www\./, '');
    return SHOPS.find((shop) => shop.host.replace(/^www\./, '') === host) ?? null;
  } catch {
    return null;
  }
}

/** A shop's search results address for some words. */
export function searchAddress(shop: Shop, words: string): string {
  return shop.search.replace('{words}', encodeURIComponent(words));
}
