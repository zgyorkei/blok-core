/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// BLOK.LIGHTS.SPECS: what a lamp's product page says about its light, read by electron/scraper/lighting.cjs
// through the real extractFromHarvest. No page is fetched: each fixture is a saved snapshot of what the
// collector's harvest gathered (JSON, with JavaScript off and the network blocked when it was taken), so the
// test runs the very code the item collector runs, on the very page text, without a browser.
//
//  - kabomba-hu / kabomba-en: the IKEA KABOMBA ceiling lamp in Hungarian and in English (60485278)
//  - pilskott-hu / pilskott-en: the IKEA PILSKOTT smart pendant lamp, both languages (30477878)
//  - kallax-hu: a bookcase, a page with no lighting data at all
//
// The rules under test: structured data first and text second, a unit required in page text, a denial never
// read as a claim, a ceiling ("up to", "max") never read as the lamp's own figure, and a figure the page does
// not state left null (shown as "not given"), never guessed.
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {describe, expect, it} from 'vitest';

const require = createRequire(import.meta.url);
const {extractFromHarvest} = require('../../electron/scraper/extract.cjs') as typeof import('../../electron/scraper/extract.cjs');
const {readLighting, readQuantity, toNumber, FIELDS} = require('../../electron/scraper/lighting.cjs') as typeof import('../../electron/scraper/lighting.cjs');

// What the lighting reader gives for one field: a value (with a high end for a range) and where on the page it came from, or null.
type Reading = {value: unknown; max?: number; source: string} | null;
type Lighting = Record<string, Reading>;

interface Fixture {
  url: string;
  harvest: Record<string, unknown>;
}

const fixture = (name: string): Fixture => JSON.parse(readFileSync(new URL(`./fixtures/lighting/${name}.json`, import.meta.url), 'utf8')) as Fixture;

const lightingOf = (name: string) => {
  const {url, harvest} = fixture(name);
  return extractFromHarvest(harvest, url).lighting as Lighting;
};

/** The kallax page's harvest with its own structured data and text swapped out, to test one signal alone. */
function pageWith(overrides: Record<string, unknown>) {
  const {url, harvest} = fixture('kallax-hu');
  const bare = {
    ...harvest,
    jsonLd: [],
    rows: [],
    features: [],
    descriptionLines: [],
    specText: '',
    bodyText: '',
    meta: {},
    h1: '',
    title: '',
  };
  return extractFromHarvest({...bare, ...overrides}, url).lighting as Lighting;
}

const product = (additionalProperty: unknown[]) => [{'@context': 'https://schema.org', '@type': 'Product', name: 'A lamp', additionalProperty}];

const EMPTY = {lumen: null, kelvin: null, watt: null, dimmable: null, smart: null, lightSources: null, distribution: null, beamAngle: null};

describe('the lighting data of the IKEA pages', () => {
  it('reads the KABOMBA ceiling lamp from its Hungarian page', () => {
    expect(lightingOf('kabomba-hu')).toEqual({
      ...EMPTY,
      lumen: {value: 1600, source: 'row: fényáram'},
      kelvin: {value: 2700, source: 'row: színhőmérséklet'},
      watt: {value: 21, source: 'row: Teljesítmény'},
      distribution: {value: 'diffuse', source: 'description: "Szórt fény"'},
    });
  });

  it('reads the same figures from its English page', () => {
    expect(lightingOf('kabomba-en')).toEqual({
      ...EMPTY,
      lumen: {value: 1600, source: 'row: Luminous flux'},
      kelvin: {value: 2700, source: 'row: Colour Temperature'},
      watt: {value: 21, source: 'row: Power'},
      distribution: {value: 'diffuse', source: 'description: "diffused light"'},
    });
  });

  it('reads the PILSKOTT pendant: flux, power, dimmable and smart, and no colour temperature (the page gives none)', () => {
    expect(lightingOf('pilskott-hu')).toEqual({
      ...EMPTY,
      lumen: {value: 1100, source: 'row: fényáram'},
      watt: {value: 16.5, source: 'row: Teljesítmény'},
      dimmable: {value: true, source: 'feature: "szabályozás"'},
      smart: {value: true, source: 'feature: "Matter kompatibilis"'},
    });
  });

  it('reads the PILSKOTT pendant from its English page', () => {
    expect(lightingOf('pilskott-en')).toEqual({
      ...EMPTY,
      lumen: {value: 1100, source: 'row: Luminous flux'},
      watt: {value: 16.5, source: 'row: Power'},
      dimmable: {value: true, source: 'feature: "dimming"'},
      smart: {value: true, source: 'feature: "Matter compatible"'},
    });
  });

  it('gives the same figures in both languages of a page', () => {
    for (const [hu, en] of [['kabomba-hu', 'kabomba-en'], ['pilskott-hu', 'pilskott-en']]) {
      const a = lightingOf(hu);
      const b = lightingOf(en);
      for (const field of ['lumen', 'kelvin', 'watt', 'dimmable', 'smart', 'distribution']) {
        expect(a[field]?.value ?? null).toEqual(b[field]?.value ?? null);
      }
    }
  });

  it('gives nothing for a page without lighting data: every field null, none guessed', () => {
    expect(lightingOf('kallax-hu')).toEqual(EMPTY);
  });

  it('is the same eight fields every time, each with a value and a source or null', () => {
    for (const name of ['kabomba-hu', 'kabomba-en', 'pilskott-hu', 'pilskott-en', 'kallax-hu']) {
      const lighting = lightingOf(name);
      expect(Object.keys(lighting)).toEqual(FIELDS);
      for (const entry of Object.values(lighting)) {
        if (entry) {
          expect(entry.value).not.toBeNull();
          expect(entry.source).toBeTruthy();
        }
      }
    }
  });

  it('does not read the "good to know" lines and the story of the page as claims about the lamp', () => {
    // The KABOMBA page tells of "dimmable KABOMBA wall lamps" and "not suitable for use with wired dimmers",
    // the PILSKOTT page of other smart products: none of it is this lamp's own word.
    expect(lightingOf('kabomba-hu').dimmable).toBeNull();
    expect(lightingOf('kabomba-en').dimmable).toBeNull();
    expect(lightingOf('kabomba-en').smart).toBeNull();
  });
});

describe('a value only in the structured data', () => {
  it('reads a labelled schema.org value with a unit code, the code saying the unit', () => {
    const lighting = pageWith({
      jsonLd: product([
        {'@type': 'PropertyValue', name: 'Luminous flux', value: 1100, unitCode: 'LUM'},
        {'@type': 'PropertyValue', name: 'Colour temperature', value: 2700, unitCode: 'KEL'},
        {'@type': 'PropertyValue', name: 'Power', value: 16.5, unitCode: 'WTT'},
        {'@type': 'PropertyValue', name: 'Beam angle', value: 36, unitCode: 'DD'},
      ]),
    });
    expect(lighting).toEqual({
      ...EMPTY,
      lumen: {value: 1100, source: 'json-ld: Luminous flux'},
      kelvin: {value: 2700, source: 'json-ld: Colour temperature'},
      watt: {value: 16.5, source: 'json-ld: Power'},
      beamAngle: {value: 36, source: 'json-ld: Beam angle'},
    });
  });

  it('reads a bare number under a label in structured data, where the label alone says what it is', () => {
    const lighting = pageWith({
      jsonLd: product([
        {name: 'Luminous flux', value: 800},
        {name: 'Colour temperature', value: 3000},
        {name: 'Power', value: 9},
      ]),
    });
    expect(lighting.lumen).toEqual({value: 800, source: 'json-ld: Luminous flux'});
    expect(lighting.kelvin).toEqual({value: 3000, source: 'json-ld: Colour temperature'});
    expect(lighting.watt).toEqual({value: 9, source: 'json-ld: Power'});
  });

  it('reads yes and no from true and false, a count of sources, and a throw named by its label', () => {
    const lighting = pageWith({
      jsonLd: product([
        {name: 'Dimmable', value: true},
        {name: 'Smart', value: false},
        {name: 'Number of light sources', value: 3},
        {name: 'Light distribution', value: 'Down'},
      ]),
    });
    expect(lighting.dimmable).toEqual({value: true, source: 'json-ld: Dimmable'});
    expect(lighting.smart).toEqual({value: false, source: 'json-ld: Smart'});
    expect(lighting.lightSources).toEqual({value: 3, source: 'json-ld: Number of light sources'});
    expect(lighting.distribution).toEqual({value: 'down', source: 'json-ld: Light distribution'});
  });

  it('puts the structured value before a row of the page that says something else', () => {
    const lighting = pageWith({
      jsonLd: product([{name: 'Luminous flux', value: 1100, unitCode: 'LUM'}]),
      rows: [['Luminous flux', '999 lm']],
    });
    expect(lighting.lumen).toEqual({value: 1100, source: 'json-ld: Luminous flux'});
  });

  it('finds nothing in structured data that carries no label of ours', () => {
    expect(pageWith({jsonLd: product([{name: 'Material', value: 'steel'}, {name: 'Weight', value: 2, unitCode: 'KGM'}])})).toEqual(EMPTY);
  });
});

describe('a figure on the page, in a row', () => {
  const rows = (...pairs: string[][]) => pageWith({rows: pairs});

  it('reads a figure that has its unit, in Hungarian and in English labels', () => {
    expect(rows(['Fényáram', '806 lumen'], ['Színhőmérséklet', '2700 K'], ['Teljesítmény', '9 W'])).toEqual({
      ...EMPTY,
      lumen: {value: 806, source: 'row: Fényáram'},
      kelvin: {value: 2700, source: 'row: Színhőmérséklet'},
      watt: {value: 9, source: 'row: Teljesítmény'},
    });
  });

  it('reads a figure with a group separator or a decimal comma', () => {
    const lighting = rows(['Luminous flux', '1 600 lm'], ['Power', '16,5 W']);
    expect(lighting.lumen!.value).toBe(1600);
    expect(lighting.watt!.value).toBe(16.5);
  });

  it('does not read a figure without its unit in the page (a bare number could be anything)', () => {
    expect(rows(['Luminous flux', '1100'], ['Power', '16'], ['Colour temperature', '2700'])).toEqual(EMPTY);
  });

  it('reads a range as its low end with the high end as max', () => {
    const lighting = rows(['Luminous flux', '800-1000 lm'], ['Colour temperature', '2200-4000 K']);
    expect(lighting.lumen).toEqual({value: 800, max: 1000, source: 'row: Luminous flux'});
    expect(lighting.kelvin).toEqual({value: 2200, max: 4000, source: 'row: Colour temperature'});
  });

  it('does not read an efficacy (lm/W) as a flux or as a power', () => {
    expect(rows(['Luminous flux', '80 lm/W'])).toEqual(EMPTY);
    expect(rows(['Luminous efficacy', '80 lm/W'])).toEqual(EMPTY);
  });

  it('does not read a maximum or a standby figure as the lamp\'s own power', () => {
    expect(rows(['Max. power', '40 W'])).toEqual(EMPTY);
    expect(rows(['Maximum power', '60 W'], ['Standby power', '0.5 W'])).toEqual(EMPTY);
  });

  it('reads a beam angle, a count of sources, and the flags from their labelled rows', () => {
    const lighting = rows(['Beam angle', '36°'], ['Number of light sources', '2'], ['Dimmable', 'Yes'], ['Smart', 'No']);
    expect(lighting.beamAngle).toEqual({value: 36, source: 'row: Beam angle'});
    expect(lighting.lightSources).toEqual({value: 2, source: 'row: Number of light sources'});
    expect(lighting.dimmable).toEqual({value: true, source: 'row: Dimmable'});
    expect(lighting.smart).toEqual({value: false, source: 'row: Smart'});
  });

  it('reads Hungarian yes and no', () => {
    const lighting = rows(['Szabályozható', 'igen'], ['Okos', 'nem']);
    expect(lighting.dimmable!.value).toBe(true);
    expect(lighting.smart!.value).toBe(false);
  });

  it('leaves a row that names a field but does not state it as not given', () => {
    expect(rows(['Dimmable', 'see manual'], ['Number of light sources', 'several'], ['Beam angle', 'wide'])).toEqual(EMPTY);
  });
});

describe('the words of the page: features and the description', () => {
  const lamp = (overrides: Record<string, unknown>) => pageWith(overrides);

  it('reads a short feature line that says outright what the lamp is', () => {
    const lighting = lamp({features: ['Wireless dimming', 'Smart']});
    expect(lighting.dimmable).toEqual({value: true, source: 'feature: "dimming"'});
    expect(lighting.smart).toEqual({value: true, source: 'feature: "Smart"'});
  });

  it('does not read a bare "Smart" in a long line, nor a long text of the body', () => {
    const long = 'A smart choice for anyone who wants a lamp that suits the whole room, whatever the style.';
    expect(lamp({features: [long]}).smart).toBeNull();
    expect(lamp({bodyText: 'Smart dimmable Wi-Fi Alexa all-round light 1000 lm'})).toEqual(EMPTY);
  });

  it('never reads a sentence with a denial as saying something', () => {
    const lighting = lamp({
      descriptionLines: [
        'Not suitable for use with wired dimmers.',
        'This lamp is not compatible with Alexa.',
        'Nem működik okos otthon rendszerrel.',
        'Ohne Dimmer zu verwenden, nicht dimmbar.',
      ],
    });
    expect(lighting.smart).toBeNull();
    expect(lighting.dimmable?.value).not.toBe(true);
  });

  it('reads "not dimmable" as the lamp saying it cannot be dimmed', () => {
    expect(lamp({descriptionLines: ['This lamp is not dimmable.']}).dimmable).toEqual({value: false, source: 'description: "is not dimmable"'});
  });

  it('reads a wireless lamp as no denial: "vezeték nélkül" is wirelessly, not "without"', () => {
    expect(lamp({descriptionLines: ['Vezeték nélkül vezérelhető okos otthon rendszerrel.']}).smart?.value).toBe(true);
  });

  it('reads how the light is thrown only where the description says it', () => {
    expect(lamp({descriptionLines: ['The lamp gives downlight and uplight.']}).distribution?.value).toBe('up-down');
    expect(lamp({descriptionLines: ['Directs the light down.']}).distribution?.value).toBe('down');
    expect(lamp({descriptionLines: ['Gives a pleasant all-round light.']}).distribution?.value).toBe('all-round');
    expect(lamp({descriptionLines: ['Gives a pleasant light.']}).distribution).toBeNull();
  });

  it('reads a beam angle from prose, and a flux with its unit, but not a bulb the lamp takes at most', () => {
    expect(lamp({descriptionLines: ['A spot with a beam angle of 24°.']}).beamAngle).toEqual({value: 24, source: 'description: beam angle'});
    expect(lamp({descriptionLines: ['Takes a bulb of up to 806 lumen.']}).lumen).toBeNull();
    expect(lamp({descriptionLines: ['Gives 450 lumen of warm light.']}).lumen).toEqual({value: 450, source: 'description: lumen'});
  });

  it('reads the labels of a spec text with no rows to it, as the last resort', () => {
    const lighting = lamp({specText: 'Fényáram 1600 lumen Teljesítmény 21 W'});
    expect(lighting.lumen).toEqual({value: 1600, source: 'spec text: fényáram'});
    expect(lighting.watt).toEqual({value: 21, source: 'spec text: teljesítmény'});
    expect(lamp({specText: 'Max. power 40 W'}).watt).toBeNull();
  });
});

describe('the figures', () => {
  it('turns the ways a page writes a number into one', () => {
    expect(toNumber('1600')).toBe(1600);
    expect(toNumber('1 600')).toBe(1600);
    expect(toNumber('1.600')).toBe(1600);
    expect(toNumber('16,5')).toBe(16.5);
    expect(toNumber('16.5')).toBe(16.5);
    expect(toNumber('abc')).toBeNull();
  });

  it('needs the unit, and turns away a figure out of reach for what it names', () => {
    expect(readQuantity('1100', 'lumen')).toBeNull();
    expect(readQuantity('1100 lm', 'lumen')?.value).toBe(1100);
    expect(readQuantity('2024 K', 'kelvin')?.value).toBe(2024);
    expect(readQuantity('50 K', 'kelvin')).toBeNull();
    expect(readQuantity('0 W', 'watt')).toBeNull();
  });

  it('reads nothing from an empty harvest', () => {
    expect(readLighting({})).toEqual(EMPTY);
  });
});
