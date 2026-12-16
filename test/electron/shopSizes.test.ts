/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// A shop's size recipe in the collector (electron/scraper/shopSizes.cjs): asked for only where the page's own data
// gives no size it trusts, read from the recipe kept for the shop, and learnt again after two misses in a row.
import fs from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {afterAll, describe, expect, it} from 'vitest';

const require = createRequire(import.meta.url);
const {sizesFromShop, wantsSizes, available} = require('../../electron/scraper/shopSizes.cjs') as typeof import('../../electron/scraper/shopSizes.cjs');

const dir = path.resolve('.checks', `test-shop-sizes-${process.pid}`);
const file = path.join(dir, 'measure.json');
afterAll(() => fs.rmSync(dir, {recursive: true, force: true}));

/** A product page as the recipe reader sees it: these texts for these selectors. */
const page = (url: string, texts: Record<string, string[]>) => ({
  url: () => url,
  title: () => Promise.resolve('A product'),
  locator: () => ({first: () => ({isVisible: () => Promise.resolve(false), click: () => Promise.resolve(undefined)}), count: () => Promise.resolve(0)}),
  waitForSelector: () => Promise.resolve(undefined),
  // Asked with no selectors, it is the page's HTML that is wanted, to teach from.
  evaluate: (_fn: unknown, sel?: Record<string, string | null>) =>
    new Promise((resolve) => {
      resolve(
        sel === undefined
          ? `<div class="dims">${Object.values(texts).flat().join(' ')}</div>`
          : Object.fromEntries(Object.entries(sel).map(([key, selector]) => [key, selector ? texts[selector] ?? [] : []])),
      );
    }),
});

/** The recipe store the collector keeps on disk, as far as the spec reads it. */
type Store = {shops: Record<string, {recipe: unknown; misses: number}>};
const stored = () => JSON.parse(fs.readFileSync(file, 'utf8')) as Store;

describe('a shop size recipe in the collector', () => {
  it('is asked for only where the page gives no size it trusts', () => {
    expect(wantsSizes({dimensions: {width: 1.4, depth: 0.46, height: 0.84}, dimensionConfidence: 'high'})).toBe(false);
    expect(wantsSizes({dimensions: {width: 1.4, depth: 0.46}, dimensionConfidence: 'medium'})).toBe(false);
    expect(wantsSizes({dimensions: {height: 0.84}, dimensionConfidence: 'medium'})).toBe(true);
    expect(wantsSizes({dimensions: {}, dimensionConfidence: 'none'})).toBe(true);
    expect(wantsSizes({dimensions: {width: 1, depth: 1}, dimensionConfidence: 'low'})).toBe(true);
  });

  it.runIf(available())('reads with the kept recipe, no key needed, and learns again after two misses', async () => {
    fs.mkdirSync(dir, {recursive: true});
    fs.writeFileSync(file, JSON.stringify({version: 1, shops: {'shop.example': {recipe: {version: 1, unit: 'cm', sizeSelector: '.dims'}, misses: 0}}}));
    const read = await sizesFromShop(page('https://www.shop.example/p/1', {'.dims': ['140 x 46 x 84 cm']}), {file, name: 'Sideboard', apiKey: null});
    expect(read).toEqual({
      dimensions: {width: 1.4, depth: 0.46, height: 0.84},
      evidence: {width: 'shop recipe: 140 x 46 x 84 cm', depth: 'shop recipe: 140 x 46 x 84 cm', height: 'shop recipe: 140 x 46 x 84 cm'},
      learnt: false,
    });
    // A page the recipe finds nothing on: no size, a miss counted; a second miss and no key, still none, the recipe kept.
    for (const misses of [1, 2]) {
      expect(await sizesFromShop(page('https://shop.example/p/2', {}), {file, name: 'Lamp', apiKey: null})).toBeNull();
      expect(stored().shops['shop.example'].misses).toBe(misses);
    }
    // A shop without a recipe and no key: nothing, and nothing kept.
    expect(await sizesFromShop(page('https://other.example/p', {'.dims': ['1 x 1 x 1 m']}), {file, name: 'X', apiKey: null})).toBeNull();
    expect(stored().shops['other.example']).toBeUndefined();
  });
});

// BLOK.CLAUDE-ROUTE: who a recipe is asked of. Both routes are stood in for: no test starts `claude` or calls Gemini.
describe.runIf(available())('who a shop size recipe is asked of', () => {
  const RECIPE = '{"sizeSelector": ".dims", "unit": "cm"}';
  const SIZES = {dimensions: {width: 1.4, depth: 0.46, height: 0.84}, learnt: true};
  const product = (host: string) => page(`https://${host}/p/1`, {'.dims': ['140 x 46 x 84 cm']});
  interface Entry {
    task: string;
    route: string;
    kind: string;
    detail?: string;
  }

  /** The options of one collection, with what was asked of whom, in order, and what was logged. */
  function asking(o: {claude?: string | Error; available?: boolean; on?: boolean; apiKey?: string | null; gemini?: string}) {
    const asked: string[] = [];
    const logged: Entry[] = [];
    const keys: unknown[] = [];
    return {
      asked,
      logged,
      keys,
      options: {
        file,
        name: 'Sideboard',
        apiKey: o.apiKey === undefined ? 'the-gemini-key' : o.apiKey,
        claude: {
          on: o.on !== false,
          route: {
            available: () => o.available !== false,
            ask: (prompt: {text: string; image?: unknown}, task: string) =>
              new Promise<string>((resolve) => {
                asked.push(`claude-code ${task}${prompt.image ? ' with a picture' : ''}`);
                expect(prompt.text).toContain('140 x 46 x 84 cm');
                if (o.claude instanceof Error) throw o.claude;
                resolve(o.claude ?? RECIPE);
              }),
          },
        },
        aiLog: (entry: object) => logged.push(entry as Entry),
        askGemini: (prompt: string, options: {apiKey: string; accept: (text: string) => boolean}) =>
          new Promise<string>((resolve) => {
            asked.push('gemini');
            keys.push(options.apiKey);
            expect(prompt).toContain('140 x 46 x 84 cm');
            expect(options.accept(RECIPE)).toBe(true);
            resolve(o.gemini ?? RECIPE);
          }),
      },
    };
  }
  const kept = (host: string) => stored().shops[host];

  it("is Claude Code's sign-in first: Gemini is not asked when Claude writes a recipe that works", async () => {
    const a = asking({});
    expect(await sizesFromShop(product('claude-first.example'), a.options)).toMatchObject(SIZES);
    expect(a.asked).toEqual(['claude-code size-recipe']);
    expect(a.keys).toEqual([]);
    expect(a.logged).toEqual([]);
    expect(kept('claude-first.example').recipe).toMatchObject({sizeSelector: '.dims', unit: 'cm'});
  });

  it('is Gemini next, with its key, when Claude Code fails, and the failure is logged in one line', async () => {
    const a = asking({claude: Object.assign(new Error('Claude Code took too long (size-recipe)'), {kind: 'timeout'})});
    expect(await sizesFromShop(product('then-gemini.example'), a.options)).toMatchObject(SIZES);
    expect(a.asked).toEqual(['claude-code size-recipe', 'gemini']);
    expect(a.keys).toEqual(['the-gemini-key']);
    expect(a.logged).toEqual([{task: 'size-recipe', route: 'claude-code', kind: 'timeout', detail: 'Claude Code took too long (size-recipe)'}]);
  });

  it('is Gemini next when Claude answers with no recipe', async () => {
    const a = asking({claude: 'There is no size on this page.'});
    expect(await sizesFromShop(product('no-recipe.example'), a.options)).toMatchObject(SIZES);
    expect(a.asked).toEqual(['claude-code size-recipe', 'gemini']);
    expect(a.logged.map((l) => `${l.route} ${l.kind}`)).toEqual(['claude-code not-usable']);
  });

  it('is Gemini only with the setting off, as before', async () => {
    const a = asking({on: false});
    expect(await sizesFromShop(product('setting-off.example'), a.options)).toMatchObject(SIZES);
    expect(a.asked).toEqual(['gemini']);
    expect(a.logged.map((l) => `${l.route} ${l.kind}`)).toEqual(['claude-code off']);
    // Off and no key: nothing is asked and nothing learnt, as before.
    const b = asking({on: false, apiKey: null});
    expect(await sizesFromShop(product('off-no-key.example'), b.options)).toBeNull();
    expect(b.asked).toEqual([]);
    expect(kept('off-no-key.example')).toBeUndefined();
  });

  it('is Claude alone where there is no Gemini key, and Gemini alone where Claude Code is not signed in', async () => {
    const a = asking({apiKey: null});
    expect(await sizesFromShop(product('no-key.example'), a.options)).toMatchObject(SIZES);
    expect(a.asked).toEqual(['claude-code size-recipe']);
    const b = asking({available: false});
    expect(await sizesFromShop(product('no-claude.example'), b.options)).toMatchObject(SIZES);
    expect(b.asked).toEqual(['gemini']);
    expect(b.logged.map((l) => `${l.route} ${l.kind}`)).toEqual(['claude-code unavailable']);
  });

  it('never puts the Gemini key in the log or in what Claude is asked', async () => {
    const a = asking({claude: new Error('It failed')});
    await sizesFromShop(product('no-key-leak.example'), a.options);
    expect(JSON.stringify(a.logged)).not.toContain('the-gemini-key');
    expect(a.logged).toEqual([{task: 'size-recipe', route: 'claude-code', kind: 'Error', detail: 'It failed'}]);
  });
});
