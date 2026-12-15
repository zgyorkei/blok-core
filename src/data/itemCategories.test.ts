/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// What a product's name, and its footprint, make it (itemCategories.ts): the
// hanging chair beside the armchair, saucers and pots by their shape, and the
// sizes a hanging chair's page gives.
import {describe, expect, it} from 'vitest';

import {asShallowDish, classifyItem, resolveDimensions} from './itemCategories';

describe('classifyItem', () => {
  it('tells a hanging chair from an armchair', () => {
    expect(classifyItem('Pinamar függőfotel polirattanból barna-zöld')).toBe('hangingChair');
    expect(classifyItem('Függő fotel állvánnyal')).toBe('hangingChair');
    expect(classifyItem('Hanging egg chair with stand')).toBe('hangingChair');
    expect(classifyItem('Tojásfotel rattan')).toBe('hangingChair');
    expect(classifyItem('STRANDMON fotel')).toBe('armchair');
    expect(classifyItem('Függő kaspó 25 cm')).toBe('potRound');
  });

  it('does not take what a product comes without for what it is', () => {
    expect(classifyItem('Makita DHP485Z Akkumulátoros ütvefúró és csavarozó, 18 V, Akku és töltő nélkül, Fekete/Kék', 'industrial')).toBe('generic');
    expect(classifyItem('Cordless drill, without battery and charger', 'industrial')).toBe('generic');
    expect(classifyItem('Akkuschrauber ohne Akku', 'industrial')).toBe('generic');
    expect(classifyItem('Vezeték nélküli töltő 15 W')).toBe('chargingDock');
    expect(classifyItem('Makita DHP485Z akkus ütvefúró')).toBe('generic');
    expect(classifyItem('Samsung 55" Smart TV')).toBe('tv');
  });

  it('knows a bird feeder, its house and roof notwithstanding', () => {
    expect(
      classifyItem('dobar 48100FSC Bird Feeder with Stand, Wooden Bird Feeder with Bitumen Shingle Roof, Bird House with Tripod Stand, Bird Villa for Garden/Patio/Balcony, Green, 44 x 44 x 101 cm'),
    ).toBe('birdFeeder');
    expect(classifyItem('Madáretető állvánnyal, fa')).toBe('birdFeeder');
  });

  it('knows a dog house', () => {
    expect(classifyItem('Lapostetős kutyaház fából')).toBe('dogHouse');
    expect(classifyItem('Flat roof dog kennel, natural wood')).toBe('dogHouse');
  });

  it('makes a planter or saucer rectangular when its footprint is oblong and its name does not say round', () => {
    expect(classifyItem('Deroma Standard cserépalátét 52 cm terrakotta')).toBe('potBowlRound');
    expect(classifyItem('Deroma Standard cserépalátét 52 cm terrakotta', 'domestic', {width: 0.53, depth: 0.22})).toBe('potBowlRect');
    expect(classifyItem('Virágcserép 60 cm', 'domestic', {width: 0.6, depth: 0.2})).toBe('potRect');
    expect(classifyItem('Cserépalátét agyag 41 cm', 'domestic', {width: 0.41, depth: 0.38})).toBe('potBowlRound');
    expect(classifyItem('Kerek cserépalátét 50 cm', 'domestic', {width: 0.5, depth: 0.22})).toBe('potBowlRound');
    // "dekor" holds "kor" (round, kör), but does not say it.
    expect(classifyItem('Dekor cserépalátét 52 cm', 'domestic', {width: 0.53, depth: 0.22})).toBe('potBowlRect');
  });

  it('reads a saucer whose page swaps its depth and height as the round dish it is', () => {
    // OBI: "szélesség 21,1 cm, mélység 3,0 cm, magasság 21,1 cm".
    const swapped = {width: 0.211, depth: 0.03, height: 0.211};
    expect(classifyItem('Deroma cserépalátét agyag 19 cm terrakotta', 'domestic', swapped)).toBe('potBowlRound');
    expect(resolveDimensions('potBowlRound', swapped).dimensions).toEqual({width: 0.211, depth: 0.211, height: 0.03});
    // The oblong one, its sizes the right way round, stays rectangular.
    expect(classifyItem('Deroma Standard cserépalátét 52 cm terrakotta', 'domestic', {width: 0.53, depth: 0.22, height: 0.041})).toBe('potBowlRect');
  });

  it('leaves a saucer page that gives the pot’s height as it is', () => {
    expect(asShallowDish({width: 0.4, depth: 0.38, height: 0.44})).toEqual({width: 0.4, depth: 0.38, height: 0.44});
  });
});

describe('resolveDimensions for a hanging chair', () => {
  it('stands it up, whatever order the page writes its sizes in', () => {
    expect(resolveDimensions('hangingChair', {width: 2.07, depth: 1.03, height: 1.03}).dimensions).toEqual({width: 1.03, depth: 1.03, height: 2.07});
  });

  it('takes a page that gives under 1.4 m as giving the basket, and adds the stand', () => {
    expect(resolveDimensions('hangingChair', {depth: 1.13, height: 1.13}).dimensions).toEqual({width: 1.03, depth: 1.13, height: 2});
  });

  it('leaves other types as they come', () => {
    expect(resolveDimensions('armchair', {width: 2.07, depth: 1.03, height: 1.03}).dimensions).toEqual({width: 2.07, depth: 1.03, height: 1.03});
  });
});
