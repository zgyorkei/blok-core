/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Turns the free-text dimension strings retailers publish into metres.
 *
 * Product pages express size in wildly different ways — labelled spec rows
 * ("Width: 200 cm"), compact triples ("200 x 90 x 45 cm"), mixed units, comma
 * decimals, and several languages. Everything here is heuristic, so each result
 * carries the snippet it came from; the UI shows that to the user and lets them
 * correct it.
 */

'use strict';

const UNIT_TO_METERS = {
  mm: 0.001,
  millimeter: 0.001,
  millimetre: 0.001,
  cm: 0.01,
  centimeter: 0.01,
  centimetre: 0.01,
  dm: 0.1,
  m: 1,
  meter: 1,
  metre: 1,
  in: 0.0254,
  inch: 0.0254,
  inches: 0.0254,
  '"': 0.0254,
  ft: 0.3048,
  foot: 0.3048,
  feet: 0.3048,
};

// Retailers we care about publish in English or Hungarian; the other languages
// are cheap to support and stop a German/French mirror from silently failing.
const LABELS = {
  width: ['width', 'szélesség', 'szelesseg', 'breite', 'largeur', 'ancho', 'larghezza', 'bredd'],
  depth: ['depth', 'mélység', 'melyseg', 'tiefe', 'profondeur', 'profundidad', 'profondita', 'profondità', 'djup'],
  height: ['height', 'magasság', 'magassag', 'hohe', 'höhe', 'hauteur', 'altura', 'altezza', 'hojd', 'höjd'],
  length: ['length', 'hosszúság', 'hosszusag', 'hossz', 'lange', 'länge', 'longueur', 'longitud', 'lunghezza', 'langd', 'längd'],
  diameter: ['diameter', 'átmérő', 'atmero', 'durchmesser', 'diametre', 'diamètre', 'diametro'],
};

// Anything outside this is a mis-parse (a price, an article number, a weight).
const MIN_METERS = 0.02;
const MAX_METERS = 6;

// Longest alternatives first, so "meter" is never matched as a bare "m" with a
// dangling "eter".
//
// Only `m` and `in` carry a letter-boundary guard, because they are prefixes of
// ordinary words ("metal", "into"). The others must NOT be guarded: spec tables
// routinely concatenate cells with no separator, giving text like
// "Magasság:28,9 cmSzélesség:38,4 cm", where a blanket (?![a-z]) rejects every
// measurement that is not the last one on the row.
const UNIT_PATTERN =
  '(centimetres|centimeters|centimetre|centimeter|millimetres|millimeters|millimetre|millimeter|' +
  'metres|meters|metre|meter|inches|inch|feet|foot|mm|cm|dm|ft|"|m(?![a-z])|in(?![a-z]))';
// Trailing "3/4" catches the mixed fractions US listings use ("78 3/4 in").
// Without it "78 3/4 x 35" parses as 3/4 x 35 and invents a bogus width.
const NUMBER_PATTERN = '(\\d{1,4}(?:[.,\\s]\\d{3})*(?:[.,]\\d+)?(?:\\s+\\d{1,2}/\\d{1,2})?)';

// Single-letter axis markers, as in "W 78 x D 80 x H 70 cm".
const AXIS_PREFIX = '(?:\\b[wdhl]\\s*[:=]?\\s*)?';

function normalise(text) {
  return String(text || '')
    .replace(/\u00a0/g, ' ')
    .replace(/[×✕✖╳]/g, 'x')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

/**
 * Reads a number written in either convention: "1 234,5" and "1,234.5" are the
 * same value, while "200,5" is 200.5 and "1,200" is 1200.
 */
function parseNumber(raw) {
  const fraction = /^(?:(\d+)\s+)?(\d{1,2})\/(\d{1,2})$/.exec(String(raw).trim());
  if (fraction) {
    const whole = fraction[1] ? Number(fraction[1]) : 0;
    const denominator = Number(fraction[3]);
    return denominator === 0 ? null : whole + Number(fraction[2]) / denominator;
  }

  let text = String(raw).replace(/\s/g, '');
  const lastComma = text.lastIndexOf(',');
  const lastDot = text.lastIndexOf('.');

  if (lastComma >= 0 && lastDot >= 0) {
    // Whichever separator comes last is the decimal point.
    const decimal = lastComma > lastDot ? ',' : '.';
    const thousands = decimal === ',' ? '.' : ',';
    text = text.split(thousands).join('').replace(decimal, '.');
  } else if (lastComma >= 0) {
    // A lone comma is a decimal point unless it groups exactly three digits.
    text = /,\d{3}$/.test(text) ? text.replace(',', '') : text.replace(',', '.');
  }

  const value = Number.parseFloat(text);
  return Number.isFinite(value) ? value : null;
}

function toMeters(value, unit) {
  const factor = UNIT_TO_METERS[unit];
  if (!factor || value === null) return null;
  const meters = value * factor;
  return meters >= MIN_METERS && meters <= MAX_METERS ? Number(meters.toFixed(4)) : null;
}

/** "Width: 200 cm" / "Szélesség 200 cm" / "width 78,5cm" */
function parseLabelled(text) {
  const found = {};

  for (const [axis, words] of Object.entries(LABELS)) {
    for (const word of words) {
      const pattern = new RegExp(
        `${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[:=]?\\s*${NUMBER_PATTERN}\\s*${UNIT_PATTERN}`,
        'i',
      );
      const match = pattern.exec(text);
      if (!match) continue;

      const meters = toMeters(parseNumber(match[1]), match[2]);
      if (meters !== null && found[axis] === undefined) {
        found[axis] = {meters, raw: match[0].trim()};
      }
    }
  }

  return found;
}

/**
 * Reads an "A x B [x C]" run, tolerating a unit after every term
 * ("200 cm x 90 cm") or only after the last ("200 x 90 x 45 cm"). Terms
 * without their own unit inherit the run's trailing one.
 *
 * @returns {{values: number[], raw: string} | null}
 */
function parseRun(text, count) {
  const term = `${AXIS_PREFIX}${NUMBER_PATTERN}\\s*(?:${UNIT_PATTERN})?`;
  const pattern = new RegExp(`${Array.from({length: count}, () => term).join('\\s*x\\s*')}`, 'i');
  const match = pattern.exec(text);
  if (!match) return null;

  const numbers = [];
  const units = [];
  for (let i = 0; i < count; i++) {
    numbers.push(match[1 + i * 2]);
    units.push(match[2 + i * 2]);
  }

  const fallbackUnit = [...units].reverse().find(Boolean);
  if (!fallbackUnit) return null;

  const values = numbers.map((number, i) => toMeters(parseNumber(number), units[i] || fallbackUnit));
  if (values.some((value) => value === null)) return null;

  return {values, raw: match[0].trim()};
}

/** "200 x 90 x 45 cm", "200x90x45cm", "200 cm x 90 cm x 45 cm" */
function parseTriple(text) {
  const run = parseRun(text, 3);
  if (!run) return null;
  const [width, depth, height] = run.values;
  return {width, depth, height, raw: run.raw};
}

/** "200 x 90 cm" — a footprint with no height given. */
function parsePair(text) {
  const run = parseRun(text, 2);
  if (!run) return null;
  const [width, depth] = run.values;
  return {width, depth, raw: run.raw};
}

/** Where a page gives the whole piece's size, as against a part's: "A teljes mérete a vázzal együtt 207 cm x 103 cm x 103 cm". */
const OVERALL_WORDS =
  /(teljes\s+m[ée]ret\w*|[öo]ssz(?:es)?\s*m[ée]ret\w*|k[üu]ls[őo]\s+m[ée]ret\w*|overall\s+(?:size|dimensions?|measurements?)|total\s+(?:size|dimensions?)|gesamtma(?:ß|ss)e?)/i;

/** The three sizes that follow an overall-size phrase, close after it. */
function parseOverall(text) {
  const words = OVERALL_WORDS.exec(text);
  if (!words) return null;
  const run = parseRun(text.slice(words.index, words.index + 160), 3);
  return run ? {values: run.values, raw: `${words[0]} … ${run.raw}`} : null;
}

/**
 * Extracts what it can from a blob of page text. An overall size, said as
 * such, wins over the labelled rows, which are as often a part's: the basket
 * of a hanging chair, without its stand. It is read as width × depth × height,
 * the usual order, and flagged `overall`, so a type that is written otherwise
 * can be put right (resolveDimensions).
 *
 * @returns {{width?: number, depth?: number, height?: number, evidence: object, confidence: string, overall?: boolean}}
 */
function parseDimensions(text) {
  const haystack = normalise(text);
  if (!haystack) return {evidence: {}, confidence: 'none'};

  const overall = parseOverall(haystack);
  if (overall) {
    const [width, depth, height] = overall.values;
    return {width, depth, height, evidence: {width: overall.raw, depth: overall.raw, height: overall.raw}, confidence: 'high', overall: true};
  }

  const result = {evidence: {}};
  const labelled = parseLabelled(haystack);

  const take = (axis, value, raw) => {
    if (result[axis] !== undefined || value === null || value === undefined) return;
    result[axis] = value;
    result.evidence[axis] = raw;
  };

  take('width', labelled.width?.meters, labelled.width?.raw);
  take('depth', labelled.depth?.meters, labelled.depth?.raw);
  take('height', labelled.height?.meters, labelled.height?.raw);

  // A round item quotes a diameter instead of width/depth.
  if (labelled.diameter) {
    take('width', labelled.diameter.meters, labelled.diameter.raw);
    take('depth', labelled.diameter.meters, labelled.diameter.raw);
  }

  // "Length" stands in for depth on beds and sofas, and for width otherwise.
  if (labelled.length) {
    const axis = result.depth === undefined ? 'depth' : 'width';
    take(axis, labelled.length.meters, labelled.length.raw);
  }

  const labelledCount = Object.keys(result.evidence).length;

  if (result.width === undefined || result.depth === undefined || result.height === undefined) {
    const triple = parseTriple(haystack);
    if (triple) {
      // The near-universal ordering is width x depth x height.
      take('width', triple.width, triple.raw);
      take('depth', triple.depth, triple.raw);
      take('height', triple.height, triple.raw);
    }
  }

  if (result.width === undefined || result.depth === undefined) {
    const pair = parsePair(haystack);
    if (pair) {
      take('width', pair.width, pair.raw);
      take('depth', pair.depth, pair.raw);
    }
  }

  const resolved = ['width', 'depth', 'height'].filter((axis) => result[axis] !== undefined);
  result.confidence =
    resolved.length === 0 ? 'none' : labelledCount >= 2 ? 'high' : resolved.length >= 2 ? 'medium' : 'low';

  return result;
}

module.exports = {parseDimensions, parseNumber, toMeters, MIN_METERS, MAX_METERS};
