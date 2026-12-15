/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Turns a room of the plan into prompts for an image generator.
 *
 * The camera stands in the middle of the room at eye level and turns through
 * eight evenly spaced headings, so the set reads as a walk-around rather than
 * eight unrelated pictures. Each prompt carries only what is actually in front
 * of the camera for that heading, described the way a person would describe a
 * room they are standing in — what is ahead, what is off to one side, how far
 * the wall is, what the light is doing.
 *
 * Everything here is derived from the plan: real metre dimensions, the room's
 * own openings, the flooring product, and each piece's footprint, facing and
 * stacking relationship, with its form as its 3D model shows it. Nothing is
 * invented.
 */

import {
  APARTMENT_DATA,
  BALCONY_ROOM_ID,
  findRoomAt,
  isPointInPolygon,
} from './floorplanData';
import {relationPhrase} from './attachments';
import {ceilingFor, ceilingMountHeight, defaultCeilings, describeCeilings, hangsBelow} from './ceilings';
import {describeFixture, fixturesForRoom} from './fixtures';
import {getCategory} from './itemCategories';
import {openingHeights} from './openings';
import {wallAt} from './closingWalls';
import {currentAnatomy, describeForm} from './itemForm';
import {isDesignModel} from './designModel';
import {DRAWN_TYPES} from './modelQueue';
import {plantById, plantPhotoUrl} from './plantLookup';
import {colourName} from './productImage';
import {
  againstWall,
  describePictureSpan,
  footprint,
  inPicture,
  inView,
  pictureSpan,
  RENDER_FRAME,
  RenderFrame,
  verticalFov,
  viewBasis,
  ViewWall,
  viewWalls,
  WallPlace,
} from './viewLayout';
import {describeSurroundings} from './environments';
import {DEFAULT_SUNLIGHT, directSun, promptLight, sunOnPlan} from './sunlight';
import {planNorth} from './sunExposure';
import {balustradeNoun, balustradeTop, describeBalustrade, parapetPhrase} from './terrace';
import {mountingHeight} from '../three/mounting';
import {chooseAnchors, distinctShortNames, Placed, placeAnchor, placeByAnchors, placeInRoom, roughLength, roundMeasures} from './promptLayout';
import {CeilingHeights} from '../types/ceilings';
import {Opening, Point2D, RoomData} from '../types/floorplan';
import {ItemCategory, Item, ModelAnatomy} from '../types/items';
import {RoomFlooring} from '../types/flooring';
import {Surroundings} from '../types/surroundings';
import {Balustrade} from '../types/terrace';

/** Plan axes: -y is north, +x is east. */
const HEADINGS = [
  {degrees: 0, label: 'north'},
  {degrees: 45, label: 'north-east'},
  {degrees: 90, label: 'east'},
  {degrees: 135, label: 'south-east'},
  {degrees: 180, label: 'south'},
  {degrees: 225, label: 'south-west'},
  {degrees: 270, label: 'west'},
  {degrees: 315, label: 'north-west'},
];

/** Half the field of view. Adjacent headings overlap, which keeps the set coherent. */
const HALF_FOV = 45;
/** The camera's eye above the floor, as the 3D views stand it. */
const EYE_HEIGHT = 1.6;

/** Pots, and the saucers said with the pot standing in one. */
const POTS: ReadonlySet<ItemCategory> = new Set(['potRound', 'potRect']);
const SAUCERS: ReadonlySet<ItemCategory> = new Set(['potBowlRound', 'potBowlRect']);

/** Seats said with the table they are drawn up to, and the tables they are. */
const SEATS: ReadonlySet<ItemCategory> = new Set(['chair', 'officeChair', 'restaurantChair']);
const TABLES: ReadonlySet<ItemCategory> = new Set(['diningTable', 'restaurantTable', 'meetingTable', 'desk', 'workstation', 'barCounter']);

/** Categories with a usable top surface, so smaller things can stand on them. */
const SUPPORTS: ReadonlySet<ItemCategory> = new Set([
  'diningTable',
  'coffeeTable',
  'desk',
  'dresser',
  'nightstand',
  'shelf',
  'wardrobe',
  'appliance',
  // Surfaces at work: what goes on a bench, a counter or a shelf stands on it.
  'workbench',
  'weldingStation',
  'packingTable',
  'prepTable',
  'labBench',
  'workstation',
  'meetingTable',
  'receptionCounter',
  'checkoutCounter',
  'displayCounter',
  'barCounter',
  'industrialShelving',
  'palletRacking',
  'gondolaShelving',
  'pallet',
  'filingCabinet',
  'toolCabinet',
]);

/** Colour words worth lifting out of a product name, English and Hungarian. */
const COLOUR_WORDS: [RegExp, string][] = [
  [/\bant(h)?racit(e)?\b/i, 'anthracite grey'],
  [/\bcharcoal\b/i, 'charcoal'],
  [/\bfeh(é|e)r\b|\bwhite\b/i, 'white'],
  [/\bfekete\b|\bblack\b/i, 'black'],
  [/\bsz(ü|u)rke\b|\bgr(e|a)y\b/i, 'grey'],
  [/\bb(é|e)zs\b|\bbeige\b/i, 'beige'],
  [/\bkr(é|e)m\b|\bcream\b/i, 'cream'],
  [/\bbarna\b|\bbrown\b/i, 'brown'],
  [/\bt(ö|o)lgy\b|\boak\b/i, 'oak'],
  [/\bdi(ó|o)\b|\bwalnut\b/i, 'walnut'],
  [/\bfeny(ő|o)\b|\bpine\b/i, 'pine'],
  [/\bny(í|i)r\b|\bbirch\b/i, 'birch'],
  [/\bz(ö|o)ld\b|\bgreen\b/i, 'green'],
  [/\bk(é|e)k\b|\bblue\b|\bnavy\b/i, 'blue'],
  [/\bpiros\b|\bv(ö|o)r(ö|o)s\b|\bred\b/i, 'red'],
  [/\bs(á|a)rga\b|\byellow\b/i, 'yellow'],
  [/\br(ó|o)zsasz(í|i)n\b|\bpink\b/i, 'pink'],
  [/\bnat(ú|u)r\b|\bnatural\b/i, 'natural wood'],
  [/\bezüst\b|\bsilver\b/i, 'silver'],
  [/\bterrakotta\b|\bterracotta\b/i, 'terracotta'],
  [/\bhomok\b|\bsand\b/i, 'sand'],
];

/**
 * Materials and finishes worth naming. Like the colour list, this is a
 * whitelist: words are only emitted if they match here.
 */
const MATERIAL_WORDS: [RegExp, string][] = [
  [/\bb(o|ô)ucl(e|é)\b/i, 'bouclé'],
  [/\bvelvet\b|\bb(á|a)rsony\b/i, 'velvet'],
  [/\bleather\b|\bb(ő|o)r\b/i, 'leather'],
  [/\blinen\b|\bv(á|a)szon\b/i, 'linen'],
  [/\bfabric\b|\bsz(ö|o)vet\b|\bupholster/i, 'fabric'],
  // Inside a word too: "polirattanból" is of poly-rattan, said so, and "rattanból" of rattan.
  [/\bpol[iy]-?rattan/i, 'poly-rattan (synthetic wicker)'],
  [/(?<!pol[iy]-?)rattan|\bwicker\b|\bfon(o|ó)tt\b/i, 'rattan'],
  [/\bmarble\b|\bm(á|a)rv(á|a)ny\b/i, 'marble'],
  [/\bglass\b|\b(ü|u)veg\b/i, 'glass'],
  [/\bsteel\b|\bmetal\b|\bac(é|e)l\b|\bf(é|e)m\b/i, 'metal'],
  [/\bceramic\b|\bker(á|a)mia\b/i, 'ceramic'],
  [/\bterracotta\b|\bterrakotta\b/i, 'terracotta'],
  [/\bveneer\b|\bfurn(é|e)r\b/i, 'wood veneer'],
  [/\blaminate\b|\blamin(á|a)lt\b/i, 'laminate'],
  [/\bsolid wood\b|\bt(ö|o)m(ö|o)rfa\b/i, 'solid wood'],
  [/\bplastic\b|\bm(ű|u)anyag\b/i, 'plastic'],
  [/\bconcrete\b|\bbeton\b/i, 'concrete'],
  [/\bmatt?e?\b|\bmatt\b/i, 'matt'],
  [/\bgloss(y)?\b|\bf(é|e)nyes\b/i, 'gloss'],
];

/** Shape and configuration cues, again whitelist-only. */
const FORM_WORDS: [RegExp, string][] = [
  [/\bcorner\b|\bsarok/i, 'corner'],
  [/\bl-?shaped\b/i, 'L-shaped'],
  [/\bround\b|\bkerek\b|\bcircular\b/i, 'round'],
  [/\bsquare\b|\bn(é|e)gyzet/i, 'square'],
  [/\bfolding\b|\bösszecsukhat/i, 'folding'],
  [/\bsliding\b|\btol(ó|o)ajt/i, 'sliding-door'],
  [/\bwall-?mounted\b|\bfali\b/i, 'wall-mounted'],
  [/\bhigh\b|\btall\b|\bmagas\b/i, 'tall'],
  [/\blow\b|\balacsony\b/i, 'low'],
];

/**
 * Nouns worth recovering for the parts and accessories the classifier files
 * as "Item" — doors bought separately for a bookcase, a drawer front, a
 * mirror. Without these the prompt asks for "an item", which is no use to an
 * image model. Whitelist-only and generic-only, so a real category always
 * wins and no brand text can ride along.
 */
const PART_NOUNS: [RegExp, string][] = [
  // The accented forms end in a non-ASCII letter, which \b does not see as a
  // word character, so the tail is guarded by a lookahead instead.
  [/\bdoors?\b|\bajt(ó|o)k?(?![a-z])/i, 'cabinet door'],
  [/\bdrawer\b|\bfi(ó|o)k\b/i, 'drawer front'],
  [/\bpanel\b|\bfront\b|\bel(ő|o)lap\b/i, 'front panel'],
  [/\bmirror\b|\bt(ü|u)k(ö|o)r\b/i, 'mirror'],
  [/\bcushion\b|\bp(á|a)rna\b/i, 'cushion'],
  [/\bcurtain\b|\bf(ü|u)gg(ö|o)ny\b/i, 'curtain'],
  [/\bbasket\b|\bkos(á|a)r\b/i, 'storage basket'],
  [/\bbox\b|\bdoboz\b/i, 'storage box'],
];

/**
 * What a piece is, from its product name, where the name says it better than
 * its type: a retailer's "tálalószekrény" is a sideboard, whatever type it was
 * filed under, and a bookcase is not just "shelving". English, Hungarian and
 * German, as the shops the app collects from write them. Whitelist-only and
 * generic, so no brand or model name can ride along. The first match wins,
 * so the more particular come first.
 */
const NAME_NOUNS: [RegExp, string][] = [
  [/asztal (é|e)s (\d) sz(é|e)k|table (and|with) (\d) chairs|tisch mit (\d) st(ü|u)hlen/i, 'dining table with chairs'],
  [/t(á|a)lal(ó|o)szekr(é|e)ny|\bsideboard\b|\bbuffet\b|\banrichte\b/i, 'sideboard'],
  [/tv[- ]?(szekr(é|e)ny|(á|a)llv(á|a)ny)|\btv[- ]?bench\b|\blowboard\b/i, 'TV bench'],
  [/k(ö|o)nyvespolc|\bbookcase\b|\bbookshelf\b|b(ü|u)cherregal/i, 'bookcase'],
  [/polcos elem|shelving unit|shelf unit|\bregal\b/i, 'shelving unit with open square compartments'],
  [/panel\s*\/\s*(ü|u)veg ajt(ó|o)|glass[- ]panel door|vitrinent(ü|u)r/i, 'cabinet door with a solid lower panel and a glass upper panel'],
  [/kanap(é|e)(á|a)gy|sofa[- ]?bed|schlafsofa/i, 'sofa bed'],
  [/(á|a)ll(í|i)that(ó|o) kisasztal|lift[- ]top|adjustable (coffee |side )?table/i, 'lift-top coffee table'],
  [/doh(á|a)nyz(ó|o)asztal|coffee table|couchtisch/i, 'coffee table'],
  [/kisasztal|side table|beistelltisch/i, 'side table'],
  [/(á|a)ll(ó|o)l(á|a)mpa|floor lamp|stehleuchte|stehlampe/i, 'floor lamp'],
  [/cser(é|e)pal(á|a)t(é|e)t|plant saucer|untersetzer/i, 'plant saucer'],
  [/vir(á|a)gcser(é|e)p|plant pot|flower ?pot|blumentopf/i, 'plant pot'],
  [/doppelladestation|dual charging|twin charging/i, 'charging stand for two controllers'],
  [/charging station|charging stand|ladestation|t(ö|o)lt(ő|o)(á|a)llom(á|a)s/i, 'charging stand'],
];

/**
 * The colours a product's own photo shows, named: its main colour when it
 * covers most of the photo, with a second that stands plainly apart from it
 * (white and black, not white and off-white), as a two-tone console or dock
 * is; null when the photo is unread.
 */
export function photoColours(item: Item): string | null {
  const appearance = item.appearance;
  if (!appearance || appearance.kind !== 'cutout' || appearance.source !== item.imageFile) return null;
  const [main, ...rest] = appearance.colours;
  if (!main) return null;
  const hsl = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);
    const high = Math.max(r, g, b);
    const low = Math.min(r, g, b);
    const l = (high + low) / 2;
    const s = high === low ? 0 : (high - low) / (1 - Math.abs(2 * l - 1));
    const h = high === low ? 0 : high === r ? ((g - b) / (high - low) + 6) % 6 : high === g ? (b - r) / (high - low) + 2 : (r - g) / (high - low) + 4;
    return {h: h * 60, s, l};
  };
  const a = hsl(main.hex);
  // Shades of the main colour count with it: a dark grey bar lit in two greys is dark grey.
  const near = (hex: string) => {
    const b = hsl(hex);
    const hue = Math.abs(((b.h - a.h + 540) % 360) - 180);
    return Math.abs(b.l - a.l) < 0.15 && ((a.s < 0.2 && b.s < 0.2) || hue < 30);
  };
  const mainShare = main.share + rest.filter((colour) => near(colour.hex)).reduce((sum, colour) => sum + colour.share, 0);
  const apart = rest.find((colour) => {
    if (colour.share < 0.15) return false;
    const b = hsl(colour.hex);
    const hue = Math.abs(((b.h - a.h + 540) % 360) - 180);
    return Math.abs(b.l - a.l) > 0.3 || (a.s > 0.25 && b.s > 0.25 && hue > 50);
  });
  if (apart && mainShare + apart.share >= 0.5) {
    const first = colourName(main.hex);
    const second = colourName(apart.hex);
    return first === second ? first : `${first} and ${second}`;
  }
  return mainShare >= 0.4 ? colourName(main.hex) : null;
}

/**
 * Number of seats, for the pieces where it is the defining feature.
 * Matched from digits only, so no brand text is carried across.
 */
function seatCount(name: string): number | null {
  const match = /(\d)\s*-?\s*(seat|seater|szem(é|e)lyes|üléses|uleses)/i.exec(name);
  return match ? Number(match[1]) : null;
}

function matchAll(source: string, table: [RegExp, string][]): string[] {
  const found: string[] = [];
  for (const [pattern, word] of table) {
    if (pattern.test(source) && !found.includes(word)) found.push(word);
  }
  return found;
}

/**
 * A neutral visual description of a piece, built only from a controlled
 * vocabulary — category, colour, material, form and measured size.
 *
 * The product name is never copied into a prompt. Brand and model names are
 * trademarks and asking an image model for them by name invites both
 * copyright trouble and a worse picture; what the model actually needs is
 * what the thing looks like, which the reference photo and this description
 * supply between them. With what its 3D model shows (src/data/itemForm.ts),
 * a noun that names compartments leaves them to the measured words.
 */
/** Gardens', parks' and stations' pieces, and a workshop's lift, said as one sees them; a label alone says too little. */
const OUTDOOR_PHRASES: Partial<Record<ItemCategory, string>> = {
  tree: 'mature deciduous tree with a full rounded crown, planted in the ground',
  lawn: 'flat area of mown green lawn laid on the ground',
  gardenShed: 'wooden garden shed with a door at the front and a mono-pitch roof',
  raisedBed: 'raised wooden garden bed full of soil and vegetables',
  trampoline: 'round garden trampoline with a safety net on poles',
  parkBench: 'park bench of wooden slats on cast metal end frames',
  gardenBench: 'wooden garden bench with a slatted back',
  picnicTable: 'wooden picnic table with its two benches joined to it',
  playStructure: 'playground tower with a pitched roof, a slide down one side and a ladder up the other',
  swingSet: 'playground swing set: an A-frame at each end, a beam across and two seats on chains',
  streetLight: 'park street light on a slim dark pole',
  bikeRack: 'row of steel hoop bicycle stands',
  platformShelter: 'platform waiting shelter with a flat canopy, glazed back and ends, and a bench inside',
  departureBoard: 'passenger information display showing departures',
  ticketGate: 'ticket gate with glass paddles',
  waitingSeats: 'row of beam-mounted waiting room seats',
  vehicleLift: 'two-post car lift: two tall steel posts with swing arms and a beam across the top',
  tyreChanger: 'tyre changing machine',
  wheelBalancer: 'wheel balancing machine',
  bikeRepairStand: 'bicycle repair stand with a clamp on a post',
};

export function describeAppearance(item: Item, anatomy?: ModelAnatomy | null): string {
  // A description written by hand beats anything derived — it is the only
  // way to convey what a photo shows but the vocabulary cannot name.
  if (item.description && item.description.trim()) return item.description.trim();

  const category = getCategory(item.category);
  // The retailer's own colour word first; failing that, the colours its photo shows.
  const colour = nameColours(item.name) ?? photoColours(item);
  const materials = matchAll(item.name, MATERIAL_WORDS).slice(0, 2);
  const forms = matchAll(item.name, FORM_WORDS).slice(0, 2);
  const seats = seatCount(item.name);

  const found = matchAll(item.name, NAME_NOUNS)[0];
  const named = anatomy?.compartments ? found?.replace(/ with open square compartments$/, '') : found;
  const part = item.category === 'generic' ? matchAll(item.name, PART_NOUNS)[0] : undefined;
  const chairs = /(\d)\s*(sz(é|e)k|chairs|st(ü|u)hl)/i.exec(item.name);

  const noun =
    named === 'dining table with chairs' && chairs
      ? `dining table with ${['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'][Number(chairs[1])] ?? chairs[1]} chairs`
      : named ??
        part ??
        (item.category === 'tv'
          ? 'flat-screen TV'
          : item.category === 'hangingChair'
            ? item.ceilingMounted
              ? 'hanging egg chair (a teardrop-shaped open-weave basket with seat cushions, open at the front, hung from the ceiling on a chain)'
              : 'hanging egg chair (a teardrop-shaped open-weave basket with seat cushions, open at the front, hung by a spring from a curved C-shaped steel stand on a round base ring)'
          : item.category === 'birdFeeder'
            ? 'bird feeder (a small open feeding house of round wooden logs with a pitched shingle roof on four corner posts, on a tall round wooden post with a three-legged stand braced by bars at its feet)'
          : item.category === 'dogHouse'
            ? `dog house with a perfectly flat, level roof (no pitch, no gable) overhanging its walls a little, raised on low runners, its door opening in the front towards its ${item.doorSide === 'right' ? 'right' : 'left'} side as one faces it`
          : seats && (item.category === 'sofa' || item.category === 'armchair')
            ? `${seats}-seat ${category.label.toLowerCase()}`
            : OUTDOOR_PHRASES[item.category] ?? category.label.toLowerCase());

  // A word can be both a colour and a material ("terracotta"); say it once.
  const qualifiers = [...new Set([...forms, colour, ...materials].filter(Boolean) as string[])];
  return qualifiers.length > 0 ? `${qualifiers.join(' ')} ${noun}` : noun;
}

/** The same treatment for a flooring product. */
export function describeFlooring(flooring: RoomFlooring | null, fallbackFinish: string): string {
  if (!flooring) return `${fallbackFinish.charAt(0).toLowerCase()}${fallbackFinish.slice(1)} flooring`;

  const colour = extractColour(flooring.name);
  const materials = matchAll(flooring.name, MATERIAL_WORDS).slice(0, 2);
  const effect = /\bt(ö|o)lgy\b|\boak\b/i.test(flooring.name)
    ? 'oak-effect'
    : /\bwalnut\b|\bdi(ó|o)\b/i.test(flooring.name)
      ? 'walnut-effect'
      : null;
  const plank = /\bspc\b|\blvt\b|\bvinyl\b|\blaminate\b|\bpadl(ó|o)\b|\bplank\b/i.test(flooring.name);

  // "oak-effect oak" reads badly; the effect already names the wood.
  const colourWord = effect && colour && effect.startsWith(colour) ? null : colour;

  const qualifiers = [effect, colourWord, ...materials].filter(Boolean) as string[];
  const noun = plank ? 'plank flooring' : 'floor tiles';
  return qualifiers.length > 0 ? `${qualifiers.join(' ')} ${noun}` : noun;
}

export interface ReferenceImage {
  label: string;
  url: string;
  /**
   * The picture in the media folder sent with a render: a product's cut-out,
   * else its photo, or a flooring tile. Null when there is none on this
   * machine, as in the browser build.
   */
  file: string | null;
}

/**
 * A product's picture for a render: its cut-out when its photo has been read,
 * else the photo. A photo read as a scene, a box on a table say, shows the
 * product's packaging or its room rather than the product, so none is sent.
 */
export function productReference(item: Item): ReferenceImage | null {
  if (!item.imageUrl && !item.imageFile) return null;
  if (item.appearance?.source === item.imageFile && item.appearance?.kind === 'scene') return null;
  const file = item.appearance?.source === item.imageFile && item.appearance?.cutoutFile ? item.appearance.cutoutFile : item.imageFile ?? null;
  return {label: describeAppearance(item), url: item.imageUrl ?? '', file};
}

/** Pictures sent with a render, at most; electron/ai/imagegen.cjs holds to the same. */
const MAX_ATTACHED = 8;

/** The references a render sends as pictures, each once, in the order the prompt lists them. */
export function referencesToSend(references: ReferenceImage[]): {label: string; file: string}[] {
  const seen = new Set<string>();
  const sent: {label: string; file: string}[] = [];
  for (const reference of references) {
    if (sent.length >= MAX_ATTACHED) break;
    if (!reference.file || seen.has(reference.file)) continue;
    seen.add(reference.file);
    sent.push({label: reference.label, file: reference.file});
  }
  return sent;
}

/**
 * The 3D render that goes with the prompt, said first: it is the one reliable
 * way to keep the geometry, the camera and the distances, which words only
 * approximate. The app's own render sends it; pasting the prompt elsewhere,
 * it is saved from the visualiser or the walkthrough and uploaded with it.
 */
function describeBase(view: string, sheet = false): string {
  if (sheet) {
    return (
      `Base image: the 3D render at the top of the reference sheet that comes with this prompt shows ${view}, rendered in Blender ` +
      'with the actual pieces, materials and daylight. Use it as the base and keep it exactly: its camera angle, framing and ' +
      'perspective, every wall, door and window where it is, and every piece at its place, size and shape. Make it a photograph: ' +
      'real textures, fabric, wood grain, reflections and soft light, the pieces drawn simplified made real as their photos on the sheet show them.'
    );
  }
  return (
    `Base image: the plain 3D render that comes with this prompt shows ${view}. Use it as the base and keep it exactly: its camera angle, ` +
    'framing and perspective, every wall, door and window where it is, and every piece at its place and size. Only turn its ' +
    'flat surfaces into real materials, textures and light. If no render came with it, build the scene from the description below.'
  );
}

/**
 * The product photographs that may come with the prompt, numbered as the
 * description refers to them and as the app labels them when it sends them.
 * Without them, the words describe every piece; no retailer's address, which
 * names its brand.
 */
function describeReferences(references: ReferenceImage[]): string | null {
  const attached = referencesToSend(references);
  if (!attached.length) return null;
  return (
    'Product photographs of the actual pieces may come with it too, numbered as here; make each piece match its own in shape, ' +
    'proportion, colour and material:\n' +
    attached.map((entry, n) => `  ${n + 1}. ${entry.label}`).join('\n') +
    '\nWithout them, render each piece from its description here.'
  );
}

/** The reference sheet, said at the end in place of the photographs: what is on it, and how to use it. */
function describeSheet(entries: SheetEntry[]): string | null {
  if (!entries.length) return null;
  return (
    'The reference sheet: the 3D render across its top, and under it each piece in the picture cut out of that same render, ' +
    'numbered as the description numbers it; one hidden behind others is left off. A piece with a small photograph beside ' +
    'its cut-out, a product or a plant, is drawn simplified: make it look like its photo, the plant its species as photographed, ' +
    'at the size and place the render gives it. Keep every other piece as its cut-out shows it. The sheet itself, its numbers ' +
    'and labels, are not part of the picture to make.'
  );
}

export interface RenderPromptView {
  index: number;
  headingDegrees: number;
  headingLabel: string;
  prompt: string;
  referenceImages: ReferenceImage[];
  /** The pieces in the picture as a reference sheet numbers them, the biggest first. */
  sheet: SheetEntry[];
  /** Metres to the wall straight ahead; the most open heading reads best. */
  wallAhead: number | null;
}

export interface RenderPromptSet {
  room: RoomData;
  cameraAt: Point2D;
  views: RenderPromptView[];
  /** Pieces with no product image; the prompt describes them by name instead. */
  describedByName: string[];
}

function toRadians(degrees: number) {
  return (degrees * Math.PI) / 180;
}

function normaliseDegrees(degrees: number) {
  return ((degrees % 360) + 360) % 360;
}

/** Signed difference in (-180, 180]. */
function relativeAngle(from: number, to: number) {
  const diff = normaliseDegrees(to - from);
  return diff > 180 ? diff - 360 : diff;
}

/** Compass bearing from `origin` to `target`, 0 = north, increasing clockwise. */
export function bearing(origin: Point2D, target: Point2D): number {
  return normaliseDegrees((Math.atan2(target.x - origin.x, -(target.y - origin.y)) * 180) / Math.PI);
}

function distance(a: Point2D, b: Point2D) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Whether segment ab crosses segment cd: a line of sight through a doorway, say. */
function segmentsCross(a: Point2D, b: Point2D, c: Point2D, d: Point2D) {
  const side = (p: Point2D, q: Point2D, r: Point2D) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}

/** Shortest distance from a point to a line segment. */
function distanceToSegment(point: Point2D, a: Point2D, b: Point2D) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSq));
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
}

function distanceToBoundary(point: Point2D, polygon: Point2D[]) {
  let shortest = Infinity;
  for (let i = 0; i < polygon.length; i++) {
    shortest = Math.min(shortest, distanceToSegment(point, polygon[i], polygon[(i + 1) % polygon.length]));
  }
  return shortest;
}

/**
 * Where the camera stands: the point furthest from any wall, so an L-shaped
 * room puts the viewer in the open part rather than inside a corner or, for a
 * concave plan, outside the room altogether.
 */
export function cameraPoint(polygon: Point2D[]): Point2D {
  const xs = polygon.map((p) => p.x);
  const ys = polygon.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);

  let best: Point2D = {x: (minX + maxX) / 2, y: (minY + maxY) / 2};
  let bestClearance = -1;
  const step = Math.max(0.1, Math.min(maxX - minX, maxY - minY) / 24);

  for (let x = minX; x <= maxX; x += step) {
    for (let y = minY; y <= maxY; y += step) {
      const candidate = {x, y};
      if (!isPointInPolygon(candidate, polygon)) continue;
      const clearance = distanceToBoundary(candidate, polygon);
      if (clearance > bestClearance) {
        bestClearance = clearance;
        best = candidate;
      }
    }
  }

  return {x: Number(best.x.toFixed(2)), y: Number(best.y.toFixed(2))};
}

/** How far the wall is along a heading, by intersecting the room outline. */
export function wallDistance(origin: Point2D, headingDegrees: number, polygon: Point2D[]): number | null {
  const radians = toRadians(headingDegrees);
  const dx = Math.sin(radians);
  const dy = -Math.cos(radians);

  let nearest = Infinity;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    const ex = b.x - a.x;
    const ey = b.y - a.y;

    const denominator = dx * ey - dy * ex;
    if (Math.abs(denominator) < 1e-9) continue; // parallel

    const t = ((a.x - origin.x) * ey - (a.y - origin.y) * ex) / denominator;
    const u = ((a.x - origin.x) * dy - (a.y - origin.y) * dx) / denominator;
    if (t > 1e-6 && u >= 0 && u <= 1) nearest = Math.min(nearest, t);
  }

  return Number.isFinite(nearest) ? Number(nearest.toFixed(2)) : null;
}

export function extractColour(name: string): string | null {
  for (const [pattern, colour] of COLOUR_WORDS) {
    if (pattern.test(name)) return colour;
  }
  return null;
}

/**
 * The colours a name gives, for a prompt: two joined as one, "barna-zöld"
 * or "grey/white", are both named ("brown and green"), as a two-tone piece
 * is; otherwise the one extractColour finds.
 */
export function nameColours(name: string): string | null {
  const found = COLOUR_WORDS.flatMap(([pattern, colour]) => {
    const match = pattern.exec(name);
    return match ? [{colour, at: match.index, end: match.index + match[0].length}] : [];
  }).sort((a, b) => a.at - b.at);
  for (let i = 0; i + 1 < found.length; i++) {
    const [a, b] = [found[i], found[i + 1]];
    if (a.colour !== b.colour && /^\s*[-/]\s*$/.test(name.slice(a.end, b.at))) return `${a.colour} and ${b.colour}`;
  }
  return extractColour(name);
}

/**
 * The colour a product's own photo shows, named: its main colour when the
 * photo was read as a product shot and that colour covers most of it, else
 * null, rather than naming one of several.
 */
export function photoColour(item: Item): string | null {
  const appearance = item.appearance;
  if (!appearance || appearance.kind !== 'cutout' || appearance.source !== item.imageFile) return null;
  const main = appearance.colours[0];
  return main && main.share >= 0.4 ? colourName(main.hex) : null;
}

/** True when `point` lies inside a rotated rectangle. */
export function insideFootprint(point: Point2D, item: Item): boolean {
  const radians = toRadians(-item.placement.rotation);
  const dx = point.x - item.placement.x;
  const dy = point.y - item.placement.y;
  const localX = dx * Math.cos(radians) - dy * Math.sin(radians);
  const localY = dx * Math.sin(radians) + dy * Math.cos(radians);
  return Math.abs(localX) <= item.dimensions.width / 2 && Math.abs(localY) <= item.dimensions.depth / 2;
}

/**
 * The piece this one is standing on, if any: a smaller object whose centre
 * falls on a larger one that has a top surface. This is what turns "a soundbar
 * and a cabinet" into "a soundbar on the cabinet".
 */
export function supportUnder(item: Item, others: Item[]): Item | null {
  // Something hung on the wall or the ceiling rests on nothing, whatever it
  // happens to overlap on the plan.
  if (item.wallMounted || item.ceilingMounted) return null;

  const area = item.dimensions.width * item.dimensions.depth;
  let best: Item | null = null;
  let bestArea = Infinity;

  for (const candidate of others) {
    if (candidate.id === item.id) continue;
    if (!SUPPORTS.has(candidate.category)) continue;

    const candidateArea = candidate.dimensions.width * candidate.dimensions.depth;
    if (candidateArea <= area * 1.3) continue; // must be meaningfully bigger
    if (!insideFootprint(item.placement, candidate)) continue;

    if (candidateArea < bestArea) {
      best = candidate;
      bestArea = candidateArea;
    }
  }

  return best;
}

/** "a sofa" but "an oak dresser" — wrong articles read as machine text. */
function article(following: string): string {
  return /^[aeiou]/i.test(following.trim()) ? 'an' : 'a';
}

/**
 * Which way a piece faces, from the camera's point of view, given its turn
 * relative to the heading. A piece at rotation 0 faces south; one faces the
 * camera when it is turned as the camera looks. An image model can act on
 * "facing you"; it cannot act on "turned 135° from north".
 */
function facingPhrase(turn: number): string {
  const magnitude = Math.abs(turn);
  if (magnitude < 45) return 'its front facing you';
  if (magnitude > 135) return 'seen from behind';
  return turn > 0 ? 'its front facing left' : 'its front facing right';
}

function openingCentre(opening: Opening): Point2D {
  return {x: (opening.start.x + opening.end.x) / 2, y: (opening.start.y + opening.end.y) / 2};
}

function openingsFor(room: RoomData): Opening[] {
  return APARTMENT_DATA.openings.filter(
    (opening) =>
      opening.roomId === room.id || room.windows?.includes(opening.id) || room.doors?.includes(opening.id),
  );
}

/** Nearest compass label for an arbitrary heading. */
export function headingLabelFor(degrees: number): string {
  const normalised = normaliseDegrees(degrees);
  const nearest = HEADINGS.reduce((best, entry) =>
    Math.abs(relativeAngle(entry.degrees, normalised)) < Math.abs(relativeAngle(best.degrees, normalised))
      ? entry
      : best,
  );
  return nearest.label;
}

const NUMBER_WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
const countOf = (n: number) => NUMBER_WORDS[n] ?? String(n);

/** "cabinet doors with a glass panel", not "cabinet door with a glass panels". */
function plural(phrase: string): string {
  const match = /^(.*?)(\s+(?:with|for|on|in)\s+.*)?$/.exec(phrase);
  const head = match?.[1] ?? phrase;
  const tail = match?.[2] ?? '';
  const many = /(s|x|ch|sh)$/i.test(head) ? `${head}es` : /[^aeiou]y$/i.test(head) ? `${head.slice(0, -1)}ies` : `${head}s`;
  return `${many}${tail}`;
}

/** A piece's size, rounded as a render needs it: its proportions, not its millimetres. */
function sizeOf(item: Item): string {
  const {width, depth, height} = item.dimensions;
  return `about ${roughLength(width)} wide, ${roughLength(depth)} deep${height ? ` and ${roughLength(height)} tall` : ''}`;
}

/** What a piece is called once it has been introduced: "the sideboard", "the TV". */
export function shortName(item: Item): string {
  const named = matchAll(item.name, NAME_NOUNS)[0];
  const part = item.category === 'generic' ? matchAll(item.name, PART_NOUNS)[0] : undefined;
  const label = getCategory(item.category).label.replace(/\s*\(.*\)\s*/g, '');
  const noun = (named ?? part ?? label).replace(/\s+with\s.*$/, '');
  // Lower case, but an acronym as it is: "TV", "UPS".
  return noun
    .split(' ')
    .map((word) => (/^[A-Z0-9-]+$/.test(word) && /[A-Z]{2}/.test(word) ? word : word.toLowerCase()))
    .join(' ');
}

/**
 * A piece, as said in a prompt: what it is, its measured size, and its form
 * as its model shows it, stored with the model when it was made, bracketed
 * after the size so it reads as one with it.
 */
function describePiece(item: Item): {appearance: string; size: string; form: string | null; text: string} {
  const anatomy = currentAnatomy(item);
  // A description written as sentences, a plant's, without its last full stop, as its size follows it.
  const appearance = describeAppearance(item, anatomy).replace(/\.\s*$/, '');
  const form = describeForm(anatomy, appearance);
  const size = sizeOf(item);
  return {appearance, size, form, text: `${size}${form ? ` (${form})` : ''}`};
}

/** How the things in a picture are numbered among the product photographs sent with it. */
type PhotoNumbers = Map<string, number>;

/** What a piece, or copies of it side by side, is pointed to by: its product photograph, or its number on the reference sheet. */
type Note = (items: Item[]) => string;

function photoNote(numbers: PhotoNumbers): Note {
  return (items) => {
    const file = productReference(items[0])?.file;
    const n = file ? numbers.get(file) : undefined;
    return n ? `product photograph ${n}` : '';
  };
}

function sheetNote(numbers: Map<string, number>): Note {
  return (items) => {
    const ns = items.map((item) => numbers.get(item.id)).filter((n): n is number => Boolean(n));
    if (!ns.length) return '';
    return ns.length === 1 ? `piece ${ns[0]} on the reference sheet` : `pieces ${ns.slice(0, -1).join(', ')} and ${ns[ns.length - 1]} on the reference sheet`;
  };
}

/** Whether the views draw a piece by its maker's own model, as true to it as its photo (src/three/itemObject.ts usesModel). */
export function makersModel(item: Item): boolean {
  return Boolean(item.model?.use && item.model.file && item.model.style === 'product') && (isDesignModel(item) || !DRAWN_TYPES.has(item.category));
}

/** A piece on the reference sheet: its number, what it is, and its photo where its model is a simplified one. */
export interface SheetEntry {
  id: string;
  number: number;
  label: string;
  /** Its product picture, for its look, where the 3D views draw it by a model made from its photo, or by its type's shape. */
  photo: ReferenceImage | null;
  /** A catalogue plant's own picture (public/plants), as the page loads it, where it has no product picture of its own. */
  photoUrl?: string | null;
}

/** What is fitted to a piece or stands on it, grouped: "on top of it: a black soundbar …; fitted to its front: two …". */
const NESTED: Partial<Record<string, string>> = {
  onTopOf: 'on top of it',
  inside: 'inside it',
  frontOf: 'fitted to its front',
  behind: 'behind it',
  leftOf: 'against its left-hand side',
  rightOf: 'against its right-hand side',
  under: 'under it',
  above: 'on the wall above it',
};

function describeNested(children: {item: Item; relation: string}[], note: Note): string {
  const byRelation = new Map<string, Item[]>();
  for (const {item, relation} of children) byRelation.set(relation, [...(byRelation.get(relation) ?? []), item]);
  const parts: string[] = [];
  for (const [relation, items] of byRelation) {
    // Copies of one product, said once with how many.
    const groups = new Map<string, Item[]>();
    for (const item of items) {
      const key = `${describeAppearance(item)}|${item.dimensions.width}|${item.dimensions.height ?? ''}`;
      groups.set(key, [...(groups.get(key) ?? []), item]);
    }
    const said = [...groups.values()].map((group) => {
      const item = group[0];
      const {appearance, text} = describePiece(item);
      const photo = note(group);
      const lead = group.length === 1 ? `${article(appearance)} ${appearance}` : `${countOf(group.length)} ${plural(appearance)}`;
      return `${lead}, ${text}${photo ? `, ${photo}` : ''}`;
    });
    parts.push(`${NESTED[relation] ?? relationPhrase(relation as never)}: ${said.join('; ')}`);
  }
  return parts.join('; ');
}

/** Where a piece is off the floor, if it is. */
function heightPhrase(item: Item, balustrade: Balustrade, ceilings: CeilingHeights): string {
  const edge = parapetPhrase(item, balustrade);
  if (edge) return edge;
  if (item.ceilingMounted) {
    return hangsBelow(item, ceilings) >= 0.02
      ? `hanging from the ceiling on a cord, its bottom about ${roughLength(ceilingMountHeight(item, ceilings))} above the floor`
      : 'fixed flush to the ceiling';
  }
  if (item.wallMounted) {
    if (typeof item.mountHeight !== 'number') return 'hung on the wall, clear of the floor';
    const middle = item.mountHeight + (item.dimensions.height ?? 0) / 2;
    const level = middle > 1.9 ? 'high on the wall' : middle > 1.2 ? 'on the wall at about eye height' : 'low on the wall';
    return `hung ${level}, its bottom edge about ${roughLength(item.mountHeight)} above the floor`;
  }
  return 'standing on the floor';
}

/**
 * One prompt for one pose. Used both for the fixed turnaround and for
 * wherever the viewer happens to be standing during a walkthrough.
 *
 * Its first word is the 3D render of the view that goes with it: the one
 * reliable way to keep the geometry, the camera and the distances. Then, as
 * one would brief a photographer: the shot, the light and where it comes
 * from, the room, its largest things (the pieces with the biggest faces, the
 * doors and wide windows), each placed in the room, and then the rest, each
 * placed by them: "immediately to the left of the terrace door", "on the
 * wall above the sideboard" (blok-core/src/data/promptLayout.ts). Every piece with its
 * size rounded, its form as its 3D model shows it, its photograph if one
 * comes with the prompt, and where in the picture it falls; no coordinates,
 * which image models read and ignore. Pasted into a chat with no pictures,
 * it still describes everything.
 *
 * @param turnaround set for the eight-view set, so each prompt can tell the
 *   model it belongs to a series
 */
export function buildViewPrompt(
  room: RoomData,
  allInThisRoom: Item[],
  flooring: RoomFlooring | null,
  camera: Point2D,
  degrees: number,
  options: {
    index?: number;
    turnaround?: boolean;
    balustrade: Balustrade;
    surroundings: Surroundings;
    /** The plan's own heights when not given. */
    ceilings?: CeilingHeights;
    /** The picture, the same as the blockout's. */
    frame?: RenderFrame;
    /**
     * The rest of the flat's pieces: those seen through a door or window in
     * view, on the terrace or in the next room, are in the prompt too.
     */
    around?: Item[];
    /**
     * Written for a Blender still and its reference sheet (src/blender/sheet.ts):
     * the base is the Blender render, and each piece is pointed to by its
     * number on the sheet rather than by a product photograph.
     */
    sheet?: boolean;
  },
): RenderPromptView {
  const {balustrade} = options;
  const frame = options.frame ?? RENDER_FRAME;
  const ceilings = options.ceilings ?? defaultCeilings();
  const outside = describeSurroundings(options.surroundings);
  // Hidden pieces are not in the room as far as a render is concerned.
  const itemsInThisRoom = allInThisRoom.filter((item) => !item.hidden);
  const index = options.index ?? 0;
  const label = headingLabelFor(degrees);
  const subject = room.englishName.toLowerCase();
  const basis = viewBasis(camera, degrees, frame);
  // The walls that are there: a plan's wall, or a door or window, at the room's edge.
  const roomOpenings = openingsFor(room);
  const walls = viewWalls(
    room.polygon,
    basis,
    (point, out) => wallAt(point, out),
    (a, b) => {
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      return roomOpenings.some((opening) => {
        const along = Math.abs(((opening.end.x - opening.start.x) * (b.x - a.x) + (opening.end.y - opening.start.y) * (b.y - a.y)) / (Math.max(1e-6, opening.width) * Math.max(1e-6, length)));
        const centre = openingCentre(opening);
        const t = ((centre.x - a.x) * (b.x - a.x) + (centre.y - a.y) * (b.y - a.y)) / Math.max(1e-6, length * length);
        const off = Math.abs(((centre.x - a.x) * (b.y - a.y) - (centre.y - a.y) * (b.x - a.x)) / Math.max(1e-6, length));
        return along > 0.85 && t > -0.05 && t < 1.05 && off < 0.45;
      });
    },
  );
  // The left wall, which positions on the wall ahead are measured from: the one reaching furthest ahead.
  const leftWall = walls.filter((wall) => wall.surface === 'left').sort((a, b) => inView(basis, b.end).ahead - inView(basis, a.end).ahead)[0];
  const rightWall = walls.filter((wall) => wall.surface === 'right').sort((a, b) => inView(basis, b.end).ahead - inView(basis, a.end).ahead)[0];
  const fromLeft = (p: Point2D) => (leftWall ? (p.x - leftWall.start.x) * leftWall.normal.x + (p.y - leftWall.start.y) * leftWall.normal.y : null);
  // The terrace is outdoors: no ceiling, no interior walls, and the thing
  // enclosing it is a balustrade.
  const outdoors = room.id === BALCONY_ROOM_ID;

  const xs = room.polygon.map((p) => p.x);
  const ys = room.polygon.map((p) => p.y);

  // ---- what is in the picture ----------------------------------------------------------
  const outlineOf = (item: Item) => footprint(item.placement, item.dimensions.width, item.dimensions.depth, item.placement.rotation);
  /** What a piece stands on or is fitted to, among those given: a stated attachment, else the piece under it. */
  const hostIn = (item: Item, pool: Item[]): {host: Item; relation: string} | null => {
    // A saucer is said with the pot standing in it, "under it: a plant saucer", the pot keeping its plant.
    if (SAUCERS.has(item.category)) {
      const pot = pool.find((entry) => entry.id !== item.id && POTS.has(entry.category) && insideFootprint(entry.placement, item));
      if (pot) return {host: pot, relation: 'under'};
    }
    if (item.attachment) {
      const host = pool.find((entry) => entry.id === item.attachment!.toId);
      if (host && SAUCERS.has(host.category) && POTS.has(item.category)) return null;
      if (host) return {host, relation: item.attachment.relation};
    }
    if (parapetPhrase(item, balustrade)) return null;
    const support = supportUnder(item, pool);
    return support ? {host: support, relation: 'onTopOf'} : null;
  };
  const nest = (pool: Item[]) => {
    const children = new Map<string, {item: Item; relation: string}[]>();
    const roots: Item[] = [];
    for (const item of pool) {
      const held = hostIn(item, pool);
      if (held) children.set(held.host.id, [...(children.get(held.host.id) ?? []), {item, relation: held.relation}]);
      else roots.push(item);
    }
    return {children, roots};
  };
  /**
   * Whether the camera sees a point: the line to it crosses no wall of the
   * rooms given, the room's own and the one beyond a door, but through a
   * door or window in view; a balustrade, no wall, it may cross. An L-shaped
   * terrace hides its far arm behind the building's corner.
   */
  const roomOpeningsInView = openingsFor(room).filter((opening) => inPicture(basis, [opening.start, opening.end]));
  const centreOf = (outline: Point2D[]) => ({x: outline.reduce((s, p) => s + p.x, 0) / outline.length, y: outline.reduce((s, p) => s + p.y, 0) / outline.length});
  const clear =(target: Point2D, rooms: RoomData[]) => {
    for (const each of rooms) {
      const polygon = each.polygon;
      for (let i = 0; i < polygon.length; i++) {
        const a = polygon[i];
        const b = polygon[(i + 1) % polygon.length];
        if (!segmentsCross(camera, target, a, b)) continue;
        // Where it crosses the edge, and which way is out of the room there.
        const ex = b.x - a.x;
        const ey = b.y - a.y;
        const denominator = (target.x - camera.x) * ey - (target.y - camera.y) * ex;
        const t = ((a.x - camera.x) * ey - (a.y - camera.y) * ex) / denominator;
        const at = {x: camera.x + (target.x - camera.x) * t, y: camera.y + (target.y - camera.y) * t};
        if (roomOpeningsInView.some((opening) => distanceToSegment(at, opening.start, opening.end) < 0.15)) continue;
        const length = Math.hypot(ex, ey) || 1;
        const normal = {x: ey / length, y: -ex / length};
        const out = isPointInPolygon({x: at.x + normal.x * 0.02, y: at.y + normal.y * 0.02}, polygon) ? {x: -normal.x, y: -normal.y} : normal;
        if (wallAt(at, out)) return false;
      }
    }
    return true;
  };
  /** The points of an outline the camera may see it by: its middle, and its corners a little in from its edges. */
  const sightPoints = (outline: Point2D[]) => {
    const middle = centreOf(outline);
    return [middle, ...outline.map((p) => ({x: p.x + (middle.x - p.x) * 0.15, y: p.y + (middle.y - p.y) * 0.15}))];
  };
  const seen = (outline: Point2D[], rooms: RoomData[] = [room]) => inPicture(basis, outline) && sightPoints(outline).some((point) => clear(point, rooms));
  /** An opening, a door or window in a wall, by points along it brought a hand's width towards the camera. */
  const openingSeen = (opening: Opening) =>
    inPicture(basis, [opening.start, opening.end]) &&
    [0.15, 0.5, 0.85].some((share) => {
      const p = {x: opening.start.x + (opening.end.x - opening.start.x) * share, y: opening.start.y + (opening.end.y - opening.start.y) * share};
      const away = Math.hypot(camera.x - p.x, camera.y - p.y) || 1;
      return clear({x: p.x + ((camera.x - p.x) / away) * 0.05, y: p.y + ((camera.y - p.y) / away) * 0.05}, [room]);
    });

  const {children, roots} = nest(itemsInThisRoom);
  const shownRoots = roots.filter((item) => seen(outlineOf(item)));
  const shownItems = shownRoots.flatMap((item) => [item, ...(children.get(item.id) ?? []).map((child) => child.item)]);
  const shownOpenings = roomOpeningsInView.filter(openingSeen);
  const shownFixtures = fixturesForRoom(room.id).filter((fixture) => seen(footprint(fixture.centre, fixture.width, fixture.depth, fixture.rotation)));

  // Every piece of the flat, for how high each is, as the 3D views place it, and for what is seen through a door.
  const everything = [...itemsInThisRoom, ...(options.around ?? []).filter((item) => !item.hidden && !itemsInThisRoom.some((own) => own.id === item.id))];
  const baseOf = (item: Item) => mountingHeight(item, everything, balustrade, ceilings);

  // ---- what is seen through a door or window: the terrace, the next room ---------------------
  /** The room on the other side of an opening in view, and the wall it is in. */
  const otherSide = (opening: Opening) => {
    const wall = againstWall([opening.start, opening.end], walls, 0.45, 0.6);
    if (!wall) return null;
    const centre = openingCentre(opening);
    const beyond = findRoomAt({x: centre.x - wall.wall.normal.x * 0.6, y: centre.y - wall.wall.normal.y * 0.6});
    return beyond && beyond.id !== room.id ? {wall, beyond} : null;
  };
  const throughs: {opening: Opening; beyond: RoomData; roots: Item[]; children: Map<string, {item: Item; relation: string}[]>}[] = [];
  const seenThrough = new Set<string>();
  for (const opening of shownOpenings) {
    const side = otherSide(opening);
    if (!side) continue;
    const {sill} = openingHeights(opening);
    const there = everything.filter((item) => findRoomAt(item.placement)?.id === side.beyond.id);
    const visible = there.filter((item) => {
      if (seenThrough.has(item.id)) return false;
      const outline = outlineOf(item);
      if (!inPicture(basis, outline)) return false;
      // Over a window's sill only what reaches above it.
      if (sill > 0.02 && baseOf(item) + (item.dimensions.height ?? 0.5) <= sill) return false;
      // Through this opening, and past no wall on either side of it.
      return sightPoints(outline).some((point) => segmentsCross(camera, point, opening.start, opening.end) && clear(point, [room, side.beyond]));
    });
    if (!visible.length) continue;
    visible.forEach((item) => seenThrough.add(item.id));
    throughs.push({opening, beyond: side.beyond, ...nest(visible)});
  }

  // ---- the photographs, the flooring first, then the biggest in the picture --------------
  const referenceImages: ReferenceImage[] = [];
  if (flooring?.imageUrl) {
    referenceImages.push({label: describeFlooring(flooring, room.floorFinish), url: flooring.imageUrl, file: flooring.imageFile ?? null});
  }
  const presence = (item: Item) => {
    const ahead = Math.max(0.5, inView(basis, item.placement).ahead);
    return (item.dimensions.width * (item.dimensions.height ?? 0.5)) / (ahead * ahead);
  };
  const seenBeyond = everything.filter((item) => seenThrough.has(item.id));
  const inPictureOrder = [...shownItems.sort((a, b) => presence(b) - presence(a)), ...seenBeyond.sort((a, b) => presence(b) - presence(a))];
  for (const item of inPictureOrder) {
    const reference = productReference(item);
    if (reference) referenceImages.push(reference);
  }
  const numbers: PhotoNumbers = new Map(referencesToSend(referenceImages).map((entry, n) => [entry.file, n + 1]));
  // On the sheet, every piece in the picture by a number of its own, the biggest first; Blender's index picture holds up to 255.
  const sheet: SheetEntry[] = inPictureOrder.slice(0, 255).map((item, n) => {
    // A catalogue plant by its own name and picture: "Rosemary", not "plant".
    const species = plantById(item.plant?.id);
    const photo = makersModel(item) ? null : productReference(item);
    return {
      id: item.id,
      number: n + 1,
      label: species ? species.en : shortName(item),
      photo,
      photoUrl: !photo && species ? plantPhotoUrl(species) : null,
    };
  });
  const note = options.sheet ? sheetNote(new Map(sheet.map((entry) => [entry.id, entry.number]))) : photoNote(numbers);

  // ---- each thing, where it is as the camera sees it ------------------------------------------
  // The far wall's width between the side walls, where both are there to measure from.
  const across =
    leftWall && rightWall
      ? Math.abs((rightWall.start.x - leftWall.start.x) * leftWall.normal.x + (rightWall.start.y - leftWall.start.y) * leftWall.normal.y)
      : null;
  /** Where an outline runs along the wall it is against, and that wall's length: the far wall from its left-hand wall, a side wall out from the camera. */
  const alongWall = (place: WallPlace, outline: Point2D[]) => {
    if (place.wall.surface === 'ahead') {
      const ds = outline.map(fromLeft).filter((d): d is number => d !== null);
      return ds.length
        ? {from: Math.max(0, Math.min(...ds)), to: Math.max(...ds), length: across}
        : {from: place.from, to: place.to, length: place.wall.length};
    }
    const aheads = outline.map((p) => inView(basis, p).ahead);
    return {from: Math.max(0, Math.min(...aheads)), to: Math.max(...aheads), length: inView(basis, place.wall.end).ahead};
  };
  /**
   * Each thing: where it is, for promptLayout, how it is said (its name, and
   * the rest of what is said of it), and its footprint and heights, for its
   * exact position and for what it is close to.
   */
  const things: Placed[] = [];
  const beyondThings: Placed[] = [];
  const said = new Map<string, {name: string; details: string; picture: string; short: string}>();
  const shapes = new Map<string, {outline: Point2D[]; bottom: number; top: number; opening: boolean}>();
  const place = (
    key: string,
    outline: Point2D[],
    wall: WallPlace | null,
    shape: {short: string; bottom: number; top: number; presence: number; opening?: boolean},
    words: {name: string; details: string},
    into: Placed[] = things,
  ) => {
    const view = inView(basis, centreOf(outline));
    const run = wall ? alongWall(wall, outline) : null;
    const spread = outline.map((p) => inView(basis, p).across);
    into.push({
      key,
      short: shape.short,
      surface: wall?.wall.surface ?? null,
      from: run?.from ?? Math.min(...spread),
      to: run?.to ?? Math.max(...spread),
      wallLength: run?.length ?? null,
      ahead: view.ahead,
      across: view.across,
      bottom: shape.bottom,
      top: shape.top,
      presence: shape.presence,
      opening: Boolean(shape.opening),
    });
    said.set(key, {...words, picture: describePictureSpan(pictureSpan(basis, outline)), short: shape.short});
    shapes.set(key, {outline, bottom: shape.bottom, top: shape.top, opening: Boolean(shape.opening)});
  };

  // Chairs at a table are said with it, "a table with four chairs round it", not each by the table.
  const tucked = new Map<string, Item[]>();
  const seated = new Set<string>();
  for (const seat of shownRoots.filter((item) => SEATS.has(item.category) && !item.wallMounted && !children.get(item.id))) {
    const table = shownRoots
      .filter((item) => TABLES.has(item.category))
      .map((item) => {
        const r = toRadians(-item.placement.rotation);
        const dx = seat.placement.x - item.placement.x;
        const dy = seat.placement.y - item.placement.y;
        const x = Math.abs(dx * Math.cos(r) - dy * Math.sin(r)) - item.dimensions.width / 2;
        const y = Math.abs(dx * Math.sin(r) + dy * Math.cos(r)) - item.dimensions.depth / 2;
        return {item, gap: Math.max(x, y)};
      })
      .filter((entry) => entry.gap <= 0.45)
      .sort((a, b) => a.gap - b.gap)[0]?.item;
    if (!table) continue;
    tucked.set(table.id, [...(tucked.get(table.id) ?? []), seat]);
    seated.add(seat.id);
  }
  const atTable = (table: Item) => {
    const seats = tucked.get(table.id);
    if (!seats) return '';
    const kinds = new Map<string, Item[]>();
    for (const seat of seats) kinds.set(describeAppearance(seat), [...(kinds.get(describeAppearance(seat)) ?? []), seat]);
    const said = [...kinds].map(([look, same]) => (same.length === 1 ? `${article(look)} ${look}` : `${countOf(same.length)} ${plural(look)}`));
    return ` with ${said.join(' and ')} ${seats.length > 2 ? 'round it' : 'at it'}`;
  };

  /** A piece, or copies of it side by side, as said and as placed: its name, what is said of it, its short name, heights and face. */
  const piece = (group: Item[], nested: {item: Item; relation: string}[] | undefined) => {
    const item = group[0];
    const count = group.length;
    const {appearance, text} = describePiece(item);
    const photo = note(group);
    const oriented = getCategory(item.category).oriented && !item.ceilingMounted;
    const facing = oriented ? `, ${facingPhrase(relativeAngle(degrees, item.placement.rotation))}` : '';
    const bottom = baseOf(item);
    const {width, depth, height = 0.5} = item.dimensions;
    return {
      shape: {
        short: count > 1 ? plural(shortName(item)) : shortName(item),
        bottom,
        top: bottom + height,
        presence: count * Math.max(width * height, width * depth * 0.5),
      },
      words: {
        name: count > 1 ? `${countOf(count)} ${plural(appearance)} side by side` : `${article(appearance)} ${appearance}${atTable(item)}`,
        details:
          `${count > 1 ? 'each ' : ''}${text}, ${heightPhrase(item, balustrade, ceilings)}${facing}` +
          `${photo ? ` (${photo})` : ''}${nested ? `; ${describeNested(nested, note)}` : ''}`,
      },
    };
  };

  // The pieces, copies of one product side by side along one wall said as one: "two white bookcases side by side".
  const sameProduct = (a: Item, b: Item) =>
    describeAppearance(a) === describeAppearance(b) &&
    a.dimensions.width === b.dimensions.width &&
    a.dimensions.height === b.dimensions.height &&
    Boolean(a.wallMounted) === Boolean(b.wallMounted) &&
    !children.get(a.id) &&
    !children.get(b.id) &&
    !tucked.get(a.id) &&
    !tucked.get(b.id);
  const runs: {items: Item[]; outline: Point2D[]; wall: WallPlace | null}[] = [];
  for (const item of shownRoots) {
    if (seated.has(item.id)) continue;
    const outline = outlineOf(item);
    const wall = againstWall(outline, walls, item.wallMounted ? 0.35 : 0.3);
    const next = wall
      ? runs.find((run) => {
          if (!run.wall || run.wall.wall !== wall.wall || !sameProduct(run.items[0], item)) return false;
          const a = alongWall(run.wall, run.outline);
          const b = alongWall(wall, outline);
          return Math.max(a.from, b.from) - Math.min(a.to, b.to) <= 0.15;
        })
      : undefined;
    if (next) {
      next.items.push(item);
      next.outline = [...next.outline, ...outline];
    } else runs.push({items: [item], outline, wall});
  }
  for (const run of runs) {
    const {shape, words} = piece(run.items, children.get(run.items[0].id));
    place(run.items[0].id, run.outline, run.wall, shape, words);
  }

  const roomCeiling = outdoors ? 3 : ceilingFor(ceilings, room.id);
  for (const opening of shownOpenings) {
    const outline = [opening.start, opening.end];
    const wall = againstWall(outline, walls, 0.45, 0.6);
    const {sill, head} = openingHeights(opening);
    // What lies through it: the terrace, another room, or outside.
    const beyond = otherSide(opening)?.beyond ?? null;
    const into = beyond ? beyond.englishName.toLowerCase() : null;
    const ontoTerrace = beyond?.id === BALCONY_ROOM_ID && !outdoors;
    const [kind, short] =
      opening.type === 'door'
        ? [`doorway${into ? ` into the ${into}` : ''}`, into ? `door to the ${into}` : 'doorway']
        : opening.type === 'opening'
          ? ['open archway', 'archway']
          : sill <= 0.02
            ? ontoTerrace
              ? ['glazed door onto the terrace', 'terrace door']
              : ['window reaching down to the floor', 'tall window']
            : ['window', 'window'];
    const heights =
      sill <= 0.02
        ? head >= roomCeiling - 0.1
          ? 'from the floor to the ceiling'
          : `from the floor to about ${roughLength(head)}`
        : `its sill about ${roughLength(sill)} above the floor${head >= roomCeiling - 0.1 ? ', its head at the ceiling' : ''}`;
    place(
      opening.id,
      outline,
      wall,
      {short, bottom: sill, top: head, presence: opening.width * (head - sill), opening: true},
      {name: `${article(kind)} ${kind}`, details: `about ${roughLength(opening.width)} wide, ${heights}`},
    );
  }

  for (const fixture of shownFixtures) {
    const outline = footprint(fixture.centre, fixture.width, fixture.depth, fixture.rotation);
    const short = fixture.name
      .split(' ')
      .map((word) => (/^[A-Z]{2,}$/.test(word) ? word : word.toLowerCase()))
      .join(' ');
    place(
      fixture.id,
      outline,
      againstWall(outline, walls, 0.3),
      {short, bottom: 0, top: fixture.height, presence: fixture.width * fixture.height},
      {
        name: describeFixture(fixture),
        details: `about ${roughLength(fixture.width)} wide, ${roughLength(fixture.depth)} deep and ${roughLength(fixture.height)} tall`,
      },
    );
  }

  // What is seen through each opening, as pieces of their own: not anchors, but placed and measured as the rest are.
  for (const through of throughs) {
    for (const item of through.roots) {
      const {shape, words} = piece([item], through.children.get(item.id));
      place(item.id, outlineOf(item), null, shape, words, beyondThings);
    }
  }

  const anchors = chooseAnchors(things);
  // Every thing told apart from another of its kind, by where it is; each says what it is called where it is introduced.
  distinctShortNames([...things, ...beyondThings]);
  const rest = things.filter((thing) => !anchors.includes(thing)).sort((a, b) => b.presence - a.presence);
  const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

  // What each piece is close to, in the plan: directly above or below one, or a few centimetres clear of one.
  const pieces = [...things, ...beyondThings].filter((thing) => !thing.opening);
  const cm = (metres: number) => Math.round(metres * 100);
  const footprintGap = (a: Point2D[], b: Point2D[]) => {
    if (a.some((p) => isPointInPolygon(p, b)) || b.some((p) => isPointInPolygon(p, a))) return 0;
    return Math.min(...a.map((p) => distanceToBoundary(p, b)), ...b.map((p) => distanceToBoundary(p, a)));
  };
  const closeTo = (thing: Placed): string => {
    const own = shapes.get(thing.key)!;
    const others = pieces.filter((other) => other.key !== thing.key);
    // Above or below another at the same place across the floor, as a planter on the railing over a box at its foot.
    for (const other of others) {
      const theirs = shapes.get(other.key)!;
      const apart = own.top <= theirs.bottom + 0.02 || theirs.top <= own.bottom + 0.02;
      // In line: centres within half the wider one's short side and a hand's width, as a planter hung over the railing sits out beyond the box below it.
      const width = Math.max(...[own, theirs].map((shape) => Math.min(distance(shape.outline[0], shape.outline[1]), distance(shape.outline[1], shape.outline[2]))));
      if (apart && distance(centreOf(own.outline), centreOf(theirs.outline)) <= Math.max(0.15, width / 2) + 0.1) {
        return `, directly ${own.top <= theirs.bottom + 0.02 ? 'below' : 'above'} the ${other.short}, in line with it`;
      }
    }
    // Clear of the nearest piece at its height, said so they are drawn apart.
    const near = others
      .map((other) => ({other, gap: footprintGap(own.outline, shapes.get(other.key)!.outline)}))
      .filter(({other, gap}) => gap < 0.3 && own.bottom < shapes.get(other.key)!.top && shapes.get(other.key)!.bottom < own.top)
      .sort((a, b) => a.gap - b.gap)[0];
    if (!near) return '';
    return near.gap < 0.01
      ? `, touching the ${near.other.short}, beside it, not in it or on it`
      : `, ${cm(near.gap)} cm clear of the ${near.other.short}${near.gap < 0.1 ? ', beside it, not in it or on it' : ''}`;
  };
  const line = (thing: Placed, where: string) => {
    const words = said.get(thing.key)!;
    const picture = words.picture === 'the left edge to right edge' ? 'across the whole picture' : `${words.picture} of the picture`;
    // One told apart from another of its kind says what it is called after.
    const called = thing.short !== words.short ? `, the ${thing.short}` : '';
    return `  - ${capital(words.name)}${called}, ${where}${thing.opening ? '' : closeTo(thing)} (${picture}): ${words.details}.`;
  };

  // ---- the prompt: the base picture, the shot, the light, the room, its anchors, then the rest ----
  const lines: string[] = [];
  lines.push(describeBase('exactly this view, from this camera', options.sheet));

  const toWall = wallDistance(camera, degrees, room.polygon);
  const edge = outdoors ? 'edge' : 'wall';
  lines.push(
    `Photorealistic ${outdoors ? 'exterior' : 'interior'} photograph of a ${subject}, taken standing in it at eye height, ` +
      `looking ${label}, the camera perfectly level; a wide-angle lens, about ${frame.lensMm} mm full-frame, in a ${frame.aspectLabel} frame` +
      (toWall !== null ? `; the ${outdoors ? 'far edge' : 'far wall'} about ${roughLength(toWall)} away.` : '.') +
      (options.turnaround
        ? ` View ${index + 1} of 8 in a turnaround from one spot: keep the ${outdoors ? 'terrace' : 'room'}, light and materials identical across all eight.`
        : ''),
  );

  // The light first, and where it comes from: the glazing in view, or out of the picture.
  const windows = openingsFor(room).filter((opening) => opening.type === 'window');
  const glazing = anchors.find((thing) => thing.opening && /window|terrace door/.test(thing.short)) ?? things.find((thing) => thing.opening && /window|terrace door/.test(thing.short));
  // The project's sun and sky (src/data/sunlight.ts): where the sun is from the camera, and whether it shines in.
  const sunlight = options.surroundings.sunlight ?? DEFAULT_SUNLIGHT;
  const north = planNorth().bearing;
  const toward = sunOnPlan(sunlight, north);
  // The room's windows the sun shines in at: those whose outside faces it.
  const sunWindows =
    outdoors || directSun(sunlight) === 0
      ? []
      : windows.filter((opening) => {
          const length = Math.hypot(opening.end.x - opening.start.x, opening.end.y - opening.start.y);
          if (length < 1e-6) return false;
          const normal = {x: -(opening.end.y - opening.start.y) / length, y: (opening.end.x - opening.start.x) / length};
          const centre = openingCentre(opening);
          // The normal pointing out of the room: the side its own floor is not on.
          const inward = isPointInPolygon({x: centre.x + normal.x * 0.3, y: centre.y + normal.y * 0.3}, room.polygon);
          const out = inward ? {x: -normal.x, y: -normal.y} : normal;
          return out.x * toward.x + out.y * toward.y > 0.2;
        });
  lines.push(
    promptLight(sunlight, {
      north,
      heading: degrees,
      outdoors,
      glazing: glazing ? `${glazing.short}, ${placeInRoom(glazing)}` : null,
      windows: windows.length > 0,
      sunIn: sunWindows.length > 0,
      // The glazing in view is a placed opening, keyed by its id.
      sunThroughGlazing: Boolean(glazing) && sunWindows.some((opening) => opening.id === glazing!.key),
    }),
  );

  // On a Blender still the floor is already its photo's, as laid.
  const floorNumber = flooring?.imageFile && !options.sheet ? numbers.get(flooring.imageFile) : undefined;
  const floorText = `${describeFlooring(flooring, room.floorFinish)}${floorNumber ? `, exactly as product photograph ${floorNumber}` : ''}`;
  const roughSpan = `about ${roughLength(Math.max(...xs) - Math.min(...xs))} by ${roughLength(Math.max(...ys) - Math.min(...ys))}`;
  lines.push(
    outdoors
      ? `The ${subject}: ${roughSpan}, open to the sky, no ceiling. Enclosed by ${describeBalustrade(balustrade)}; ` +
          `the building facade behind is rendered white. Floor: ${floorText}.`
      : `The ${subject}: ${roughSpan}, the ceiling about ${roughLength(roomCeiling)} high. ` +
          `Matte white walls and ceiling. Floor: ${floorText}.`,
  );

  if (anchors.length) {
    lines.push(`The main things, largest first; the rest are placed by them:\n${anchors.map((thing, n) => line(thing, placeAnchor(thing, anchors.slice(0, n)))).join('\n')}`);
  }
  if (rest.length) {
    lines.push(`Around them:\n${rest.map((thing) => line(thing, placeByAnchors(thing, anchors))).join('\n')}`);
  }
  // The walls in view with nothing against them, so none is furnished from imagination.
  const bare = walls
    .filter((wall) => !things.some((thing) => thing.surface === wall.surface))
    .map((wall) => (wall.surface === 'ahead' ? `the far ${edge}` : `the ${edge} on your ${wall.surface}`));
  if (!things.length) lines.push(`Nothing stands in this direction${bare.length ? `: ${bare.join(' and ')} ${bare.length > 1 ? 'are' : 'is'} bare` : ''}.`);
  else if (bare.length) lines.push(`${capital(bare.join(' and '))} ${bare.length > 1 ? 'are' : 'is'} bare.`);

  // What is out there, where the view can reach it: over the balustrade from
  // the terrace, through the terrace door or the windows from inside.
  const terraceRoom = APARTMENT_DATA.rooms.find((entry) => entry.id === BALCONY_ROOM_ID);
  const terraceDoor = !outdoors && terraceRoom
    ? shownOpenings.find((opening) => {
        const wall = againstWall([opening.start, opening.end], walls, 0.45, 0.6);
        const centre = openingCentre(opening);
        const normal = wall?.wall.normal;
        return normal && findRoomAt({x: centre.x - normal.x * 0.6, y: centre.y - normal.y * 0.6})?.id === BALCONY_ROOM_ID;
      })
    : undefined;
  if (outdoors && outside) {
    lines.push(`Beyond the ${balustradeNoun(balustrade)}: ${outside}.`);
  } else if (terraceDoor && terraceRoom) {
    const wall = againstWall([terraceDoor.start, terraceDoor.end], walls, 0.45, 0.6);
    const normal = wall!.wall.normal;
    const centre = openingCentre(terraceDoor);
    let depth = 0.6;
    while (depth < 8 && isPointInPolygon({x: centre.x - normal.x * (depth + 0.05), y: centre.y - normal.y * (depth + 0.05)}, terraceRoom.polygon)) depth += 0.05;
    const terrace = depth < 1.5 ? 'a narrow terrace' : depth < 3 ? 'the terrace' : 'a deep terrace';
    lines.push(
      `Through the glazing: ${terrace} with outdoor floor tiles, edged by ${describeBalustrade(balustrade)}` +
        `${outside ? `; beyond it, ${outside}` : ''}.`,
    );
  } else if (outside && shownOpenings.some((opening) => opening.type === 'window')) {
    lines.push(`Through the windows: ${outside}.`);
  }

  // What is seen through each door or window, on the terrace or in the next room, placed by the opening it is seen through.
  for (const through of throughs) {
    const opening = things.find((thing) => thing.key === through.opening.id);
    const there = beyondThings.filter((thing) => through.roots.some((item) => item.id === thing.key));
    if (!opening || !there.length) continue;
    const where = (thing: Placed) => {
      const depth = thing.ahead - opening.ahead;
      const side = thing.across - opening.across;
      return `${cm(Math.max(0, depth))} cm beyond the ${opening.short}, ${Math.abs(side) < 0.15 ? 'straight through it' : `${cm(Math.abs(side))} cm to the ${side < 0 ? 'left' : 'right'} of its middle`}`;
    };
    lines.push(
      `Seen through the ${opening.short} (${placeInRoom(opening)}), ${through.beyond.id === BALCONY_ROOM_ID ? 'out on' : 'in'} the ${through.beyond.englishName.toLowerCase()}:\n` +
        there.sort((a, b) => a.across - b.across).map((thing) => line(thing, where(thing))).join('\n'),
    );
  }

  // Every thing's exact place, measured, to keep it there: on the floor from the camera, how high, and where in the picture.
  const placed = [...things, ...beyondThings].sort((a, b) => a.across - b.across);
  if (placed.length) {
    const tanV = Math.tan((verticalFov(frame) * Math.PI) / 360);
    const exact = (thing: Placed) => {
      const shape = shapes.get(thing.key)!;
      const views = shape.outline.map((p) => inView(basis, p));
      const aheads = views.map((view) => view.ahead);
      const sides = views.map((view) => view.across);
      const [lo, hi] = [Math.min(...sides), Math.max(...sides)];
      const across =
        lo < 0 && hi > 0
          ? `from ${cm(-lo)} cm left to ${cm(hi)} cm right of its line of sight`
          : hi <= 0
            ? `${cm(-hi)} to ${cm(-lo)} cm to its left`
            : `${cm(lo)} to ${cm(hi)} cm to its right`;
      // Where it falls in the picture: its corners at its bottom and top, seen from the camera's eye.
      const us: number[] = [];
      const vs: number[] = [];
      for (const view of views.filter((entry) => entry.ahead > 0.05)) {
        for (const height of [shape.bottom, shape.top]) {
          us.push(((view.across / view.ahead / basis.halfTan + 1) / 2) * 100);
          vs.push(((1 - (height - EYE_HEIGHT) / (view.ahead * tanV)) / 2) * 100);
        }
      }
      const clip = (value: number) => Math.round(Math.min(100, Math.max(0, value)));
      // A piece the frame cuts through to its edge is said to be at that edge.
      const range = (values: number[], edge: string) => {
        const [a, b] = [clip(Math.min(...values)), clip(Math.max(...values))];
        return a === b ? `at ${edge === 'left' ? (a === 0 ? 'its left edge' : 'its right edge') : a === 0 ? 'its top edge' : 'its bottom edge'}` : `${a}% to ${b}% from its ${edge === 'left' ? 'left edge' : 'top'}`;
      };
      const picture = us.length ? `; in the picture ${range(us, 'left')}, ${range(vs, 'top')}` : '';
      return (
        `  - The ${thing.short}: ${thing.opening ? 'in the wall' : 'its footprint'} ${cm(Math.max(0, Math.min(...aheads)))} to ${cm(Math.max(...aheads))} cm ahead of the camera, ${across}; ` +
        `${cm(shape.bottom)} to ${cm(shape.top)} cm above the floor${picture}.`
      );
    };
    lines.push(
      'Exact positions, to keep every thing exactly where it is: on the floor, measured from the camera, how far ahead along its line of sight ' +
        'and how far to its left or right, in centimetres; how high it reaches above the floor; and where it falls in the picture, in per cent ' +
        'from its left edge and from its top. Nothing moves from here, merges into another piece, or changes its size or its number of parts:\n' +
        placed.map(exact).join('\n'),
    );
  }

  // Short and near the end, where an image model still weights it.
  lines.push('Render every object generic and unbranded. No logos, labels, brand marks or text anywhere.');

  const photos = options.sheet ? describeSheet(sheet) : describeReferences(referenceImages);
  if (photos) lines.push(photos);

  return {
    index,
    headingDegrees: normaliseDegrees(degrees),
    headingLabel: label,
    prompt: roundMeasures(lines.join('\n\n')),
    referenceImages,
    sheet,
    wallAhead: toWall,
  };
}

/**
 * A cutaway "dollhouse" of the whole flat, seen from above at an angle.
 *
 * Easier for an image model than a first-person view — nothing occludes
 * anything, so it needs no perspective reasoning — and it shows every room at
 * once, which is what makes it a good way to grasp a layout.
 */
export function buildDollhousePrompt(
  items: Item[],
  flooringByRoom: Record<string, RoomFlooring>,
  azimuth: number,
  elevation: number,
  balustrade: Balustrade,
  surroundings: Surroundings,
  ceilings: CeilingHeights = defaultCeilings(),
): {prompt: string; referenceImages: ReferenceImage[]} {
  const visible = items.filter((item) => !item.hidden);
  const lines: string[] = [describeBase('exactly this view of the flat')];

  lines.push(
    `Photorealistic cutaway dollhouse render of a complete ${APARTMENT_DATA.netLivingArea} m² apartment, ` +
      `viewed from above at about ${Math.round(elevation)}° and rotated ${Math.round(azimuth)}° from north. ` +
      `The walls are cut off at waist height so every room is open to view from above, like an architectural model.`,
  );

  lines.push('Matte white walls, no ceiling, clean studio lighting, soft shadows on the floors.');

  const terrace = APARTMENT_DATA.rooms.find((room) => room.id === BALCONY_ROOM_ID);
  if (terrace) {
    // What the edge hides matters from above: glass and bars leave the
    // terrace floor in view, a solid wall does not.
    const seeThrough =
      balustrade.kind === 'glass'
        ? ' — not a solid parapet, so the terrace floor stays visible through it'
        : balustrade.kind === 'bars'
          ? ' — not a solid parapet, so the terrace floor shows between the bars'
          : '';
    lines.push(`The ${terrace.englishName.toLowerCase()} outside is edged by ${describeBalustrade(balustrade)}${seeThrough}.`);
  }

  const outside = describeSurroundings(surroundings);
  if (outside) {
    lines.push(`Around the model, softly out of focus: ${outside}.`);
  }

  for (const room of APARTMENT_DATA.rooms) {
    const inRoom = visible.filter((item) => findRoomAt(item.placement)?.id === room.id);
    const fixtures = fixturesForRoom(room.id);
    if (inRoom.length === 0 && fixtures.length === 0) continue;

    const contents = [
      ...inRoom.map((item) => {
        const {appearance, size, form} = describePiece(item);
        // Stated attachments carry here too, or a dollhouse of the whole flat
        // shows the cabinet doors standing next to the cabinet.
        const host = item.attachment
          ? visible.find((entry) => entry.id === item.attachment!.toId)
          : undefined;
        const onEdge = host ? null : parapetPhrase(item, balustrade);
        const fixed = host
          ? ` ${relationPhrase(item.attachment!.relation)} the ${describeAppearance(host)}`
          : onEdge
            ? ` ${onEdge}`
            : '';
        return `${article(appearance)} ${appearance} (${size}${form ? `; ${form}` : ''})${fixed}`;
      }),
      ...fixtures.map((fixture) => describeFixture(fixture)),
    ];
    const floor = describeFlooring(flooringByRoom[room.id] ?? null, room.floorFinish);

    lines.push(
      `${room.englishName} (${(room.statedArea || room.calculatedArea).toFixed(1)} m², ${floor}): ${contents.join('; ')}.`,
    );
  }

  const empty = APARTMENT_DATA.rooms.filter(
    (room) =>
      visible.every((item) => findRoomAt(item.placement)?.id !== room.id) &&
      fixturesForRoom(room.id).length === 0,
  );
  if (empty.length > 0) {
    lines.push(`Empty for now: ${empty.map((room) => room.englishName.toLowerCase()).join(', ')}.`);
  }

  lines.push('Render every object generic and unbranded. No logos, labels, brand marks or text anywhere.');

  const referenceImages: ReferenceImage[] = [];
  for (const [roomId, flooring] of Object.entries(flooringByRoom)) {
    const room = APARTMENT_DATA.rooms.find((entry) => entry.id === roomId);
    if (flooring.imageUrl && room) {
      referenceImages.push({
        label: `${room.englishName} floor — ${describeFlooring(flooring, room.floorFinish)}`,
        url: flooring.imageUrl,
        file: flooring.imageFile ?? null,
      });
    }
  }
  for (const item of visible) {
    const reference = productReference(item);
    if (reference) referenceImages.push(reference);
  }
  const photos = describeReferences(referenceImages);
  if (photos) lines.push(photos);

  lines.push(
    `Scale, for proportion only: the flat is about ${roughLength(APARTMENT_DATA.boundingBox.width)} by ` +
      `${roughLength(APARTMENT_DATA.boundingBox.height)}, with ceilings of ${describeCeilings(ceilings)}.`,
  );

  return {prompt: roundMeasures(lines.join('\n\n')), referenceImages};
}

/**
 * The eight turnaround prompts for a room, taken from its most open standing
 * point.
 *
 * @param around the rest of the flat's pieces, for what is seen through its doors and windows
 */
export function buildRenderPrompts(
  room: RoomData,
  itemsInThisRoom: Item[],
  flooring: RoomFlooring | null,
  balustrade: Balustrade,
  surroundings: Surroundings,
  ceilings: CeilingHeights = defaultCeilings(),
  around: Item[] = [],
  /** The headings, by index, with a Blender still: their prompts are written for it and its reference sheet. */
  stills: ReadonlySet<number> = new Set(),
): RenderPromptSet {
  const camera = cameraPoint(room.polygon);
  const describedByName = itemsInThisRoom
    .filter((item) => !item.hidden && !productReference(item))
    .map((item) => describeAppearance(item));

  const views = HEADINGS.map((heading, index) =>
    buildViewPrompt(room, itemsInThisRoom, flooring, camera, heading.degrees, {
      index,
      turnaround: true,
      balustrade,
      surroundings,
      ceilings,
      around,
      sheet: stills.has(index),
    }),
  );

  return {room, cameraAt: camera, views, describedByName};
}
