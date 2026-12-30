/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// The appliance menu's picture (BLOK.CORE.APPLIANCES-CATALOGUE): a vector drawing per kind of appliance, at the
// model's proportions, in the colour chosen, as an SVG string that stands alone.
import {describe, expect, it} from 'vitest';

import {APPLIANCES, applianceById} from './applianceCatalogue';
import {applianceThumbnail, thumbnailKind} from './applianceThumbnail';

const byId = (id: string) => applianceById(id)!;

describe('the kind of drawing', () => {
  it.each([
    ['nespresso-vertuo-next', 'vertuo'],
    ['nespresso-vertuo-pop', 'vertuo'],
    ['nespresso-vertuo-creatista', 'vertuo-milk'],
    ['nespresso-vertuo-lattissima', 'vertuo-milk'],
    ['nespresso-essenza-mini', 'original'],
    ['nespresso-citiz', 'original'],
    ['nespresso-citiz-milk', 'original-milk'],
    ['nespresso-gran-lattissima', 'original-milk'],
    ['nespresso-creatista-pro', 'original-milk'],
    ['nespresso-aeroccino3', 'frother'],
    ['avent-scf358', 'warmer'],
    ['avent-scf359', 'warmer'],
    ['avent-scf293', 'steriliser'],
    ['avent-scf883', 'blender'],
  ])('%s is drawn as %s', (id, kind) => {
    expect(thumbnailKind(byId(id))).toBe(kind);
  });
});

describe('the picture', () => {
  it('is an SVG of its own for every appliance, in 100 × 100 units, with no script, link or number out of range', () => {
    for (const entry of APPLIANCES) {
      const svg = applianceThumbnail(entry);
      expect(svg, entry.id).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 100 100" aria-hidden="true">.*<\/svg>$/);
      expect(svg, entry.id).not.toMatch(/NaN|Infinity|undefined|<script|href=|\son[a-z]+=/);
      expect((svg.match(/<svg/g) ?? []).length).toBe(1);
    }
  });

  it('is drawn in the colour given, else the appliance’s own', () => {
    const next = byId('nespresso-vertuo-next');
    expect(applianceThumbnail(next)).toContain(next.swatch);
    const grey = applianceThumbnail(next, {swatch: '#696868'});
    expect(grey).toContain('stop-color="#696868"');
    expect(grey).not.toContain(next.swatch);
    expect(applianceThumbnail(next, {swatch: '#696868'})).toBe(grey);
  });

  it('gives two colours of one model gradients that do not collide in one page', () => {
    const next = byId('nespresso-vertuo-next');
    const gradient = (svg: string) => /linearGradient id="([^"]+)"/.exec(svg)![1];
    const [a, b] = [applianceThumbnail(next, {swatch: '#696868'}), applianceThumbnail(next, {swatch: '#ffffff'})];
    expect(gradient(a)).not.toBe(gradient(b));
    expect(a).toContain(`url(#${gradient(a)})`);
    expect(gradient(applianceThumbnail(next, {swatch: '#696868'}))).toBe(gradient(a));
    expect(gradient(applianceThumbnail(byId('nespresso-vertuo-pop'), {swatch: '#696868'}))).not.toBe(gradient(a));
  });

  it('keeps the model’s proportions: the longer side fills the share given, the other follows the size', () => {
    const tall = applianceThumbnail(byId('avent-scf293'));
    const tallBox = /<g transform="translate\(([\d.]+) ([\d.]+)\)">/.exec(tall)!;
    // 378 mm tall fills 82 units; 304 mm wide is 82 * 304 / 378 = 65.95 units, so it starts at (100 - 65.95) / 2.
    expect(Number(tallBox[1])).toBeCloseTo((100 - (82 * 304) / 378) / 2, 1);
    expect(Number(tallBox[2])).toBeCloseTo(95 - 82, 1);
    const small = applianceThumbnail(byId('avent-scf293'), {fill: 40});
    const smallBox = /<g transform="translate\(([\d.]+) ([\d.]+)\)">/.exec(small)!;
    expect(Number(smallBox[2])).toBeCloseTo(95 - 40, 1);
    expect(small).not.toBe(tall);
  });

  it('draws a colour that is no hex as the appliance’s own', () => {
    const next = byId('nespresso-vertuo-next');
    expect(applianceThumbnail(next, {swatch: 'red; fill:url(javascript:alert(1))'})).toBe(applianceThumbnail(next));
    expect(applianceThumbnail(next, {swatch: '#ABCDEF'})).toBe(applianceThumbnail(next, {swatch: '#abcdef'}));
  });

  it('draws a milk jug beside a machine that has one, and none beside one that has not', () => {
    const jug = 'fill="#f4f6f8"';
    expect(applianceThumbnail(byId('nespresso-vertuo-creatista'))).toContain(jug);
    expect(applianceThumbnail(byId('nespresso-citiz-milk'))).toContain(jug);
    expect(applianceThumbnail(byId('nespresso-vertuo-next'))).not.toContain(jug);
    expect(applianceThumbnail(byId('nespresso-pixie'))).not.toContain(jug);
  });
});
