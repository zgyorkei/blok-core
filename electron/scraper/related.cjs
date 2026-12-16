/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Other products a shop offers beside one already in the plan: the other sizes
 * its own page links to, and what the shop's own search finds for some words.
 * Used to find a bigger pot for a plant (src/data/potFinder.ts). Only lists
 * the products, each with its link text; the collector reads each page after.
 *
 * Both go through the collector's own browser (browser.cjs), one page at a
 * time and spaced per host, as every other read does.
 */

'use strict';

const {withPage} = require('./browser.cjs');

/** How many products a list gives back, at most. */
const MAX_RESULTS = 40;

/**
 * What a product page's address looks like on this shop, as a pattern: the
 * page's own path with each number a number and each name any name, so
 * /terrakotta-cserepek/deroma-...-38-cm/p/1599307 matches any
 * /<category>/<name>/p/<id> there.
 */
function productPattern(url) {
  const segments = new URL(url).pathname.split('/').filter(Boolean);
  const parts = segments.map((segment) => (/^\d+$/.test(segment) ? '\\d+' : segment.length <= 2 ? segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : '[^/]+'));
  return new RegExp(`^/${parts.join('/')}/?$`);
}

/** The product's name in its address, without its size and what follows: "deroma-zylinder-bordato-viragcserep". */
function addressStem(url) {
  const segments = new URL(url).pathname.split('/').filter(Boolean);
  const name = segments.filter((segment) => /[a-z]/i.test(segment) && segment.length > 2).sort((a, b) => b.length - a.length)[0] ?? '';
  return name.replace(/-\d+([-_]?(cm|mm|l|liter|literes))?(-.*)?$/i, '');
}

/**
 * The product links on the page in front of `page`: same shop, a product
 * page's address (as `url`'s, or as `pattern` says), each once, with its text.
 */
function productLinks(page, url, mustContain, pattern = productPattern(url)) {
  const self = new URL(url).pathname.replace(/\/$/, '');
  return page.evaluate(
    ({source, origin, self, mustContain, max}) => {
      const pattern = new RegExp(source);
      const found = new Map();
      for (const anchor of document.querySelectorAll('a[href]')) {
        let target;
        try {
          target = new URL(anchor.href, location.href);
        } catch {
          continue;
        }
        const path = target.pathname.replace(/\/$/, '');
        if (target.origin !== origin || path === self || !pattern.test(target.pathname)) continue;
        if (mustContain && !path.includes(mustContain)) continue;
        const text = (anchor.textContent || anchor.getAttribute('title') || anchor.getAttribute('aria-label') || '')
          .replace(/\s+/g, ' ')
          .trim()
          // An article number some shops print against the name: "127787Műanyag virágcserép".
          .replace(/^\d{4,}(?=\p{L})/u, '');
        const href = `${target.origin}${target.pathname}`;
        // A product is often linked twice, by its picture and by its name: keep the one that says something.
        if (!found.has(href) || (found.get(href).length < text.length && text.length < 200)) found.set(href, text.slice(0, 200));
        if (found.size >= max) break;
      }
      return [...found].map(([href, text]) => ({url: href, text}));
    },
    {source: pattern.source, origin: new URL(url).origin, self, mustContain, max: MAX_RESULTS},
  );
}

/**
 * The other sizes of a product, as its page links to them: product links whose
 * address shares the product's own name, its size aside.
 *
 * @param {string} url a product page
 * @param {{userDataDir: string, headless?: boolean}} options
 * @returns {Promise<{url: string, text: string}[]>}
 */
function otherSizes(url, options) {
  const stem = addressStem(url);
  if (!stem) return Promise.resolve([]);
  // Scrolled through, as a product page is: the related sizes further down load as it scrolls.
  return withPage(url, (page) => productLinks(page, url, stem), {userDataDir: options.userDataDir, headless: options.headless === true});
}

/** Where a search box is, on most shops. */
const SEARCH_BOX = [
  'input[type="search"]',
  'input[name="q"]',
  'input[name="search"]',
  'input[name*="search" i]',
  'input[placeholder*="keres" i]',
  'input[placeholder*="search" i]',
  'input[aria-label*="keres" i]',
  'input[aria-label*="search" i]',
].join(', ');

/**
 * What the shop's own search finds for some words: from one of its product
 * pages, its search box is filled and sent, and the product links on the
 * results are listed, in the shop's own order.
 *
 * @param {string} url a product page on the shop
 * @param {string} query
 * @param {{userDataDir: string, headless?: boolean}} options
 * @returns {Promise<{url: string, text: string}[]>}
 */
/**
 * Where each shop's search results are, learnt from its first search: the
 * results page's address with the words in it marked, so the next search goes
 * there straight rather than through a product page and the search box.
 * "https://www.obi.hu/search/{words}/" on OBI's.
 */
const resultsAddress = new Map();

/** The results page's address with the words marked, if the words are in it as the shop wrote them. */
function learnResults(resultsUrl, words) {
  for (const written of [encodeURIComponent(words), encodeURIComponent(words).replace(/%20/g, '+'), words.replace(/ /g, '+')]) {
    if (resultsUrl.includes(written)) return resultsUrl.replace(written, '{words}');
  }
  return null;
}

/** Lets the results render, scrolling them in as they load further down. */
async function settleResults(page) {
  await page.waitForTimeout(2500);
  for (const fraction of [0.3, 0.6, 1]) {
    await page.evaluate((f) => window.scrollTo({top: document.body.scrollHeight * f}), fraction).catch(() => {});
    await page.waitForTimeout(500);
  }
  await page.waitForLoadState('networkidle', {timeout: 6000}).catch(() => {});
}

function searchShop(url, query, options) {
  const words = String(query || '').trim().slice(0, 120);
  if (!words) return Promise.resolve([]);
  const host = new URL(url).host;
  const browserOptions = {userDataDir: options.userDataDir, headless: options.headless === true, settle: false};
  const known = resultsAddress.get(host);
  if (known) {
    return withPage(
      known.replace('{words}', encodeURIComponent(words)),
      async (page) => {
        await settleResults(page);
        return productLinks(page, url, null);
      },
      browserOptions,
    );
  }
  return withPage(
    url,
    async (page) => {
      const box = page.locator(SEARCH_BOX).first();
      if (!(await box.count())) throw new Error(`No search box found on ${host}.`);
      await box.click({timeout: 5000}).catch(() => {});
      await box.fill(words);
      await Promise.all([page.waitForLoadState('domcontentloaded').catch(() => {}), box.press('Enter')]);
      await settleResults(page);
      const learnt = learnResults(page.url(), words);
      if (learnt && new URL(learnt.replace('{words}', 'x')).host === host) resultsAddress.set(host, learnt);
      return productLinks(page, url, null);
    },
    browserOptions,
  );
}

/**
 * The product links on a shop's search results, read at the address given:
 * for the shops blok-core/src/data/shops.ts lists, whose results and product pages are
 * known. `product` is the pattern a product page's path matches there.
 *
 * @param {string} resultsUrl
 * @param {string} product a regular expression's source
 * @param {{userDataDir: string, headless?: boolean}} options
 * @returns {Promise<{url: string, text: string}[]>}
 */
function searchResults(resultsUrl, product, options) {
  const pattern = new RegExp(String(product));
  return withPage(
    resultsUrl,
    async (page) => {
      await settleResults(page);
      const links = await productLinks(page, page.url(), null, pattern);
      // Said in the log: a results page with no products on it is often a check for robots, or the shop's "nothing found".
      if (!links.length) {
        const seen = await page.evaluate(() => ({title: document.title, links: document.querySelectorAll('a[href]').length})).catch(() => ({title: '?', links: 0}));
        console.log(`[collector] no product links at ${page.url()} (title "${seen.title.slice(0, 80)}", ${seen.links} links)`);
      }
      return links;
    },
    {userDataDir: options.userDataDir, headless: options.headless === true, settle: false},
  );
}

/**
 * A vendor's search, learnt from its home page alone: the search box filled
 * with some words and sent; where the results are (their address with the words
 * marked, `{words}`); and what a product page's address looks like there, as
 * the shape most of the result links share. Both are kept with the vendor, so
 * later searches go straight to the results.
 *
 * @param {string} homeUrl
 * @param {string} query
 * @param {{userDataDir: string, headless?: boolean}} options
 * @returns {Promise<{search: string | null, product: string | null, links: {url: string, text: string}[]}>}
 */
function learnSearch(homeUrl, query, options) {
  const words = String(query || '').trim().slice(0, 120);
  const host = new URL(homeUrl).host;
  return withPage(
    homeUrl,
    async (page) => {
      const box = page.locator(SEARCH_BOX).first();
      if (!(await box.count())) throw new Error(`No search box found on ${host}.`);
      await box.click({timeout: 5000}).catch(() => {});
      await box.fill(words, {timeout: 15000});
      await Promise.all([page.waitForLoadState('domcontentloaded').catch(() => {}), box.press('Enter')]);
      await settleResults(page);
      const search = learnResults(page.url(), words);
      // Every same-site link with a name to it, grouped by the shape of its address; the biggest group of
      // deeper addresses is the products.
      const anchors = await page.evaluate((origin) => {
        const out = [];
        for (const anchor of document.querySelectorAll('a[href]')) {
          let target;
          try {
            target = new URL(anchor.href, location.href);
          } catch {
            continue;
          }
          const text = (anchor.textContent || anchor.getAttribute('title') || '').replace(/\s+/g, ' ').trim();
          if (target.origin === origin && text.length >= 8 && text.length <= 200) out.push({url: `${target.origin}${target.pathname}`, text});
        }
        return out;
      }, new URL(page.url()).origin);
      const shapes = new Map();
      for (const anchor of anchors) {
        const segments = new URL(anchor.url).pathname.split('/').filter(Boolean);
        if (segments.length === 0 || !segments.some((s) => s.length > 12 || /\d{3,}/.test(s))) continue;
        const shape = productPattern(anchor.url).source;
        const group = shapes.get(shape) ?? [];
        if (!group.some((entry) => entry.url === anchor.url)) group.push(anchor);
        shapes.set(shape, group);
      }
      const [best] = [...shapes.entries()].sort((a, b) => b[1].length - a[1].length);
      return {search: search && new URL(search.replace('{words}', 'x')).host === host ? search : null, product: best && best[1].length >= 2 ? best[0] : null, links: best ? best[1].slice(0, MAX_RESULTS) : []};
    },
    {userDataDir: options.userDataDir, headless: options.headless === true, settle: false},
  );
}

module.exports = {otherSizes, searchShop, searchResults, learnSearch, productPattern, addressStem};
