/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * How well a vendor's listing matches the exact model asked for, and the
 * comparison of the offers found. Products are matched as industrial catalogues
 * match them: on the brand and the manufacturer's part number (MPN), the barcode
 * (GTIN) where both have one, and only then on the name. A part number is read
 * the way vendors write it: "DHP 485 Z", "dhp485z" and "DHP-485Z" are one code.
 *
 *   exact    the code asked for, and the brand where both say one
 *   variant  the same base model in another version: a kit for a bare tool
 *            ("DHP485RTJ" for "DHP485Z"), another pack size
 *   similar  the brand, or most of the words, without the code
 *
 * Shared by the app (electron/vendors/search.cjs), its tests and the MCP server.
 */

'use strict';

const RANK = {exact: 3, variant: 2, similar: 1, none: 0};

/** A code as one string: upper case, letters and digits only. */
const code = (text) => String(text || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Words, lower case, accents off. */
const words = (text) =>
  String(text || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

/** A token that looks like a part number: letters and digits together, or four digits or more. */
const looksLikeCode = (token) => (/\d/.test(token) && /[a-z]/i.test(token)) || /^\d{4,}$/.test(token);

/**
 * What was asked for, in parts: the codes in it ("DHP485Z"), the words beside
 * them ("makita"), and the codes as written across spaces ("GA 11" is "GA11").
 */
function readQuery(query) {
  const tokens = String(query || '').trim().split(/\s+/).filter(Boolean);
  const codes = new Set(codesIn(tokens.join(' ')));
  const plain = [];
  for (const token of tokens) if (!looksLikeCode(token)) plain.push(...words(token));
  const keep = [...codes].filter((c) => /\d/.test(c) && c.length >= 3);
  return {codes: keep, words: [...new Set(plain.filter((w) => !keep.includes(code(w))))]};
}

/** A model's base: its code up to its last digit, "DHP485Z" -> "DHP485". */
const base = (c) => c.replace(/[A-Z]+$/, '');

/**
 * Every code a text holds, as one string each: a token that looks like one, and
 * a code written in parts ("GA 11", "DHP 485 Z", "GSB 183-Li"), joined from
 * short pieces of five characters or fewer, never starting with a word.
 */
function codesIn(text) {
  const tokens = String(text || '').split(/[\s,;/()[\]]+/).filter(Boolean);
  const found = new Set();
  for (let i = 0; i < tokens.length; i++) {
    const single = code(tokens[i]);
    if (looksLikeCode(tokens[i]) && single.length >= 3 && single.length <= 20) found.add(single);
    for (let n = 2; n <= 3 && i + n <= tokens.length; n++) {
      const pieces = tokens.slice(i, i + n).map(code);
      if (pieces.some((piece) => !piece || piece.length > 5) || /^[A-Z]{4,}$/.test(pieces[0])) continue;
      const joined = pieces.join('');
      if (/\d/.test(joined) && /[A-Z]/.test(joined) && joined.length >= 3) found.add(joined);
    }
  }
  return found;
}

/**
 * An MPN a vendor gives that is no maker's part number: its own article number
 * in the MPN's place (Praktiker's "431775" for a Bosch drill), a number with no
 * letters, equal to its SKU.
 */
function trustedMpn(identity) {
  const mpn = code(identity?.mpn);
  if (!mpn) return null;
  if (identity.sku && mpn === code(identity.sku) && /^\d+$/.test(mpn)) return null;
  return mpn;
}

/**
 * How a listing matches what was asked for, from its name and, once read, its
 * identity: exact, variant, similar or none, and why.
 */
function classify(listing, query) {
  const asked = typeof query === 'string' ? readQuery(query) : query;
  const identity = listing.identity || {};
  const mpn = trustedMpn(identity);
  const inName = codesIn(listing.name);
  const theirs = new Set([...inName, ...(mpn ? [mpn] : [])]);
  const brand = words(identity.brand || '');
  const nameWords = new Set(words(listing.name));
  const brandSaid = asked.words.length > 0 && asked.words.some((w) => nameWords.has(w) || brand.includes(w));
  const brandContradicts = brand.length > 0 && asked.words.length > 0 && !asked.words.some((w) => brand.includes(w) || nameWords.has(w));

  if (asked.codes.length) {
    const hit = asked.codes.find((c) => theirs.has(c));
    // The code in its name, but its own part number another one: a set or a bundle with the model in it.
    if (hit && !brandContradicts && mpn && !mpn.startsWith(hit) && base(mpn) !== base(hit)) return {match: 'variant', why: `${hit} in its name, but sold as part number ${identity.mpn}`};
    if (hit && !brandContradicts) return {match: 'exact', why: mpn === hit ? `part number ${identity.mpn}` : `${hit} in its name`};
    const sameBase = asked.codes.find((c) => base(c).length >= 3 && [...theirs].some((t) => t !== c && base(t) === base(c)));
    if (sameBase && !brandContradicts) {
      const other = [...theirs].find((t) => t !== sameBase && base(t) === base(sameBase));
      return {match: 'variant', why: `${other}, another version of ${base(sameBase)}`};
    }
  }
  const wanted = asked.words.length;
  const shared = asked.words.filter((w) => nameWords.has(w) || brand.includes(w)).length;
  if (brandSaid || (wanted && shared / wanted >= 0.6)) return {match: 'similar', why: brandSaid ? 'the brand, not the model' : 'most of the words'};
  return {match: 'none', why: 'neither the model nor the brand'};
}

/** The links worth reading, best first: what their text already says of the match, in the vendor's own order beside that. */
function rankLinks(links, query, count) {
  const asked = readQuery(query);
  return links
    .map((link, index) => ({link, index, ...classify({name: link.text}, asked)}))
    .filter((entry) => entry.match !== 'none')
    .sort((a, b) => RANK[b.match] - RANK[a.match] || a.index - b.index)
    .slice(0, count)
    .map((entry) => entry.link);
}

/** A price as net and gross, from what the vendor shows and whether it includes VAT. */
function netAndGross(price, vendor) {
  if (!price || !Number.isFinite(price.amount) || price.amount <= 0) return {net: null, gross: null};
  const rate = Number.isFinite(vendor?.vatRate) ? vendor.vatRate : 0.27;
  const round = (v) => Math.round(v * 100) / 100;
  return vendor?.pricesIncludeVat === false
    ? {net: round(price.amount), gross: round(price.amount * (1 + rate))}
    : {net: round(price.amount / (1 + rate)), gross: round(price.amount)};
}

/**
 * What can make two offers one product, any of them shared: the barcode; the
 * part number (under the brand, where both say one); for an offer with no part
 * number of its own, the code its name matched; else its name.
 */
function productKeys(offer, asked) {
  const keys = [];
  if (offer.gtin) keys.push(`gtin:${offer.gtin}`);
  const mpn = trustedMpn(offer);
  if (mpn) keys.push(`mpn:${mpn}`);
  else {
    const hit = asked.codes.find((c) => codesIn(offer.name).has(c));
    if (hit) keys.push(`mpn:${hit}`);
  }
  if (!keys.length) keys.push(`name:${words(offer.name).slice(0, 6).join(' ')}`);
  return keys;
}

/** Brands that are not the same: both said, and neither's words in the other's. */
const otherBrand = (a, b) => {
  const x = words(a || '');
  const y = words(b || '');
  return x.length > 0 && y.length > 0 && !x.some((w) => y.includes(w));
};

/**
 * The comparison: the offers grouped into products, the best matches first,
 * each product's offers cheapest first on the basis asked for (net or gross),
 * the cheapest marked; prices in another currency than the first are listed,
 * not ranked against it.
 */
function compare(offers, query, basis = 'net') {
  const asked = readQuery(query);
  // Offers joined into one product by any key they share, barcode to part number, as long as their brands agree.
  const groups = [];
  const byKey = new Map();
  for (const offer of offers) {
    if (offer.match === 'none') continue;
    const keys = productKeys(offer, asked);
    const found = [...new Set(keys.map((key) => byKey.get(key)).filter((group) => group && !otherBrand(group.brand, offer.brand)))];
    let group = found[0];
    if (!group) {
      group = {key: keys[0], keys: new Set(), name: offer.name, brand: offer.brand || null, mpn: trustedMpn(offer) ? offer.mpn : null, match: offer.match, offers: []};
      groups.push(group);
    }
    // Two products this offer bridges become one.
    for (const other of found.slice(1)) {
      group.offers.push(...other.offers);
      for (const key of other.keys) group.keys.add(key);
      if (RANK[other.match] > RANK[group.match]) group.match = other.match;
      groups.splice(groups.indexOf(other), 1);
    }
    group.offers.push(offer);
    for (const key of keys) group.keys.add(key);
    for (const key of group.keys) byKey.set(key, group);
    if (RANK[offer.match] > RANK[group.match]) group.match = offer.match;
    group.brand = group.brand || offer.brand || null;
    group.mpn = group.mpn || (trustedMpn(offer) ? offer.mpn : null);
  }
  const value = (offer) => (basis === 'gross' ? offer.gross : offer.net);
  const list = groups.map((entry) => {
    const group = {...entry};
    delete group.keys;
    group.offers.sort((a, b) => (value(a) ?? Infinity) - (value(b) ?? Infinity));
    const priced = group.offers.filter((offer) => value(offer) !== null);
    const currency = priced[0]?.price?.currency ?? null;
    const comparable = priced.filter((offer) => offer.price?.currency === currency);
    const cheapest = comparable[0] ?? null;
    return {
      ...group,
      vendors: new Set(group.offers.map((offer) => offer.vendorId)).size,
      cheapest: cheapest ? {vendorId: cheapest.vendorId, url: cheapest.url, value: value(cheapest), currency} : null,
      spread: comparable.length > 1 ? {low: value(comparable[0]), high: value(comparable[comparable.length - 1]), currency} : null,
    };
  });
  return list.sort((a, b) => RANK[b.match] - RANK[a.match] || b.vendors - a.vendors || (a.cheapest?.value ?? Infinity) - (b.cheapest?.value ?? Infinity));
}

module.exports = {readQuery, classify, rankLinks, netAndGross, compare, codesIn, trustedMpn, code, words, RANK};
