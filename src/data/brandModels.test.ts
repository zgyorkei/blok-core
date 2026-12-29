/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Which built-in model a product is (BLOK.MODELS.AVENT): its part number first, with any regional suffix,
// in its name, its page's address or the offer it was chosen from; then its name with its brand. Which one the
// views draw: none switched off, a designed piece's or its maker's own first. Its type is read from its name in
// English and Hungarian, and a piece drawn by a built-in model is not queued for one made from its photo.
import {describe, expect, it} from 'vitest';

import {Item} from '../types/items';
import {OfferSummary} from '../types/vendors';
import {BRAND_MODELS, brandFinishOf, brandModelOf, builtInModelOf, describeBrandSize, foldName} from './brandModels';
import {classifyItem} from './itemCategories';
import {productsWithoutModel} from './modelQueue';

const piece = (patch: Partial<Item>): Item => ({
  id: 'p', groupId: 'p', url: '', name: '', category: 'generic', dimensions: {width: 0.3, depth: 0.2, height: 0.4},
  dimensionsEstimated: false, dimensionConfidence: 'high', placement: {x: 0, y: 0, rotation: 0}, collectedAt: '2026-12-23T00:00:00Z',
  ...patch,
});
const idOf = (patch: Partial<Item>) => brandModelOf(piece(patch))?.id ?? null;

describe('a product’s built-in model, by its part number', () => {
  it.each([
    ['Philips Avent SCF293/01 elektromos gőzsterilizáló és szárító', 'avent-scf293'],
    ['Avent SCF293/00 steriliser', 'avent-scf293'],
    ['Philips SCF29302', 'avent-scf293'],
    ['Avent SCF 293-02', 'avent-scf293'],
    ['SCF291/00 Advanced sterilizer', 'avent-scf291'],
    ['Philips Avent SCF284/03 3-in-1', 'avent-scf284'],
    ['Philips Avent SCF358/00 cumisüveg-melegítő', 'avent-scf358'],
    ['Philips Avent SCF355/07 gyors cumisüveg-melegítő', 'avent-scf355'],
    ['Philips Avent SCF359/20', 'avent-scf359'],
    ['Philips Avent SCF883/01 4 az 1-ben bébiétel-készítő', 'avent-scf883'],
    ['Philips Avent SCF885/01 Premium 4-in-1 Steamer Blender', 'avent-scf883'],
  ])('%s is %s', (name, id) => {
    expect(idOf({name})).toBe(id);
  });

  it('takes any regional suffix of a part, listed or not, and reads it in the page’s address too', () => {
    expect(idOf({name: 'Avent SCF293/77'})).toBe('avent-scf293');
    expect(idOf({name: 'Steriliser', url: 'https://www.philips.co.uk/c-p/SCF293_01/avent-steriliser'})).toBe('avent-scf293');
  });

  it('reads the part number of the offer it was chosen from', () => {
    const chosen = {mpn: 'SCF355/09', brand: 'Philips', name: 'Cumisüveg-melegítő'} as OfferSummary;
    expect(idOf({name: 'Cumisüveg-melegítő', sourcing: {chosen} as Item['sourcing']})).toBe('avent-scf355');
  });

  it('is not fooled by a longer number or another product', () => {
    expect(idOf({name: 'Philips SCF2930'})).toBeNull();
    expect(idOf({name: 'Philips SCF2931/01'})).toBeNull();
    expect(idOf({name: 'XSCF293'})).toBeNull();
    expect(idOf({name: 'Philips Avent SCF281/02 microwave steam steriliser'})).toBeNull();
  });
});

describe('a product’s built-in model, by its name', () => {
  it.each([
    ['Philips Avent Premium steriliser and dryer', 'avent-scf293'],
    ['Philips Avent gőzsterilizáló és szárító', 'avent-scf293'],
    ['Philips Avent Advanced electric steam steriliser', 'avent-scf291'],
    ['Philips Avent 3-in-1 electric steam steriliser', 'avent-scf284'],
    ['Philips Avent 2-in-1 Warmer & Sterilizer Premium', 'avent-scf359'],
    ['Philips Avent Premium fast bottle warmer', 'avent-scf358'],
    ['Philips Avent Fast bottle warmer', 'avent-scf355'],
    ['Philips Avent 4 in 1 healthy baby food maker', 'avent-scf883'],
  ])('%s is %s', (name, id) => {
    expect(idOf({name})).toBe(id);
  });

  it('needs the brand, in the name or the offer', () => {
    expect(idOf({name: 'Premium steriliser and dryer'})).toBeNull();
    expect(idOf({name: 'Tommee Tippee Advanced steriliser'})).toBeNull();
    const chosen = {mpn: null, brand: 'Philips Avent', name: 'Premium fast bottle warmer'} as OfferSummary;
    expect(idOf({name: 'Premium fast bottle warmer', sourcing: {chosen} as Item['sourcing']})).toBe('avent-scf358');
  });

  it('matches no product it has no model of', () => {
    expect(idOf({name: 'Philips Avent Natural Response feeding bottle 260 ml'})).toBeNull();
    expect(idOf({name: 'Philips Airfryer XXL'})).toBeNull();
    expect(idOf({name: ''})).toBeNull();
  });

  it('folds "4-in-1", "4 in 1" and "4 az 1-ben" alike', () => {
    expect(foldName('4-in-1')).toBe('4in1');
    expect(foldName('4 in 1')).toBe('4in1');
    expect(foldName('4 az 1-ben')).toBe('4in1');
  });
});

describe('the built-in model the views draw', () => {
  const steriliser = {name: 'Philips Avent SCF293/01'};
  it('is the match, in place of one made from the photo', () => {
    const photoModel = {file: 'm.glb', source: 'p.jpg', turn: 0, use: true, maker: 'TripoSR', createdAt: '', style: 'outline' as const};
    expect(builtInModelOf(piece({...steriliser, model: photoModel}))?.id).toBe('avent-scf293');
  });

  it('is none when switched off, for a designed piece, or while its maker’s own model is in use', () => {
    expect(builtInModelOf(piece({...steriliser, builtInModelOff: true}))).toBeNull();
    expect(builtInModelOf(piece({...steriliser, design: {id: 'd', version: 1}}))).toBeNull();
    const makers = {file: 'm.glb', source: 'p.jpg', turn: 0, use: true, maker: 'philips.com', createdAt: '', style: 'product' as const};
    expect(builtInModelOf(piece({...steriliser, model: makers}))).toBeNull();
    expect(builtInModelOf(piece({...steriliser, model: {...makers, use: false}}))?.id).toBe('avent-scf293');
  });

  it('leaves the piece out of the model queue', () => {
    const appearance = {source: 'p.jpg', version: 1, kind: 'cutout' as const, cutoutFile: 'c.png', aspect: 1, colours: []};
    const photographed = (name: string) => piece({id: name, name, imageFile: 'p.jpg', appearance});
    expect(productsWithoutModel([photographed('Philips Avent SCF293/01')])).toEqual([]);
    expect(productsWithoutModel([{...photographed('Philips Avent SCF293/01'), builtInModelOff: true}])).toHaveLength(1);
  });
});

describe('the library', () => {
  it('has unique ids and parts, each entry sized and sourced', () => {
    expect(new Set(BRAND_MODELS.map((model) => model.id)).size).toBe(BRAND_MODELS.length);
    const parts = BRAND_MODELS.flatMap((model) => model.parts);
    expect(new Set(parts).size).toBe(parts.length);
    for (const model of BRAND_MODELS) {
      expect(model.size.width * model.size.depth * model.size.height).toBeGreaterThan(0);
      expect(model.source).toMatch(/philips|nespresso/);
      // Every variant listed is matched to its own model, by its part number or its seller's code.
      for (const variant of model.variants) expect(idOf({name: variant}), variant).toBe(model.id);
      // A colour's codes name its own model, and one of them is the colour its file holds.
      for (const entry of model.finishes ?? []) {
        expect(entry.body).toMatch(/^#[0-9a-f]{6}$/);
        expect(entry.words.length).toBeGreaterThan(0);
      }
    }
    expect(describeBrandSize(BRAND_MODELS.find((model) => model.id === 'avent-scf293')!)).toBe('304 × 191 × 378 mm');
  });
});

// The maker's page of each model (BLOK.CORE.APPLIANCES-CATALOGUE), checked to load on 29 December 2026: the address
// an item made from the model keeps, which the Appliances menu links to.
describe('a model’s product page', () => {
  const withPage = BRAND_MODELS.filter((model) => model.productUrl);

  it('is held for every one of the 25 models, each on its maker’s own site, each its own', () => {
    expect(BRAND_MODELS).toHaveLength(25);
    expect(withPage).toHaveLength(25);
    const urls = withPage.map((model) => model.productUrl!);
    expect(new Set(urls).size).toBe(urls.length);
    for (const model of BRAND_MODELS) {
      const url = new URL(model.productUrl!);
      expect(url.protocol, model.id).toBe('https:');
      expect(url.search + url.hash, model.id).toBe('');
      expect(url.hostname, model.id).toBe(model.id.startsWith('avent-') ? 'www.philips.co.uk' : 'www.nespresso.com');
      expect(url.pathname, model.id).toMatch(model.id.startsWith('avent-') ? /^\/c-p\/[A-Z0-9]+_\d{2}\/[a-z0-9-]+$/ : /^\/uk\/en\/order\/(machines|accessories)\/(vertuo|original)\/[a-z0-9-]+$/);
    }
  });

  it('has a Philips address that holds the model’s own part number and one of its listed variants', () => {
    for (const model of BRAND_MODELS.filter((entry) => entry.id.startsWith('avent-'))) {
      const code = /\/c-p\/([A-Z0-9]+_\d{2})\//.exec(model.productUrl!)![1];
      expect(model.variants, model.id).toContain(code.replace('_', '/'));
      // The address alone names the model: a piece with only it is that model.
      expect(brandModelOf({name: '', url: model.productUrl}), model.id).toBe(model);
    }
  });

  it('is the page of the newer part where the one first listed is discontinued, and of the part listed first where two share a page name', () => {
    const page = (id: string) => BRAND_MODELS.find((model) => model.id === id)?.productUrl;
    expect(page('avent-scf284')).toBe('https://www.philips.co.uk/c-p/SCF284_02/avent-3-in-1-electric-steam-steriliser');
    expect(page('avent-scf883')).toBe('https://www.philips.co.uk/c-p/SCF883_02/4-in-1-healthy-baby-food-maker');
    expect(page('nespresso-vertuo-plus')).toBe('https://www.nespresso.com/uk/en/order/machines/vertuo/vertuo-plus-cherry-red-d');
  });
});

describe('a baby appliance’s type, from its name', () => {
  it.each([
    ['Philips Avent Premium steriliser and dryer', 'bottleSteriliser'],
    ['Avent electric steam sterilizer', 'bottleSteriliser'],
    ['Philips Avent elektromos gőzsterilizáló', 'bottleSteriliser'],
    ['Cumisüveg sterilizáló és szárító', 'bottleSteriliser'],
    ['Philips Avent Fast bottle warmer', 'bottleWarmer'],
    ['2-in-1 Warmer & Sterilizer Premium', 'bottleWarmer'],
    ['Philips Avent gyors cumisüveg-melegítő', 'bottleWarmer'],
    ['Cumisüveg melegítő', 'bottleWarmer'],
    ['Philips Avent 4-in-1 healthy baby food maker', 'babyFoodMaker'],
    ['Premium steamer and blender', 'babyFoodMaker'],
    ['Philips Avent 4 az 1-ben bébiétel-készítő', 'babyFoodMaker'],
    ['Bébiétel készítő pároló-turmixgép', 'babyFoodMaker'],
  ])('%s is a %s', (name, category) => {
    expect(classifyItem(name)).toBe(category);
  });

  it('leaves a tumble dryer and a hand sanitiser what they were', () => {
    expect(classifyItem('Bosch condenser tumble dryer')).toBe('appliance');
    expect(classifyItem('Kézfertőtlenítő gél 500 ml')).not.toMatch(/bottle/);
  });
});

// Nespresso's home capsule machines and Aeroccino frothers (BLOK.MODELS.NESPRESSO): a maker's part number, with a
// colour after it as De'Longhi and Krups write them; Nespresso's own code, only as it writes it; else the name.
describe('a Nespresso machine’s built-in model, by its part number or code', () => {
  it.each([
    ["De'Longhi Nespresso Vertuo Next ENV120.GY", 'nespresso-vertuo-next'],
    ['Krups Nespresso XN9101 Vertuo Next', 'nespresso-vertuo-next'],
    ['Krups XN910B10', 'nespresso-vertuo-next'],
    ["De'Longhi ENV90.B", 'nespresso-vertuo-pop'],
    ['Krups XN9201', 'nespresso-vertuo-pop'],
    ['Vertuo Next GDV1-GB-GR-NE2', 'nespresso-vertuo-next'],
    ['Vertuo Pop GDV2-GB-BK-NE2', 'nespresso-vertuo-pop'],
    ['GCV6-GB-TI-NE', 'nespresso-vertuo-pop-plus'],
    ['Krups XN903140 VertuoPlus', 'nespresso-vertuo-plus'],
    ['Krups XN9408G0', 'nespresso-vertuo-up'],
    ['Sage SVE850BSS4GUK1', 'nespresso-vertuo-creatista'],
    ["De'Longhi EN510.W", 'nespresso-lattissima-one'],
    ["De'Longhi EN640.B", 'nespresso-gran-lattissima'],
    ["De'Longhi EN85.B Essenza Mini", 'nespresso-essenza-mini'],
    ['Essenza Mini C30-ME-CM-NE2', 'nespresso-essenza-mini'],
    ['Pixie D62-ME-SI-NE', 'nespresso-pixie'],
    ['Citiz D113-GB-PK-MX', 'nespresso-citiz'],
    ['Citiz&Milk D123-ME-BK-NE2', 'nespresso-citiz-milk'],
    ['Aeroccino 4192-GB-SI-NE2', 'nespresso-aeroccino4'],
  ])('%s is %s', (name, id) => {
    expect(idOf({name})).toBe(id);
  });

  it('reads a seller’s short code only as it writes it, and no longer number', () => {
    expect(idOf({name: 'Canon C30 camera'})).toBeNull();
    expect(idOf({name: 'Pixel D62 adapter'})).toBeNull();
    expect(idOf({name: 'EN850 standard'})).toBeNull();
    expect(idOf({name: 'ENV1200'})).toBeNull();
  });
});

describe('a Nespresso machine’s built-in model, by its name', () => {
  it.each([
    ['Nespresso Vertuo Next kapszulás kávéfőző, sötétszürke', 'nespresso-vertuo-next'],
    ['Nespresso Vertuo Pop Coffee Machine, Candy Pink', 'nespresso-vertuo-pop'],
    ['Nespresso Vertuo Pop+ Titan', 'nespresso-vertuo-pop-plus'],
    ['Nespresso Vertuo Pop Plus', 'nespresso-vertuo-pop-plus'],
    ['Krups Nespresso VertuoPlus', 'nespresso-vertuo-plus'],
    ['Nespresso Vertuo Up, Ocean Blue', 'nespresso-vertuo-up'],
    ['Nespresso Vertuo Lattissima', 'nespresso-vertuo-lattissima'],
    ['Sage Nespresso Vertuo Creatista', 'nespresso-vertuo-creatista'],
    ['Nespresso Essenza Mini', 'nespresso-essenza-mini'],
    ['Nespresso Original Pixie Titan', 'nespresso-pixie'],
    ['Nespresso CitiZ Platinum', 'nespresso-citiz-platinum'],
    ['Nespresso CitiZ&Milk', 'nespresso-citiz-milk'],
    ['Nespresso CitiZ, Rose Pink', 'nespresso-citiz'],
    ["De'Longhi Lattissima One", 'nespresso-lattissima-one'],
    ["De'Longhi Gran Lattissima", 'nespresso-gran-lattissima'],
    ['Sage Creatista Plus', 'nespresso-creatista-plus'],
    ['Sage Creatista Pro', 'nespresso-creatista-pro'],
    ['Pixie Titanium + Aeroccino3 Black (Nespresso)', 'nespresso-pixie'],
    ['Nespresso Aeroccino4 Milk Frother', 'nespresso-aeroccino4'],
    ['Nespresso Aeroccino 3 tejhabosító', 'nespresso-aeroccino3'],
  ])('%s is %s', (name, id) => {
    expect(idOf({name})).toBe(id);
  });

  it('does not take a Vertuo Next for a Pop, or the other way round', () => {
    expect(idOf({name: 'Nespresso Vertuo Next'})).toBe('nespresso-vertuo-next');
    expect(idOf({name: 'Nespresso Vertuo Pop'})).toBe('nespresso-vertuo-pop');
    expect(idOf({name: 'Nespresso Vertuo Pop+'})).toBe('nespresso-vertuo-pop-plus');
    expect(idOf({name: 'Nespresso VertuoPlus'})).toBe('nespresso-vertuo-plus');
  });

  it('needs the brand, and matches no other maker’s machine', () => {
    expect(idOf({name: 'Essenza Mini'})).toBeNull();
    expect(idOf({name: 'Sage Barista Express'})).toBeNull();
    expect(idOf({name: 'Krups Dolce Gusto Mini Me'})).toBeNull();
    const chosen = {mpn: null, brand: 'Nespresso', name: 'Essenza Mini'} as OfferSummary;
    expect(idOf({name: 'Essenza Mini', sourcing: {chosen} as Item['sourcing']})).toBe('nespresso-essenza-mini');
  });
});

describe('the colour a Nespresso machine is sold in', () => {
  const finishOf = (name: string) => {
    const item = piece({name});
    return brandFinishOf(item, brandModelOf(item)!)?.name ?? null;
  };
  it.each([
    ['Vertuo Next GDV1-GB-GR-NE2', 'Dark Grey'],
    ['Nespresso Vertuo Next Coffee Machine, Light Grey', 'Light Grey'],
    ['Nespresso Vertuo Next kapszulás kávéfőző, fehér', 'White'],
    ['Nespresso Vertuo Next kapszulás kávéfőző, sötétszürke', 'Dark Grey'],
    ['Nespresso Vertuo Next Premium Coffee Machine, Black Chrome', 'Black Chrome'],
    ['Nespresso Vertuo Next Coffee Machine, Matt Black', 'Matt Black'],
    ['Sage SVE850BTR4GUK1', 'Black Truffle'],
    ["De'Longhi EN510.W", 'White'],
    ['Nespresso Vertuo Pop, Mango Yellow', 'Mango Yellow'],
    ['Nespresso CitiZ D113-GB-PK-MX', 'Rose Pink'],
    ['Nespresso Essenza Mini, krém', 'Matte Cream'],
  ])('%s is %s', (name, finish) => {
    expect(finishOf(name)).toBe(finish);
  });

  it('is none when its name says none, a word inside another is no colour, and a one-colour product has none', () => {
    expect(finishOf('Nespresso Vertuo Next')).toBeNull();
    expect(finishOf('Nespresso CitiZ, coloured')).toBeNull();
    expect(finishOf('Nespresso Aeroccino4')).toBeNull();
    expect(finishOf('Philips Avent SCF293/01')).toBeNull();
  });
});

describe('a coffee machine’s and a milk frother’s type, from its name', () => {
  it.each([
    ['Nespresso Vertuo Next coffee machine', 'coffeeMachine'],
    ['Nespresso Essenza Mini kapszulás kávéfőző', 'coffeeMachine'],
    ['Kávéfőző', 'coffeeMachine'],
    ['Krups Nespresso CitiZ&Milk', 'coffeeMachine'],
    ['Pixie Titanium + Aeroccino3 Black', 'coffeeMachine'],
    ['Capsule machine', 'coffeeMachine'],
    ['Nespresso Aeroccino 3 tejhabosító', 'milkFrother'],
    ['Aeroccino4 Milk Frother', 'milkFrother'],
    ['Elektromos tejhabosító', 'milkFrother'],
  ])('%s is a %s', (name, category) => {
    expect(classifyItem(name)).toBe(category);
  });

  it('leaves a coffee table a coffee table', () => {
    expect(classifyItem('Oak coffee table')).toBe('coffeeTable');
  });
});
