/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * A shop's sizes, learnt once (shop-teacher/measure): where a product page
 * gives the piece's overall width, depth and height, as a recipe of CSS
 * selectors an AI writes from one of its pages and that is tested on it.
 * From then on the shop's pages are read with the recipe alone, no AI.
 *
 * Used only where the collector's own reading found no size it trusts: no
 * structured size, nothing in the specification or the text. The recipes are
 * kept per shop in the app's data folder (shop-recipes/measure.json). Teaching
 * asks Claude through Claude Code's own sign-in first (ai/claudeCode.cjs),
 * then Gemini, which needs its key and Google's own endpoint; with neither,
 * or without the optional shop-teacher package, nothing changes.
 */

'use strict';

const {mkdirSync, readFileSync, writeFileSync} = require('node:fs');
const path = require('node:path');

let measure = null;
let gemini = null;
let teacher = null;
try {
  measure = require('shop-teacher/measure');
  gemini = require('shop-teacher/gemini');
  teacher = require('shop-teacher');
} catch {
  measure = null;
}

/**
 * Recipes the app comes with, for a shop whose pages are known (BLOK.STORES.HU-FURNITURE.MAKE): used until the
 * shop has one of its own in the store, so no AI is asked for it. DIEGO gives its size in one row of its
 * Tulajdonságok table ("Méret / Kiszerelés: 54 x 46 x 80 cm/doboz"); shops.cjs reads the same row first. RS Bútor
 * gives it in the first column under its line, "Méretek", one named measure a row ("Szélesség: 160 cm"); shops.cjs
 * reads the same rows first, and its "Méret:" line, which is written wide × high × deep, is left to it.
 */
const BUNDLED = {
  'diego.hu': {recipe: {version: 1, unit: 'cm', sizeSelector: '#product-attribute-specs-table td[data-th="Méret / Kiszerelés"]'}, bundled: true},
  'rs.hu': {recipe: {version: 1, unit: 'cm', sizeSelector: '.grid-2-2 > div:first-child > .heavy + div'}, bundled: true},
};

/** A recipe that has failed this many pages in a row is learnt again. */
const MAX_MISSES = 2;

function readStore(file) {
  try {
    const data = JSON.parse(readFileSync(file, 'utf8'));
    return data && typeof data.shops === 'object' ? data : {version: 1, shops: {}};
  } catch {
    return {version: 1, shops: {}};
  }
}

function writeStore(file, store) {
  mkdirSync(path.dirname(file), {recursive: true});
  writeFileSync(file, JSON.stringify(store, null, 2));
}

/** The sizes a reading has, as the collector keeps them: metres, each with the text it came from. */
function fromReading(reading) {
  const dimensions = {};
  const evidence = {};
  for (const axis of ['width', 'depth', 'height']) {
    if (reading[axis] === null || reading[axis] === undefined) continue;
    dimensions[axis] = reading[axis];
    evidence[axis] = `shop recipe: ${(reading.evidence?.[axis] || reading.texts[0] || '').slice(0, 120)}`;
  }
  return Object.keys(dimensions).length >= 2 ? {dimensions, evidence} : null;
}

/** Whether a collected product's size needs a shop's recipe: none read, or only one measure, or a guess. */
function wantsSizes(product) {
  const found = Object.keys(product.dimensions || {}).length;
  return found < 2 || product.dimensionConfidence === 'none' || product.dimensionConfidence === 'low';
}

/**
 * Who a recipe is asked of (BLOK.CLAUDE-ROUTE): Claude Code's own sign-in
 * first, where the setting allows it and it is here, then (AICP.AI-KEYS) the
 * own keys' routes in the order Settings lists them, Gemini's through
 * shop-teacher as before; without `keyRoutes`, Gemini with `apiKey`. Each route
 * that is skipped or fails leaves a line in the AI log.
 *
 * @param {{apiKey?: string | null, claude?: {route: object | null, on: boolean} | null,
 *   keyRoutes?: ((task: string, overrides: object) => Array<object>) | null,
 *   aiLog?: (entry: object) => void, askGemini?: Function}} options `keyRoutes`: ai/appAi.cjs's;
 *   `askGemini` stands in for shop-teacher's, for tests
 */
function sizeAsker(options) {
  const {textAsker} = require('../ai/routes.cjs');
  const askGemini = options.askGemini ?? gemini.askGemini;
  const viaTeacher = (apiKey) => (prompt) => askGemini(prompt, {apiKey, accept: teacher.hasJsonObject});
  return textAsker({
    task: 'size-recipe',
    claude: options.claude ?? null,
    routes: options.keyRoutes ? options.keyRoutes('size-recipe', {gemini: (prompt, values) => viaTeacher(values.apiKey)(prompt)}) : null,
    gemini: options.apiKey ? viaTeacher(options.apiKey) : null,
    accept: teacher.hasJsonObject,
    log: options.aiLog,
  });
}

/**
 * The product's size from the shop's recipe, learnt now if the shop has none
 * and an AI can be asked for one; null when there is no recipe and none can
 * be learnt, or the recipe finds no size here.
 *
 * @param {import('playwright-core').Page} page the product page, open
 * @param {{file: string, name: string | null, apiKey: string | null, claude?: {route: object | null, on: boolean} | null,
 *   keyRoutes?: ((task: string, overrides: object) => Array<object>) | null,
 *   aiLog?: (entry: object) => void, log?: (message: string) => void}} options `claude`: Claude Code's route
 *   and whether the setting allows it; `keyRoutes`: the own keys' routes after it (AICP.AI-KEYS); `apiKey`:
 *   without them, the Gemini key
 */
async function sizesFromShop(page, options) {
  if (!measure) return null;
  const host = teacher.shopHost(page.url());
  if (!host) return null;
  const log = options.log || (() => {});
  const store = readStore(options.file);
  const known = store.shops[host] ?? BUNDLED[host] ?? null;
  const recipe = known ? measure.parseMeasureRecipe(known.recipe) : null;

  if (recipe) {
    const reading = await measure.readMeasureRecipe(page, recipe);
    const sizes = fromReading(reading);
    store.shops[host] = {...known, misses: sizes ? 0 : (known.misses || 0) + 1, usedAt: new Date().toISOString()};
    writeStore(options.file, store);
    if (sizes) return {...sizes, learnt: false};
    // A shop that has changed its pages is learnt again, after a second miss.
    if (store.shops[host].misses < MAX_MISSES) return null;
    log(`The size recipe for ${host} found nothing twice; learning it again.`);
  }

  const asker = sizeAsker(options);
  if (!asker.canAsk()) return null;
  const result = await measure.teachMeasurePage(host, page.url(), options.name || host, {
    capture: () => measure.captureForSizes(page),
    test: (_url, candidate) => measure.readMeasureRecipe(page, candidate),
    ask: (prompt) => asker.ask(prompt),
  }).catch((error) => ({recipe: null, reading: null, error: error.message}));
  if (!result.recipe) {
    log(`No size recipe for ${host}: ${result.error || 'nothing usable'}`);
    return null;
  }
  store.shops[host] = {recipe: result.recipe, learntAt: new Date().toISOString(), from: page.url(), misses: 0};
  writeStore(options.file, store);
  log(`Learnt where ${host} gives its sizes.`);
  const sizes = fromReading(result.reading);
  return sizes ? {...sizes, learnt: true} : null;
}

module.exports = {sizesFromShop, sizeAsker, wantsSizes, BUNDLED, available: () => Boolean(measure)};
