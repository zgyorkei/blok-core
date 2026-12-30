/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The appliance catalogue (BLOK.CORE.APPLIANCES-CATALOGUE): every built-in model of src/data/brandModels.ts as the
 * list an app's Appliances menu reads, the grouping the user picked for it (by category with the brand under it, or by
 * brand with the category under it; the other one also a filter), a search over names, part numbers, codes, colours
 * and finishes, and the project item one Add makes from a model and a colour.
 *
 * The list is built from BRAND_MODELS, so a brand added there (its entry in brandModels.ts and its model files)
 * appears here and in every menu that reads this, with nothing more to write.
 *
 * The item an Add makes is one the existing matcher (brandModelOf, brandFinishOf) takes for that model in that
 * colour, so the views draw its 3D model, in its colour, at its size: its name has the brand, the model and the
 * colour, its address is the maker's page (a Philips address holds the part number), and where those alone would
 * not name it a part number or a code is added to the name. Placement is the caller's: an Add stands the piece on
 * the floor of the room selected on the plan, so nothing here knows a room.
 */

import {DomesticCategory, Item, ItemPlacement} from '../types/items';
import {BRAND_MODELS, BrandFinish, BrandModel, brandFinishOf, brandModelOf, describeBrandSize, foldName} from './brandModels';
import {getCategory} from './itemCategories';

/** A colour a model is shown in: its name as the seller says it, and the swatch to draw (sRGB hex). */
export interface ApplianceColour {
  name: string;
  swatch: string;
}

/** A colour a model is sold in, and the one to choose: its codes are how the matcher knows a piece of it. */
export interface ApplianceFinish extends ApplianceColour {
  /** The seller's codes for it, as src/data/brandModels.ts holds them ("GCV5-*-BK": "*" is any region). */
  codes: string[];
}

/** One built-in model as a menu lists it. */
export interface Appliance {
  /** The model's id in src/data/brandModels.ts ("nespresso-vertuo-next"): what an app keeps to find it again. */
  id: string;
  /** The brand a menu groups by, without its maker: "Nespresso" for "Nespresso (Sage)". */
  brand: string;
  /** Who makes it for the brand, when that is another: "Sage", "De'Longhi"; empty when the brand does. */
  maker: string;
  name: string;
  category: DomesticCategory;
  /** The category as the item types name it: "Coffee machine". */
  categoryLabel: string;
  /** Its outer size in metres, as the piece made from it is. */
  size: {width: number; depth: number; height: number};
  /** The same in millimetres, to a tenth. */
  sizeMm: {width: number; depth: number; height: number};
  /** "304 × 191 × 378 mm" (width, depth, height). */
  sizeText: string;
  /** The maker's part numbers, without a regional suffix. */
  parts: string[];
  /** The seller's own codes for the body. */
  codes: string[];
  /** The variants the seller lists. */
  variants: string[];
  /** The colours it is sold in, to choose from: empty when it comes in one. */
  finishes: ApplianceFinish[];
  /** The colours of one that comes in one, as the maker's pages name them: shown, not chosen. Empty when there are finishes. */
  fixedColours: ApplianceColour[];
  /** The colour to show it in before one is chosen: its first finish's, else its first colour's. */
  swatch: string;
  /** The maker's page for it, checked to load; null where none has been checked. */
  productUrl: string | null;
  /** The model it is: its colours' words, its source and what the matcher reads. */
  model: BrandModel;
}

/** Category order in a menu: what a kitchen has first, then the baby corner; a category not listed comes after, as it is met. */
export const APPLIANCE_CATEGORY_ORDER: readonly DomesticCategory[] = ['coffeeMachine', 'milkFrother', 'bottleWarmer', 'bottleSteriliser', 'babyFoodMaker'];

/** The swatch of a colour a maker names in a word, where its pages give none; anything else is a light grey. */
const COLOUR_SWATCH: Record<string, string> = {
  white: '#f1f3f5',
  grey: '#aeb5bd',
  'dark grey': '#5b636d',
  clear: '#cfe6f0',
  black: '#25282d',
  silver: '#cfd3d8',
};
const UNKNOWN_SWATCH = '#cfd3d8';

/** The swatch to draw for a colour the maker names in words. */
export function colourSwatch(name: string): string {
  return COLOUR_SWATCH[name.trim().toLowerCase()] ?? UNKNOWN_SWATCH;
}

/** A brand's name without its maker's: "Nespresso (De'Longhi)" is "Nespresso". */
export const applianceBrandFamily = (brand: string): string => brand.replace(/\s*\(.*\)\s*$/, '');

const tenthMm = (metres: number) => Math.round(metres * 10000) / 10;

/** A model as the menu lists it. */
export function applianceOfModel(model: BrandModel): Appliance {
  const finishes = (model.finishes ?? []).map((finish) => ({name: finish.name, swatch: finish.body, codes: [...finish.codes]}));
  const fixedColours = finishes.length ? [] : model.colours.map((name) => ({name, swatch: colourSwatch(name)}));
  const maker = /\(([^)]*)\)\s*$/.exec(model.brand)?.[1] ?? '';
  return {
    id: model.id,
    brand: applianceBrandFamily(model.brand),
    maker,
    name: model.name,
    category: model.category,
    categoryLabel: getCategory(model.category).label,
    size: {...model.size},
    sizeMm: {width: tenthMm(model.size.width), depth: tenthMm(model.size.depth), height: tenthMm(model.size.height)},
    sizeText: describeBrandSize(model),
    parts: [...model.parts],
    codes: [...(model.codes ?? [])],
    variants: [...model.variants],
    finishes,
    fixedColours,
    swatch: finishes[0]?.swatch ?? fixedColours[0]?.swatch ?? UNKNOWN_SWATCH,
    productUrl: model.productUrl ?? null,
    model,
  };
}

const rankIn = (order: readonly string[], key: string) => {
  const index = order.indexOf(key);
  return index < 0 ? order.length : index;
};

/** Every built-in model, in a menu's order: by category (APPLIANCE_CATEGORY_ORDER), then brand, then as brandModels.ts lists them. */
function catalogue(): Appliance[] {
  const all = BRAND_MODELS.map(applianceOfModel);
  const brands = [...new Set(all.map((entry) => entry.brand))];
  return all
    .map((entry, index) => ({entry, index}))
    .sort((a, b) => rankIn(APPLIANCE_CATEGORY_ORDER, a.entry.category) - rankIn(APPLIANCE_CATEGORY_ORDER, b.entry.category)
      || rankIn(brands, a.entry.brand) - rankIn(brands, b.entry.brand) || a.index - b.index)
    .map(({entry}) => entry);
}

/** Every built-in appliance. */
export const APPLIANCES: Appliance[] = catalogue();

/** The brands of the catalogue, in the order brandModels.ts lists them. */
export const APPLIANCE_BRANDS: string[] = [...new Set(BRAND_MODELS.map((model) => applianceBrandFamily(model.brand)))];

/** One of the catalogue by its model's id; null where there is none. */
export function applianceById(id: string): Appliance | null {
  return APPLIANCES.find((entry) => entry.id === id) ?? null;
}

/** The categories a list has, in a menu's order, each with how many it holds. */
export function applianceCategories(list: readonly Appliance[] = APPLIANCES): {category: DomesticCategory; label: string; count: number}[] {
  const found = new Map<DomesticCategory, {category: DomesticCategory; label: string; count: number}>();
  for (const entry of list) {
    const seen = found.get(entry.category);
    if (seen) seen.count += 1;
    else found.set(entry.category, {category: entry.category, label: entry.categoryLabel, count: 1});
  }
  return [...found.values()].sort((a, b) => rankIn(APPLIANCE_CATEGORY_ORDER, a.category) - rankIn(APPLIANCE_CATEGORY_ORDER, b.category));
}

/** The brands a list has, in the catalogue's order, each with how many it holds. */
export function applianceBrands(list: readonly Appliance[] = APPLIANCES): {brand: string; count: number}[] {
  const found = new Map<string, number>();
  for (const entry of list) found.set(entry.brand, (found.get(entry.brand) ?? 0) + 1);
  return [...found.entries()].map(([brand, count]) => ({brand, count})).sort((a, b) => rankIn(APPLIANCE_BRANDS, a.brand) - rankIn(APPLIANCE_BRANDS, b.brand));
}

/** What a menu groups by first: the other is under it. */
export type ApplianceGrouping = 'category' | 'brand';

/** The second level of a group: its brand under a category, its category under a brand. */
export interface ApplianceSubgroup {
  key: string;
  label: string;
  appliances: Appliance[];
}

/** The first level: a category (key its id, label "Coffee machine") or a brand (key and label its name). */
export interface ApplianceGroup {
  key: string;
  label: string;
  /** How many appliances are under it, in all its subgroups. */
  count: number;
  groups: ApplianceSubgroup[];
}

/**
 * A list grouped as the menu shows it: by category, each with its brands, or by brand, each with its categories. A
 * group or subgroup with nothing in the list is left out; the lists inside keep the list's own order.
 */
export function groupAppliances(list: readonly Appliance[], by: ApplianceGrouping = 'category'): ApplianceGroup[] {
  const under: ApplianceGrouping = by === 'category' ? 'brand' : 'category';
  const keyOf = (kind: ApplianceGrouping, entry: Appliance): string => (kind === 'category' ? entry.category : entry.brand);
  const labelOf = (kind: ApplianceGrouping, entry: Appliance): string => (kind === 'category' ? entry.categoryLabel : entry.brand);
  /** The keys of one kind in a list, once each, in a menu's order (a key not in the catalogue after those that are, as met). */
  const keysOf = (kind: ApplianceGrouping, entries: readonly Appliance[]): string[] => {
    const order: readonly string[] = kind === 'category' ? APPLIANCE_CATEGORY_ORDER : APPLIANCE_BRANDS;
    return [...new Set(entries.map((entry) => keyOf(kind, entry)))].sort((a, b) => rankIn(order, a) - rankIn(order, b));
  };
  return keysOf(by, list).map((key) => {
    const inGroup = list.filter((entry) => keyOf(by, entry) === key);
    const groups = keysOf(under, inGroup).map((second) => {
      const appliances = inGroup.filter((entry) => keyOf(under, entry) === second);
      return {key: second, label: labelOf(under, appliances[0]), appliances};
    });
    return {key, label: labelOf(by, inGroup[0]), count: inGroup.length, groups};
  });
}

/** Lower case, accents off, "4-in-1" as "4in1", and only letters and digits: "SCF293/01" is "scf29301". */
const fold = (text: string) => foldName(text).replace(/[^a-z0-9]+/g, '');

/** A search hit: the appliance and how well it matched (higher is better). */
export interface ApplianceMatch {
  appliance: Appliance;
  score: number;
}

/**
 * The appliances a search finds, best first (a tie keeps the list's order). A word of the search is looked for inside
 * each field, folded: part numbers weigh 100, the seller's codes 90, variants 70, the name 60, finish names 40,
 * finish codes 35, the brand with its maker and the category 20, the maker's colour words 15, and a field it is the
 * start of 8 more; a word found nowhere leaves the appliance out. A search with no word finds the whole list.
 */
export function searchAppliances(query: string, list: readonly Appliance[] = APPLIANCES): ApplianceMatch[] {
  const words = query.split(/\s+/).map(fold).filter(Boolean);
  const found: ApplianceMatch[] = [];
  for (const appliance of list) {
    const fields: [number, string[]][] = [
      [100, appliance.parts],
      [90, appliance.codes],
      [70, appliance.variants],
      [60, [appliance.name]],
      [40, appliance.finishes.map((entry) => entry.name)],
      [35, appliance.finishes.flatMap((entry) => entry.codes)],
      [20, [appliance.model.brand, appliance.categoryLabel]],
      [15, appliance.model.colours],
    ];
    const folded = fields.map(([weight, texts]) => [weight, texts.map(fold)] as const);
    let score = 0;
    let missed = false;
    for (const word of words) {
      let best = 0;
      for (const [weight, texts] of folded) {
        for (const text of texts) {
          const at = text.indexOf(word);
          if (at >= 0) best = Math.max(best, weight + (at === 0 ? 8 : 0));
        }
      }
      if (!best) {
        missed = true;
        break;
      }
      score += best;
    }
    if (!missed) found.push({appliance, score});
  }
  return found.sort((a, b) => b.score - a.score);
}

/** What narrows a list: a category's id, a brand's name (without its maker), a search; absent, empty or "all" narrows nothing. */
export interface ApplianceFilter {
  category?: string | null;
  brand?: string | null;
  query?: string | null;
}

/** The list narrowed by category and brand, and, with a search, in the order the search ranks it. */
export function filterAppliances(list: readonly Appliance[] = APPLIANCES, filter: ApplianceFilter = {}): Appliance[] {
  const open = (value: string | null | undefined) => !value || value === 'all';
  const narrowed = list.filter((entry) => (open(filter.category) || entry.category === filter.category) && (open(filter.brand) || entry.brand === filter.brand));
  return filter.query?.trim() ? searchAppliances(filter.query, narrowed).map((match) => match.appliance) : narrowed;
}

/**
 * The colour to use of an appliance's: the finish named (as a name from `finishes`, case aside), else its first;
 * null where it comes in one colour. A name it does not have (a colour remembered from a catalogue that has changed)
 * is the first, so an Add never fails for it.
 */
export function chosenFinish(appliance: Appliance, name?: string | null): ApplianceFinish | null {
  const wanted = name?.trim().toLowerCase();
  return appliance.finishes.find((entry) => entry.name.toLowerCase() === wanted) ?? appliance.finishes[0] ?? null;
}

/** What one Add is given besides the appliance. */
export interface ApplianceItemOptions {
  /** The colour chosen, by its name; see chosenFinish. */
  finish?: string | null;
  /** Where it stands: its footprint's centre in plan coordinates, and its turn. The caller finds the free floor. */
  placement: ItemPlacement;
  /** The item's id, else a new one. */
  id?: string;
  /** When it was added, ISO, else now. */
  collectedAt?: string;
}

const newId = (): string => globalThis.crypto?.randomUUID?.() ?? `a_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

/** A seller's finish code as a piece writes it: "GCV5-*-BK" as "GCV5-GB-BK", a maker's own as it is. */
const writtenCode = (code: string) => code.replace('*', 'GB');

/**
 * The name of a piece made from an appliance in a colour: the brand, the model and the colour ("Nespresso Vertuo Next
 * Dark Grey"). Where the matcher would not take that, with the maker's page's address, for the model in that colour,
 * a part number or a code goes after it in brackets.
 */
export function applianceItemName(appliance: Appliance, finish: ApplianceFinish | null): string {
  const base = [appliance.brand, appliance.name, finish?.name].filter(Boolean).join(' ');
  const url = appliance.productUrl ?? '';
  const wanted = finish ? appliance.model.finishes?.find((entry) => entry.name === finish.name) : null;
  const takes = (name: string) => {
    const probe = {name, url};
    return brandModelOf(probe) === appliance.model && (!wanted || brandFinishOf(probe, appliance.model) === wanted);
  };
  const tails = [...appliance.parts, ...(finish?.codes ?? []).map(writtenCode), ...appliance.codes, ...appliance.variants];
  const candidates = [base, ...tails.map((tail) => `${base} (${tail})`)];
  return candidates.find(takes) ?? base;
}

/**
 * The project item one Add makes: the appliance in a colour, at the model's own size, on the placement given. The
 * existing matcher takes it for that model (a part number or code is in its name or its address when its name alone
 * would not say it), so its 3D model, colour and size come with it with nothing more set; its address is the maker's
 * page where one has been checked (it shows the colour its page names, not always the one chosen).
 */
export function itemFromAppliance(appliance: Appliance | string, options: ApplianceItemOptions): Item {
  const entry = typeof appliance === 'string' ? applianceById(appliance) : appliance;
  if (!entry) throw new Error(`There is no appliance "${String(appliance)}" in the catalogue`);
  const finish = chosenFinish(entry, options.finish);
  const id = options.id ?? newId();
  return {
    id,
    groupId: id,
    url: entry.productUrl ?? '',
    name: applianceItemName(entry, finish),
    category: entry.category,
    dimensions: {...entry.size},
    dimensionsEstimated: false,
    dimensionConfidence: 'high',
    price: null,
    priceSource: null,
    imageUrl: null,
    imageFile: null,
    placement: {...options.placement},
    collectedAt: options.collectedAt ?? new Date().toISOString(),
  };
}

/** The appliance a project item is, and the colour it is in, as the matcher reads them; null for a piece that is none. */
export function applianceOfItem(item: Pick<Item, 'name'> & Partial<Pick<Item, 'url' | 'sourcing'>>): {appliance: Appliance; finish: ApplianceFinish | null} | null {
  const model = brandModelOf(item);
  const appliance = model ? APPLIANCES.find((entry) => entry.model === model) : undefined;
  if (!model || !appliance) return null;
  const found: BrandFinish | null = brandFinishOf(item, model);
  return {appliance, finish: found ? appliance.finishes.find((entry) => entry.name === found.name) ?? null : null};
}
