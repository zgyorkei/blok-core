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
import {BRAND_MODELS, brandModelOf, builtInModelOf, describeBrandSize, foldName} from './brandModels';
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
      expect(model.source).toMatch(/philips/);
      expect(model.variants.every((variant) => model.parts.some((part) => variant.startsWith(`${part}/`)))).toBe(true);
    }
    expect(describeBrandSize(BRAND_MODELS.find((model) => model.id === 'avent-scf293')!)).toBe('304 × 191 × 378 mm');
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
