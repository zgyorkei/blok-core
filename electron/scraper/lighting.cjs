/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * What a product page says about the light a lamp gives: its luminous flux
 * (lumen), colour temperature (kelvin), power (watt), whether it can be
 * dimmed, whether it is smart, how many light sources it has, and how it
 * throws its light (down, up, all round, a beam angle).
 *
 * Two rules, from the person this is for:
 *  - Structured data first, text second. A labelled value in the page's
 *    schema.org data, then a label and value row of its spec list, then a
 *    short feature line, then the product's own description and name.
 *  - Never a guess. A figure the page does not state stays null, and the app
 *    shows it as "not given". Every value carries where it was read from.
 *
 * The text readers are deliberately narrow, because a shop page is full of
 * sentences about other products: "may be combined with any of the dimmable
 * KABOMBA wall lamps" says nothing of this lamp, and "not suitable for use
 * with wired dimmers" does not make it undimmable. So flags and the throw are
 * read only from labelled rows, short feature lines, the lines of the
 * product's own description (the harvest leaves out "good to know" lists,
 * reviews and stories) and the name, never from the page's body text, and a
 * sentence that denies something is never read as saying it.
 *
 * Pure: it reads what the page's harvest collected (see extract.cjs), and
 * touches no page.
 */

'use strict';

/** UN/CEFACT unit codes a schema.org PropertyValue may carry, as the unit written after the figure. */
const UNIT_CODES = {LUM: 'lm', KEL: 'K', WTT: 'W', DD: '°', DEG: '°'};

const UNITS = {
  lumen: 'lm|lumens?|lúmen',
  kelvin: 'k|kelvin',
  watt: 'w|watts?|wattos',
  degree: '°|º|deg|degrees?|fok(?:os)?',
};

/** What each figure may be, to turn away a misread (a year, a code, a price). */
const RANGE = {lumen: [1, 200000], kelvin: [1000, 12000], watt: [0.1, 5000], degree: [1, 360]};

/** A label, anchored at its start, ending where a letter does not go on. */
const label = (alternatives) => new RegExp(`^(?:${alternatives})(?![\\p{L}])`, 'iu');

const LABELS = {
  lumen: label('luminous flux|light output|lumen output|lumens?|brightness|fényáram|fényerő|fényerősség|lichtstrom|helligkeit|flux lumineux|luminosité'),
  kelvin: label('colou?r temperature|light colou?r|colou?r of (?:the )?light|színhőmérséklet|fényszín|fény színe|farbtemperatur|lichtfarbe|température de couleur|cct|kelvin'),
  watt: label('power|rated power|nominal power|wattage|lamp power|bulb power|power consumption|teljesítmény|névleges teljesítmény|teljesítményfelvétel|leistung|nennleistung|leistungsaufnahme|puissance|watt'),
  lightSources: label('number of (?:light )?(?:sources|bulbs|lamps|leds|lights)|(?:light sources|bulbs|lamps) included|included (?:light sources|bulbs|lamps)|fényforrások? száma|fényforrás(?:ok)? darabszáma|izzók száma|lámpák száma|mellékelt fényforrások?|anzahl (?:der )?(?:leuchtmittel|lampen|leds)|nombre (?:d.ampoules|de sources)'),
  beamAngle: label('beam angle|angle of beam|beam spread|sugárzási szög|kisugárzási szög|szórási szög|fénynyáláb szöge|ausstrahlungswinkel|abstrahlwinkel|angle d.ouverture|angle du faisceau'),
  distribution: label('light distribution|light direction|lighting direction|direction of (?:the )?light|fényeloszlás|fény iránya|sugárzás iránya|világítás iránya|lichtverteilung|lichtabgabe|lichtrichtung|distribution lumineuse'),
  dimmable: label('dimmable|dimmbar|dimmelhető|szabályozható|fényerő-?szabályozható|fényerő szabályozható|dimming|dimmer|dimmable function|brightness control|brightness adjustable|variateur|fényerő-?szabályozás|szabályozás'),
  smart: label('smart(?: home| lighting| light| lamp| bulb)?|okos(?: otthon| világítás| lámpa)?|app control|app-controlled|wi-?fi|bluetooth|zigbee|matter|connectivity|connection type|connection|wireless(?: technology| connectivity)?|protocol|csatlakoz\\w*|vezeték nélküli\\w*|kapcsolat|vezérlés|intelligens'),
};

/** A label that names a ceiling, not the figure (a maximum, a standby draw): never the lamp's own. */
const NOT_NOMINAL = /(?:^|[^\p{L}])(?:max|maximum|maximális|maximale?|standby|készenléti|min|minimum)(?![\p{L}])/iu;

/** A number as a page writes it: "1600", "1 600", "1.600", "16,5", "16.5". */
const NUM = '\\d{1,3}(?:[\\s\\u00a0.,]\\d{3})+(?:[.,]\\d+)?|\\d+(?:[.,]\\d+)?';

/** "1 600", "1.600", "16,5", "16.5" as a number; null when it is not one. */
function toNumber(text) {
  const t = String(text).replace(/[\s\u00a0]/g, '');
  if (!/^\d[\d.,]*$/.test(t)) return null;
  const grouped = /^\d{1,3}(?:[.,]\d{3})+$/.test(t);
  const n = Number.parseFloat(grouped ? t.replace(/[.,]/g, '') : t.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

/**
 * A figure with its unit in some text: "1600 lumen", "2200-4000 K", "16.5 W".
 * The unit must be there: a bare number is not read, and "80 lm/W" (an
 * efficacy) is not a flux. A range gives its low end as the value, its high end as max.
 *
 * @returns {{value: number, max?: number, index: number} | null}
 */
function readQuantity(text, kind, skip) {
  const pattern = new RegExp(
    `(${NUM})\\s*(?:(?:-|\\u2013|\\u2014|\\.\\.|to)\\s*(${NUM})\\s*)?(?:${UNITS[kind]})(?![\\p{L}])(?!\\s*\\/)`,
    'giu',
  );
  const [low, high] = RANGE[kind];
  for (const match of String(text).matchAll(pattern)) {
    if (skip && skip(String(text).slice(0, match.index))) continue;
    const value = toNumber(match[1]);
    if (value === null || value < low || value > high) continue;
    const max = match[2] === undefined ? null : toNumber(match[2]);
    return {value, ...(max !== null && max > value && max <= high ? {max} : {}), index: match.index};
  }
  return null;
}

/** A figure stated as a ceiling in the words just before it ("up to 806 lumen"): a bulb the lamp takes, not the lamp's own. */
const afterCeilingWord = (before) => /(?:^|[^\p{L}])(?:max|maximum|maximális|up to|until|legfeljebb|akár|bis zu)\W*$/iu.test(before.slice(-16));

const YES = /^(?:yes|true|y|igen|ja|oui|sí|ano|✓|✔)(?![\p{L}])/iu;
const NO = /^(?:no|false|n|nem|nein|non|nincs|none|keine?|ne)(?![\p{L}])/iu;

/** A yes/no cell: true, false, or null when it says neither. */
function readYesNo(value) {
  const v = String(value).trim();
  if (YES.test(v)) return true;
  if (NO.test(v)) return false;
  return null;
}

const PROTOCOLS = /wi-?fi|zigbee|bluetooth|(?:^|[^\p{L}])matter(?![\p{L}])|z-wave|tradfri|dirigera|home smart|homekit|alexa|google home|(?:^|[^\p{L}])app(?![\p{L}])/iu;

/** "wireless" words that carry a "without" in them, said as one word so it is no denial. */
const WIRELESS = /vezeték[\s-]*nélkül\w*|kábel[\s-]*nélkül\w*|drót[\s-]*nélkül\w*|cord[\s-]*less/giu;

const DENIAL = /(?:^|[^\p{L}])(?:not|no|non|cannot|can't|cant|without|incompatible|unsuitable|nem|nincs|nicht|kein|keine|ohne|sans)(?![\p{L}])|n[ée]lk[üu]l/iu;

/** Whether a sentence denies something, so it cannot be read as saying it. "Vezeték nélkül" (wirelessly) is no denial. */
const denies = (sentence) => DENIAL.test(sentence.replace(WIRELESS, ' wireless '));

const sentencesOf = (text) =>
  String(text)
    .split(/(?<=[.!?])\s+/u)
    .map((sentence) => sentence.trim())
    .filter(Boolean);

/** Said outright that it cannot be dimmed. */
const NOT_DIMMABLE = /not dimmable|non[- ]dimmable|cannot be dimmed|can't be dimmed|is not dimmable|nem szabályozható|nem dimmelhető|nicht dimmbar|no dimming|without dimming/iu;

/** Narrow, for a sentence of prose: only words that speak of dimming itself. */
const DIMMING = /dimmable|dimmer|dimming|can be dimmed|dim (?:it|them|the|your|its|this|lamp|light|lighting)(?![\p{L}])|dimmbar|dimmelhet\w*|fényerő-?\s*szabály\w*|fényszabály\w*|fényerőt?\s+állít\w*|variátor\w*/iu;

const SMART_PROSE = /smart[- ](?:home|lamp|light|lighting|bulb|led|device|control|app|hub|plug|speaker)|home smart|wi-?fi|zigbee|bluetooth|alexa|google (?:home|assistant)|homekit|matter[- ]compatible|matter kompatibilis|okos (?:otthon|lámp\w*|világítás\w*|eszköz\w*|fényforrás\w*|led|izzó\w*)|tradfri|dirigera/iu;

/** Short lines (a feature, the name) may say it bare: "Smart", "okos". */
const SMART_BARE = /(?:^|[^\p{L}])(?:smart|okos)(?![\p{L}])/iu;

/** A short feature line may say "szabályozás" (control) bare, unless it is the colour or the heat that is controlled. */
const DIMMING_BARE = /(?:^|[^\p{L}])szabályoz(?:ás|ható)(?![\p{L}])/iu;
const NOT_LIGHT_CONTROL = /szín|hőmérsékl|colou?r|temperature|hang|sebess|speed|volume/iu;

/** The direction a sentence says the light goes, with the words that say it, or null. */
function distributionMatch(sentence) {
  const found = new Map();
  const add = (word, phrase) => {
    const side = /^(?:up|fel|föl)/i.test(word) ? 'up' : 'down';
    if (!found.has(side)) found.set(side, phrase);
  };
  for (const m of sentence.matchAll(/(?:^|[^\p{L}])(up|down)(?:ward)?s?[\s-]*light(?:ing)?(?![\p{L}])/giu)) add(m[1], m[0]);
  for (const m of sentence.matchAll(/(?:direct|cast|throw|shine|send|point|aim|radiate)(?:s|ed|ing)?\s+(?:the\s+|its\s+)?(?:light\s+)?(up|down)(?:ward)?s?(?![\p{L}])/giu)) add(m[1], m[0]);
  for (const m of sentence.matchAll(/light\s+(?:is\s+)?(?:directed|cast|aimed|pointing|shining)\s+(up|down)(?:ward)?s?(?![\p{L}])/giu)) add(m[1], m[0]);
  for (const m of sentence.matchAll(/(?:^|[^\p{L}])(fel|föl|le)felé\s+(?:irányított\s+|világító\s+|sugárzó\s+)?fény/giu)) add(m[1], m[0]);
  if (found.has('up') && found.has('down')) return {value: 'up-down', phrase: `${found.get('up')} ${found.get('down')}`};
  const both = /(?:^|[^\p{L}])up(?:ward)?s?\s*(?:and|&|\/)\s*down(?:ward)?s?\s*(?:light|lighting)?/iu.exec(sentence);
  if (both) return {value: 'up-down', phrase: both[0]};
  if (found.size === 1) {
    const [[value, phrase]] = found;
    return {value, phrase};
  }
  const round = /all[- ]round|all around|360\s*°|omni-?directional|in all directions|every direction|minden irányba|minden irányban|rundum|allseitig|tous azimuts/iu.exec(sentence);
  if (round) return {value: 'all-round', phrase: round[0]};
  const diffuse = /diffus(?:e|ed|es)\s+light|diffuses\s+the\s+light|szórt\s+fény|szórja\s+a\s+fényt|diffúz\s+fény|streulicht|lumière diffuse/iu.exec(sentence);
  if (diffuse) return {value: 'diffuse', phrase: diffuse[0]};
  return null;
}

const distributionIn = (sentence) => distributionMatch(sentence)?.value ?? null;

/** The throw named in a label's value, where the label already says what it is: "Down", "Up and down", "Lefelé". */
function distributionOfValue(value) {
  const named = distributionIn(`light directed ${value}`) || distributionIn(String(value));
  if (named) return named;
  const v = String(value).trim().toLowerCase();
  if (/^(?:down(?:ward)?s?|lefelé|nach unten)(?![\p{L}])/u.test(v)) return 'down';
  if (/^(?:up(?:ward)?s?|felfelé|fölfelé|nach oben)(?![\p{L}])/u.test(v)) return 'up';
  if (/^(?:all[- ]round|all around|omni|minden irány|rundum)/u.test(v)) return 'all-round';
  if (/^(?:diffus|szórt|diffúz|streu)/u.test(v)) return 'diffuse';
  return null;
}

/** A beam angle said in prose: "beam angle of 36°", "a 60° beam". */
function beamAngleIn(text) {
  const patterns = [
    /beam angle\s*(?:of|is|:)?\s*(\d{1,3})\s*(?:°|º|degrees?)/iu,
    /(\d{1,3})\s*(?:°|º|degrees?)\s+(?:beam|spot|flood)/iu,
    /(\d{1,3})\s*(?:°|fok)(?:-?os)?\s+(?:sugárzási|kisugárzási|szórási)\s*szög/iu,
    /(?:sugárzási|kisugárzási|szórási)\s+szög\w*\s*:?\s*(\d{1,3})\s*(?:°|fok)/iu,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    const value = match ? Number(match[1]) : NaN;
    if (value >= 1 && value <= 360) return value;
  }
  return null;
}

const stringOf = (value) => {
  if (typeof value === 'string' || typeof value === 'number') return String(value).trim() || null;
  if (value && typeof value === 'object') return stringOf(value.name ?? value['@value'] ?? value.value);
  return null;
};

/** schema.org additionalProperty entries of a product as label and value rows, the unit written after the figure. */
function propertyRows(products) {
  const rows = [];
  for (const product of products || []) {
    const raw = product && product.additionalProperty;
    for (const entry of Array.isArray(raw) ? raw : raw ? [raw] : []) {
      if (!entry || typeof entry !== 'object') continue;
      const name = stringOf(entry.name) || stringOf(entry.propertyID);
      if (!name) continue;
      let value = entry.value;
      if (value === undefined || value === null) {
        const ends = [entry.minValue, entry.maxValue].filter((end) => end !== undefined && end !== null);
        value = ends.length ? ends.join('-') : null;
      }
      if (typeof value === 'boolean') value = value ? 'yes' : 'no';
      value = stringOf(value);
      if (value === null) continue;
      const unit = UNIT_CODES[String(entry.unitCode || '').trim().toUpperCase()] || stringOf(entry.unitText) || '';
      rows.push([name, `${value} ${unit}`.trim()]);
    }
  }
  return rows;
}

/** A label row's reader for each figure; null when the row is not that one or does not state it. */
const ROW_READERS = {
  lumen: (value) => readQuantity(value, 'lumen'),
  kelvin: (value) => readQuantity(value, 'kelvin'),
  watt: (value) => readQuantity(value, 'watt'),
  beamAngle: (value) => {
    const bare = /^\s*(\d{1,3})\s*$/.exec(value);
    const found = bare ? {value: Number(bare[1])} : readQuantity(value, 'degree');
    return found && found.value >= 1 && found.value <= 360 ? {value: found.value} : null;
  },
  lightSources: (value) => {
    const match = /^\s*[×x]?\s*(\d{1,3})(?:\s*(?:pcs?\.?|db|darab|stk\.?|pieces?|x|×|lights?|leds?|bulbs?|lamps?))?\s*$/iu.exec(value);
    return match && Number(match[1]) >= 1 ? {value: Number(match[1])} : null;
  },
  dimmable: (value) => {
    const flag = readYesNo(value);
    return flag === null ? null : {value: flag};
  },
  smart: (value) => {
    const flag = readYesNo(value);
    if (flag !== null) return {value: flag};
    return PROTOCOLS.test(value) ? {value: true} : null;
  },
  distribution: (value) => {
    const found = distributionOfValue(value);
    return found ? {value: found} : null;
  },
};

const FIELDS = ['lumen', 'kelvin', 'watt', 'dimmable', 'smart', 'lightSources', 'distribution', 'beamAngle'];

/** The unit a labelled structured value is in when it is written bare ("Luminous flux": 1100). */
const OWN_UNIT = {lumen: 'lm', kelvin: 'K', watt: 'W'};

/**
 * Label rows, in order, each field taking the first row that names and states it.
 * In structured data (`structured`) the label alone says what a bare figure is;
 * in a page's rows the unit has to be written.
 */
function fromRows(rows, kind, out, structured) {
  for (const row of rows || []) {
    if (!Array.isArray(row) || row.length < 2) continue;
    const name = String(row[0]).replace(/[:：]\s*$/, '').trim();
    const cell = row.slice(1).join(' ').trim();
    if (!name || !cell) continue;
    for (const field of FIELDS) {
      if (out[field] || !LABELS[field].test(name) || NOT_NOMINAL.test(name)) continue;
      const value = structured && OWN_UNIT[field] && new RegExp(`^(?:${NUM})$`).test(cell) ? `${cell} ${OWN_UNIT[field]}` : cell;
      const found = ROW_READERS[field](value);
      if (found) out[field] = {value: found.value, ...(found.max ? {max: found.max} : {}), source: `${kind}: ${name}`};
    }
  }
}

/** Text, a sentence at a time: the flags, the throw and the beam angle where it says them outright, and a figure that has its unit. */
function fromText(texts, kind, out, bare) {
  for (const text of texts || []) {
    if (typeof text !== 'string' || !text.trim()) continue;
    const trimmed = text.trim();
    // A bare word ("Smart") says something only in a short line that is nothing but a label of the product.
    const bareOk = bare && trimmed.length <= 60;
    const where = (detail) => (detail ? `${kind}: ${detail}` : kind);
    for (const sentence of sentencesOf(trimmed)) {
      const quote = (match) => `"${String(match).replace(/\s+/g, ' ').trim().slice(0, 40)}"`;
      if (!out.dimmable) {
        const said = NOT_DIMMABLE.exec(sentence);
        if (said) out.dimmable = {value: false, source: where(quote(said[0]))};
        else if (!denies(sentence)) {
          const dims = DIMMING.exec(sentence) || (bareOk && !NOT_LIGHT_CONTROL.test(sentence) ? DIMMING_BARE.exec(sentence) : null);
          if (dims) out.dimmable = {value: true, source: where(quote(dims[0]))};
        }
      }
      if (!out.smart && !denies(sentence)) {
        const smart = SMART_PROSE.exec(sentence) || (bareOk ? SMART_BARE.exec(sentence) : null);
        if (smart) out.smart = {value: true, source: where(quote(smart[0]))};
      }
      if (!out.distribution && !denies(sentence)) {
        const found = distributionMatch(sentence);
        if (found) out.distribution = {value: found.value, source: where(quote(found.phrase))};
      }
    }
    if (!out.beamAngle) {
      const angle = beamAngleIn(trimmed);
      if (angle !== null) out.beamAngle = {value: angle, source: where('beam angle')};
    }
    for (const [field, unit] of [['lumen', 'lumen'], ['kelvin', 'kelvin']]) {
      if (out[field]) continue;
      const found = readQuantity(trimmed, unit, afterCeilingWord);
      if (found) out[field] = {value: found.value, ...(found.max ? {max: found.max} : {}), source: where(unit)};
    }
  }
}

/** Spec text with no rows to it ("fényáram 1600 lumen Teljesítmény 21 W"): a label straight followed by its figure and unit. */
function fromSpecText(specText, out) {
  if (typeof specText !== 'string' || !specText) return;
  const specs = [
    ['lumen', 'luminous flux|light output|fényáram|lichtstrom'],
    ['kelvin', 'colou?r temperature|színhőmérséklet|farbtemperatur'],
    ['watt', 'power|teljesítmény|leistung|wattage'],
  ];
  for (const [field, labels] of specs) {
    if (out[field]) continue;
    const pattern = new RegExp(`(?:^|[^\\p{L}])(${labels})\\s*[:=]?\\s*([^\\n]{1,24})`, 'giu');
    for (const match of specText.matchAll(pattern)) {
      // "Max. power 40 W": a ceiling, not the lamp's own.
      if (NOT_NOMINAL.test(specText.slice(Math.max(0, match.index - 12), match.index + 1))) continue;
      const found = readQuantity(match[2], field);
      // The figure must stand right after the label, not somewhere down the line.
      if (!found || found.index !== 0) continue;
      out[field] = {value: found.value, ...(found.max ? {max: found.max} : {}), source: `spec text: ${match[1].toLowerCase()}`};
      break;
    }
  }
}

/**
 * @param {object} input what the page's harvest collected, see extract.cjs
 * @param {object[]} [input.products] the page's schema.org Product nodes
 * @param {string[][]} [input.rows] label and value rows of its spec lists
 * @param {string[]} [input.features] its short feature lines ("Wireless dimming")
 * @param {string[]} [input.lines] the lines of the product's own description
 * @param {string[]} [input.descriptions] its descriptions: schema.org, meta, og
 * @param {string} [input.name] the product's name
 * @param {string} [input.specText] the spec blocks' text, a last resort
 * @returns {object} each of lumen, kelvin, watt, dimmable, smart, lightSources,
 *   distribution and beamAngle as {value, source} (kelvin and lumen may carry
 *   a max), or null where the page does not say
 */
function readLighting(input) {
  const out = {};
  fromRows(propertyRows(input.products), 'json-ld', out, true);
  fromRows(input.rows, 'row', out, false);
  fromText(input.features, 'feature', out, true);
  fromText(input.lines, 'description', out, false);
  fromText(input.descriptions, 'description', out, false);
  fromText(input.name ? [input.name] : [], 'name', out, true);
  fromSpecText(input.specText, out);
  const lighting = {};
  for (const field of FIELDS) lighting[field] = out[field] || null;
  return lighting;
}

module.exports = {readLighting, readQuantity, toNumber, propertyRows, distributionIn, FIELDS};
