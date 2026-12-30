/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// The appliance catalogue (BLOK.CORE.APPLIANCES-CATALOGUE): every built-in model as the list the Appliances menu
// reads, grouped by category and brand, searched and filtered, and the project item one Add makes, which the existing
// matcher takes for that model in that colour.
import {describe, expect, it} from 'vitest';

import {
  Appliance,
  APPLIANCE_BRANDS,
  APPLIANCES,
  applianceBrands,
  applianceById,
  applianceCategories,
  applianceItemName,
  applianceOfItem,
  applianceOfModel,
  chosenFinish,
  filterAppliances,
  groupAppliances,
  itemFromAppliance,
  searchAppliances,
} from './applianceCatalogue';
import {BRAND_MODELS, BrandModel, builtInModelOf} from './brandModels';

const placement = {x: 2.5, y: 1.25, rotation: 90};
const byId = (id: string) => applianceById(id)!;
const ids = (list: {id: string}[]) => list.map((entry) => entry.id);

describe('the appliance list', () => {
  it('holds every built-in model, once, in a menu’s order: category, then brand', () => {
    expect(APPLIANCES).toHaveLength(BRAND_MODELS.length);
    expect(ids(APPLIANCES).sort()).toEqual(ids(BRAND_MODELS).sort());
    const order = ['coffeeMachine', 'milkFrother', 'bottleWarmer', 'bottleSteriliser', 'babyFoodMaker'];
    const seen = APPLIANCES.map((entry) => order.indexOf(entry.category));
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
    expect(seen).not.toContain(-1);
  });

  it('names each one’s brand without its maker, and the maker', () => {
    expect(byId('avent-scf293')).toMatchObject({brand: 'Philips Avent', maker: ''});
    expect(byId('nespresso-vertuo-pop')).toMatchObject({brand: 'Nespresso', maker: ''});
    expect(byId('nespresso-creatista-pro')).toMatchObject({brand: 'Nespresso', maker: 'Sage'});
    expect(byId('nespresso-vertuo-lattissima')).toMatchObject({brand: 'Nespresso', maker: "De'Longhi"});
    expect(APPLIANCE_BRANDS).toEqual(['Philips Avent', 'Nespresso']);
  });

  it('gives each its category and its label, its size in metres and in millimetres, and its parts', () => {
    const steriliser = byId('avent-scf293');
    expect(steriliser).toMatchObject({category: 'bottleSteriliser', categoryLabel: 'Bottle steriliser', name: 'Premium steriliser and dryer'});
    expect(steriliser.size).toEqual({width: 0.304, depth: 0.191, height: 0.378});
    expect(steriliser.sizeMm).toEqual({width: 304, depth: 191, height: 378});
    expect(steriliser.sizeText).toBe('304 × 191 × 378 mm');
    expect(steriliser.parts).toEqual(['SCF293']);
    expect(byId('nespresso-vertuo-next').codes).toEqual(['GCV1', 'GDV1']);
    expect(byId('nespresso-pixie').sizeMm).toEqual({width: 116.6, depth: 324.2, height: 234.6});
    for (const entry of APPLIANCES) expect(entry.model).toBe(BRAND_MODELS.find((model) => model.id === entry.id));
  });

  it('gives a model in several colours its finishes with their swatches, the first one the default', () => {
    const next = byId('nespresso-vertuo-next');
    expect(next.finishes.map((entry) => entry.name)).toEqual(['Black Chrome', 'Dark Chrome', 'Rich Brown', 'Light Grey', 'Dark Grey', 'Matt Black', 'White']);
    expect(next.finishes[4]).toEqual({name: 'Dark Grey', swatch: '#696868', codes: ['GDV1-*-GR', 'ENV120.GY']});
    expect(next.fixedColours).toEqual([]);
    expect(next.swatch).toBe('#1d1d1f');
  });

  it('gives a model in one colour its fixed colours, drawn as the maker names them', () => {
    const frother = byId('nespresso-aeroccino3');
    expect(frother.finishes).toEqual([]);
    expect(frother.fixedColours).toEqual([{name: 'black', swatch: '#25282d'}]);
    expect(frother.swatch).toBe('#25282d');
    expect(byId('avent-scf291').fixedColours.map((entry) => entry.name)).toEqual(['white', 'grey']);
    expect(byId('avent-scf883').fixedColours.map((entry) => entry.name)).toEqual(['white', 'dark grey', 'clear']);
    expect(byId('avent-scf883').swatch).toBe('#f1f3f5');
  });

  it('has the checked product page of every model, and a model with none has null', () => {
    for (const entry of APPLIANCES) expect(entry.productUrl, entry.id).toBe(entry.model.productUrl ?? null);
    expect(byId('avent-scf293').productUrl).toBe('https://www.philips.co.uk/c-p/SCF293_01/avent-steriliser');
    expect(applianceOfModel({...BRAND_MODELS[0], productUrl: undefined}).productUrl).toBeNull();
  });

  it('is built from the models, so a model of another brand is listed as its own', () => {
    const toaster: BrandModel = {
      id: 'acme-t1', brand: 'Acme (Zed)', name: 'Toaster T1', category: 'appliance', parts: ['T100'], variants: ['T100/00'],
      names: [['toaster']], size: {width: 0.3, depth: 0.2, height: 0.2}, colours: ['silver'], source: 'acme.example (test)',
    };
    const added = applianceOfModel(toaster);
    expect(added).toMatchObject({id: 'acme-t1', brand: 'Acme', maker: 'Zed', categoryLabel: 'Appliance', productUrl: null, swatch: '#cfd3d8'});
    // A category the menu has no place for yet is listed after the others, and its brand after the known ones.
    const groups = groupAppliances([...APPLIANCES, added], 'category');
    expect(groups.map((group) => group.key)).toEqual(['coffeeMachine', 'milkFrother', 'bottleWarmer', 'bottleSteriliser', 'babyFoodMaker', 'appliance']);
    expect(groups.at(-1)!.groups.map((group) => group.label)).toEqual(['Acme']);
    expect(groupAppliances([...APPLIANCES, added], 'brand').map((group) => group.key)).toEqual(['Philips Avent', 'Nespresso', 'Acme']);
  });

  it('is found by id', () => {
    expect(byId('nespresso-citiz').name).toBe('CitiZ');
    expect(applianceById('nope')).toBeNull();
  });
});

describe('the groups', () => {
  it('by category: each category in the app’s order, its brands under it', () => {
    const groups = groupAppliances(APPLIANCES, 'category');
    expect(groups.map((group) => [group.key, group.label, group.count])).toEqual([
      ['coffeeMachine', 'Coffee machine', 16],
      ['milkFrother', 'Milk frother', 2],
      ['bottleWarmer', 'Bottle warmer', 3],
      ['bottleSteriliser', 'Bottle steriliser', 3],
      ['babyFoodMaker', 'Baby food maker', 1],
    ]);
    expect(groups[0].groups.map((sub) => [sub.key, sub.label, sub.appliances.length])).toEqual([['Nespresso', 'Nespresso', 16]]);
    expect(groups[2].groups.map((sub) => sub.label)).toEqual(['Philips Avent']);
    expect(groups.reduce((sum, group) => sum + group.groups.reduce((n, sub) => n + sub.appliances.length, 0), 0)).toBe(APPLIANCES.length);
    // The default is by category.
    expect(groupAppliances(APPLIANCES)).toEqual(groups);
  });

  it('by brand: each brand in the catalogue’s order, its categories under it', () => {
    const groups = groupAppliances(APPLIANCES, 'brand');
    expect(groups.map((group) => [group.key, group.label, group.count])).toEqual([['Philips Avent', 'Philips Avent', 7], ['Nespresso', 'Nespresso', 18]]);
    expect(groups[0].groups.map((sub) => [sub.key, sub.label, sub.appliances.length])).toEqual([
      ['bottleWarmer', 'Bottle warmer', 3],
      ['bottleSteriliser', 'Bottle steriliser', 3],
      ['babyFoodMaker', 'Baby food maker', 1],
    ]);
    expect(groups[1].groups.map((sub) => sub.key)).toEqual(['coffeeMachine', 'milkFrother']);
  });

  it('keeps the list’s own order inside a group, and leaves out what the list lacks', () => {
    const picked = [byId('nespresso-pixie'), byId('avent-scf291'), byId('nespresso-citiz'), byId('avent-scf293')];
    const groups = groupAppliances(picked, 'category');
    expect(groups.map((group) => group.key)).toEqual(['coffeeMachine', 'bottleSteriliser']);
    expect(ids(groups[0].groups[0].appliances)).toEqual(['nespresso-pixie', 'nespresso-citiz']);
    expect(ids(groups[1].groups[0].appliances)).toEqual(['avent-scf291', 'avent-scf293']);
    expect(groupAppliances([], 'category')).toEqual([]);
    expect(groupAppliances([], 'brand')).toEqual([]);
  });

  it('counts the categories and the brands of a list, to filter by', () => {
    expect(applianceCategories().map((entry) => [entry.category, entry.label, entry.count])).toEqual([
      ['coffeeMachine', 'Coffee machine', 16], ['milkFrother', 'Milk frother', 2], ['bottleWarmer', 'Bottle warmer', 3],
      ['bottleSteriliser', 'Bottle steriliser', 3], ['babyFoodMaker', 'Baby food maker', 1],
    ]);
    expect(applianceBrands()).toEqual([{brand: 'Philips Avent', count: 7}, {brand: 'Nespresso', count: 18}]);
    expect(applianceBrands(APPLIANCES.filter((entry) => entry.category === 'coffeeMachine'))).toEqual([{brand: 'Nespresso', count: 16}]);
  });
});

describe('the filter', () => {
  it('narrows by category and by brand, "all" or nothing narrowing none', () => {
    expect(filterAppliances()).toHaveLength(25);
    expect(filterAppliances(APPLIANCES, {category: 'all', brand: 'all', query: ''})).toHaveLength(25);
    expect(filterAppliances(APPLIANCES, {category: 'bottleSteriliser'})).toHaveLength(3);
    expect(filterAppliances(APPLIANCES, {brand: 'Philips Avent'})).toHaveLength(7);
    expect(filterAppliances(APPLIANCES, {brand: 'Nespresso'})).toHaveLength(18);
    expect(filterAppliances(APPLIANCES, {category: 'milkFrother', brand: 'Nespresso'}).map((entry) => entry.id)).toEqual(['nespresso-aeroccino4', 'nespresso-aeroccino3']);
    expect(filterAppliances(APPLIANCES, {category: 'milkFrother', brand: 'Philips Avent'})).toEqual([]);
  });

  it('with a search, keeps what it finds in the narrowed list, best first', () => {
    const found = filterAppliances(APPLIANCES, {category: 'bottleWarmer', query: 'warmer'});
    expect(found.map((entry) => entry.category)).toEqual(['bottleWarmer', 'bottleWarmer', 'bottleWarmer']);
    expect(filterAppliances(APPLIANCES, {brand: 'Philips Avent', query: 'vertuo'})).toEqual([]);
    expect(ids(filterAppliances(APPLIANCES, {query: '   '}))).toEqual(ids(APPLIANCES));
  });
});

describe('the search', () => {
  const top = (query: string) => searchAppliances(query)[0]?.appliance.id;

  it('finds a model by its part number first, with any regional suffix, written as it is or run together', () => {
    expect(top('SCF293')).toBe('avent-scf293');
    expect(top('scf293/01')).toBe('avent-scf293');
    expect(top('SCF 293')).toBe('avent-scf293');
    expect(top('SCF885')).toBe('avent-scf883');
    expect(top('EN510')).toBe('nespresso-lattissima-one');
    expect(top('BNE900')).toBe('nespresso-creatista-pro');
  });

  it('finds a model by the seller’s code, a variant, a finish’s code or its name', () => {
    expect(top('GDV1')).toBe('nespresso-vertuo-next');
    expect(top('GDV1-GB-GR-NE2')).toBe('nespresso-vertuo-next');
    expect(top('XN9408G0')).toBe('nespresso-vertuo-up');
    expect(top('Gran Lattissima')).toBe('nespresso-gran-lattissima');
    expect(top('4-in-1')).toBe('avent-scf883');
    expect(top('pixie')).toBe('nespresso-pixie');
  });

  it('finds a model by a colour’s name, the brand or its maker, and the category', () => {
    expect(top('candy pink')).toBe('nespresso-vertuo-pop');
    expect(top('truffle')).toMatch(/creatista/);
    expect(searchAppliances('sage').map((match) => match.appliance.id).sort()).toEqual(['nespresso-creatista-plus', 'nespresso-creatista-pro', 'nespresso-vertuo-creatista']);
    expect(searchAppliances('philips').map((match) => match.appliance.brand)).toEqual(Array(7).fill('Philips Avent'));
    expect(searchAppliances('milk frother').map((match) => match.appliance.id).sort()).toContain('nespresso-aeroccino3');
    expect(searchAppliances('bottle steriliser').every((match) => match.appliance.category === 'bottleSteriliser' || /steril/i.test(match.appliance.name))).toBe(true);
  });

  it('needs every word to be found, and ranks a start of a field above the middle of one', () => {
    expect(searchAppliances('vertuo steriliser')).toEqual([]);
    expect(searchAppliances('zzzz')).toEqual([]);
    const pop = searchAppliances('pop').map((match) => match.appliance.id);
    expect(pop.slice(0, 2).sort()).toEqual(['nespresso-vertuo-pop', 'nespresso-vertuo-pop-plus']);
    const scores = searchAppliances('vertuo next dark grey');
    expect(scores[0].appliance.id).toBe('nespresso-vertuo-next');
    expect(scores[0].score).toBeGreaterThan(scores[1]?.score ?? 0);
  });

  it('weighs a part number above a name above a colour', () => {
    const one = (query: string, id: string) => searchAppliances(query).find((match) => match.appliance.id === id)!.score;
    expect(one('scf293', 'avent-scf293')).toBeGreaterThan(one('steriliser', 'avent-scf293'));
    expect(one('premium', 'avent-scf293')).toBeLessThan(one('scf293', 'avent-scf293'));
    expect(one('grey', 'avent-scf293')).toBeLessThan(one('dryer', 'avent-scf293'));
  });

  it('returns the whole list for no words, and ignores accents and punctuation', () => {
    expect(searchAppliances('')).toHaveLength(25);
    expect(searchAppliances(' - ')).toHaveLength(25);
    expect(top('Ézüst Vertuó')).toBeUndefined();
    expect(top('citiz & milk')).toBe('nespresso-citiz-milk');
    expect(searchAppliances('VERTUO', APPLIANCES.filter((entry) => entry.brand === 'Philips Avent'))).toEqual([]);
    expect(searchAppliances('VERTUO', APPLIANCES.filter((entry) => entry.brand === 'Nespresso')).length).toBeGreaterThan(5);
  });
});

describe('the colour chosen', () => {
  const next = byId('nespresso-vertuo-next');

  it('is the finish named, in any case, else the first; none for a model of one colour', () => {
    expect(chosenFinish(next, 'Dark Grey')?.name).toBe('Dark Grey');
    expect(chosenFinish(next, 'dark grey')?.name).toBe('Dark Grey');
    expect(chosenFinish(next, ' White ')?.name).toBe('White');
    expect(chosenFinish(next)?.name).toBe('Black Chrome');
    expect(chosenFinish(next, null)?.name).toBe('Black Chrome');
    expect(chosenFinish(next, 'Chartreuse')?.name).toBe('Black Chrome');
    expect(chosenFinish(byId('avent-scf293'), 'white')).toBeNull();
  });
});

describe('the item an Add makes', () => {
  it('is the model at its own size, in the page and the colour, on the placement given', () => {
    const item = itemFromAppliance('nespresso-vertuo-next', {finish: 'Dark Grey', placement, id: 'item-1', collectedAt: '2026-12-29T10:00:00.000Z'});
    expect(item).toMatchObject({
      id: 'item-1',
      groupId: 'item-1',
      name: 'Nespresso Vertuo Next Dark Grey',
      url: 'https://www.nespresso.com/uk/en/order/machines/vertuo/vertuo-next-dark-grey',
      category: 'coffeeMachine',
      dimensions: {width: 0.142, depth: 0.429, height: 0.314},
      dimensionsEstimated: false,
      dimensionConfidence: 'high',
      placement,
      collectedAt: '2026-12-29T10:00:00.000Z',
    });
    expect(item.placement).not.toBe(placement);
    expect(item.price).toBeNull();
  });

  it('is a new item each time, with an id of its own and the same one as its group', () => {
    const [a, b] = [itemFromAppliance(byId('nespresso-pixie'), {placement}), itemFromAppliance(byId('nespresso-pixie'), {placement})];
    expect(a.id).not.toBe(b.id);
    expect(a.groupId).toBe(a.id);
    expect(new Date(a.collectedAt).getTime()).toBeGreaterThan(0);
  });

  it('is refused for an id the catalogue lacks', () => {
    expect(() => itemFromAppliance('nespresso-nothing', {placement})).toThrow(/nespresso-nothing/);
  });

  it('leaves its address empty for a model with no checked page, as a piece entered by hand', () => {
    const bare = applianceOfModel({...BRAND_MODELS.find((model) => model.id === 'nespresso-pixie')!, productUrl: undefined});
    const item = itemFromAppliance(bare, {placement});
    expect(item.url).toBe('');
    expect(applianceOfItem(item)?.appliance.id).toBe('nespresso-pixie');
  });

  // The point of it all: every model, in every colour, is taken by the matcher for itself, so the views draw its 3D
  // model in the colour chosen, at its size.
  const everyChoice: (readonly [Appliance, string | null])[] = APPLIANCES.flatMap((entry): (readonly [Appliance, string | null])[] =>
    (entry.finishes.length ? entry.finishes.map((finish) => [entry, finish.name] as const) : [[entry, null] as const]));

  it.each(everyChoice.map(([entry, finish]) => [entry.id + (finish ? ` in ${finish}` : ''), entry.id, finish] as const))('%s is matched as itself', (_label, id, finish) => {
    const entry = byId(id);
    const item = itemFromAppliance(entry, {finish, placement});
    expect(builtInModelOf(item)?.id, item.name).toBe(id);
    const read = applianceOfItem(item);
    expect(read?.appliance.id, item.name).toBe(id);
    expect(read?.finish?.name ?? null, item.name).toBe(entry.finishes.length ? finish : null);
    expect(item.dimensions).toEqual(entry.size);
    expect(item.url).toBe(entry.productUrl);
  });

  it('is matched for the whole catalogue, 25 models and every colour', () => {
    expect(everyChoice.length).toBeGreaterThanOrEqual(56);
    expect(new Set(everyChoice.map(([entry]) => entry.id)).size).toBe(25);
  });

  it('is matched by its name alone, as a copy of it is once the address is changed', () => {
    for (const [entry, finish] of everyChoice) {
      const item = itemFromAppliance(entry, {finish, placement});
      const read = applianceOfItem({name: item.name});
      expect(read?.appliance.id, item.name).toBe(entry.id);
      expect(read?.finish?.name ?? null, item.name).toBe(entry.finishes.length ? finish : null);
    }
  });

  it('is named by brand, model and colour', () => {
    expect(applianceItemName(byId('avent-scf293'), null)).toBe('Philips Avent Premium steriliser and dryer');
    expect(applianceItemName(byId('nespresso-vertuo-creatista'), chosenFinish(byId('nespresso-vertuo-creatista'), 'Black Truffle'))).toBe('Nespresso Vertuo Creatista Black Truffle');
    expect(applianceItemName(byId('nespresso-citiz'), chosenFinish(byId('nespresso-citiz'), 'Silver'))).toBe('Nespresso CitiZ Silver');
    // Every name of the catalogue today says it plain, with no part number or code added.
    for (const [entry, finish] of everyChoice) {
      expect(applianceItemName(entry, chosenFinish(entry, finish))).toBe([entry.brand, entry.name, finish].filter(Boolean).join(' '));
    }
  });

  it('adds a part number, else a code, after the name where the name alone would not be taken for the model', () => {
    // A model whose name the matcher would not know (a new product's, say), by its part number...
    const next = byId('nespresso-vertuo-next');
    const unnamed = {...next, name: 'Next'};
    expect(applianceItemName(unnamed, chosenFinish(unnamed, 'Dark Grey'))).toBe('Nespresso Next Dark Grey (ENV120)');
    // (A Philips address holds the part number, so with its page the name alone needs none.)
    expect(applianceItemName({...byId('avent-scf293'), name: 'Steriliser'}, null)).toBe('Philips Avent Steriliser');
    expect(applianceItemName({...byId('avent-scf293'), name: 'Steriliser', productUrl: null}, null)).toBe('Philips Avent Steriliser (SCF293)');
    // ...and one with no part number, by its seller's code for the colour.
    const mini = {...byId('nespresso-pixie'), name: 'Mini'};
    expect(applianceItemName(mini, chosenFinish(mini, 'Titan'))).toBe('Nespresso Mini Titan (C62-GB-TI)');
    const item = itemFromAppliance(mini, {finish: 'Titan', placement});
    expect(applianceOfItem(item)).toMatchObject({appliance: {id: 'nespresso-pixie'}, finish: {name: 'Titan'}});
  });
});
