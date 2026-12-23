/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Category model behind the plan symbols.
 *
 * A collected item only reliably gives us a product name, so the category is
 * inferred from it by keyword. That drives two things: which stylised outline
 * is drawn, and what footprint to fall back on when the page did not publish
 * usable dimensions. Keywords cover English and Hungarian because the source
 * blueprint and the likely retailers are Hungarian.
 *
 * There are two lists, and a project offers one: a home's furniture and
 * things (domestic, built in here), or the equipment of workplaces across
 * industries (industrial: an app registers that list, `registerCatalogue`).
 * An item keeps its type whichever the project offers; the generic item
 * belongs to both.
 */

import {DomesticCategory, ItemCategory, ItemDimensions, ItemMode} from '../types/items';

/**
 * How an industrial item's plan symbol is drawn: a shape of its own, as plant
 * is drawn on a services or layout drawing, or as a domestic piece is (a
 * hospital bed as a bed, an office chair as a chair).
 */
export type SymbolShape =
  | 'machine'
  | 'bench'
  | 'counter'
  | 'rack'
  | 'gondola'
  | 'conveyor'
  | 'vehicle'
  | 'tank'
  | 'cabinet'
  | 'unit'
  | 'round'
  | 'pallet'
  | 'sink'
  | 'range'
  | 'rail'
  | 'bin';

export interface CategoryDefinition {
  id: ItemCategory;
  label: string;
  /** The list it is offered in; the generic item is in both. */
  mode: ItemMode | 'both';
  /** Where the type list puts it: a part of a home, or an industry. */
  group: string;
  /** Typical size in metres, used only when the page gave us nothing. */
  fallback: Required<ItemDimensions>;
  /** Whether the symbol has a meaningful front, so rotation is worth showing. */
  oriented: boolean;
  keywords: string[];
  /** An industrial item's plan symbol: a shape of its own, or a domestic piece's. */
  symbol?: SymbolShape | DomesticCategory;
  /** The short tag written in that symbol, as an equipment schedule tags plant. */
  tag?: string;
  /** The Uniclass 2015 Products code its kind comes under, where it has one. */
  uniclass?: string;
}

const DOMESTIC_GROUP_ORDER = [
  'Living room',
  'Dining and work',
  'Bedroom and storage',
  'Media and gaming',
  'Air and light',
  'Plants and terrace',
  'Garden',
  'Appliances',
];

/** Where each domestic type is listed. */
const DOMESTIC_GROUP: Record<DomesticCategory, string> = {
  sofa: 'Living room',
  armchair: 'Living room',
  hangingChair: 'Living room',
  coffeeTable: 'Living room',
  rug: 'Living room',
  diningTable: 'Dining and work',
  chair: 'Dining and work',
  desk: 'Dining and work',
  bed: 'Bedroom and storage',
  nightstand: 'Bedroom and storage',
  wardrobe: 'Bedroom and storage',
  dresser: 'Bedroom and storage',
  shelf: 'Bedroom and storage',
  tv: 'Media and gaming',
  soundbar: 'Media and gaming',
  surroundSpeaker: 'Media and gaming',
  subwoofer: 'Media and gaming',
  bluetoothSpeaker: 'Media and gaming',
  gameConsole: 'Media and gaming',
  gameController: 'Media and gaming',
  chargingDock: 'Media and gaming',
  airPurifier: 'Air and light',
  humidifier: 'Air and light',
  lamp: 'Air and light',
  potRound: 'Plants and terrace',
  potRect: 'Plants and terrace',
  potBowlRound: 'Plants and terrace',
  potBowlRect: 'Plants and terrace',
  potRail: 'Plants and terrace',
  plant: 'Plants and terrace',
  dogHouse: 'Plants and terrace',
  birdFeeder: 'Plants and terrace',
  tree: 'Garden',
  lawn: 'Garden',
  gardenBench: 'Garden',
  barbecue: 'Garden',
  gardenShed: 'Garden',
  trampoline: 'Garden',
  raisedBed: 'Garden',
  coffeeMachine: 'Appliances',
  milkFrother: 'Appliances',
  bottleWarmer: 'Appliances',
  bottleSteriliser: 'Appliances',
  babyFoodMaker: 'Appliances',
  appliance: 'Appliances',
};

/**
 * Order matters: the first match wins, so compounds ("coffee table",
 * "bookshelf") must come before the generic term they contain ("table",
 * "shelf").
 */
const DOMESTIC_ENTRIES: (Omit<CategoryDefinition, 'mode' | 'group'> & {id: DomesticCategory})[] = [
  // First: "magaságyás" (a raised bed) has "ágy" (a bed) in it.
  {
    id: 'raisedBed',
    label: 'Raised bed',
    fallback: {width: 1.2, depth: 0.8, height: 0.6},
    oriented: false,
    keywords: ['raised bed', 'raised garden bed', 'magaságyás', 'magasagyas', 'emelt ágyás', 'emelt agyas', 'hochbeet'],
  },
  {
    id: 'coffeeTable',
    label: 'Coffee table',
    fallback: {width: 1.1, depth: 0.6, height: 0.45},
    oriented: false,
    keywords: ['coffee table', 'side table', 'lerakóasztal', 'lerakoasztal', 'dohányzóasztal', 'dohanyzoasztal'],
  },
  {
    id: 'nightstand',
    label: 'Nightstand',
    fallback: {width: 0.45, depth: 0.4, height: 0.5},
    oriented: true,
    keywords: ['nightstand', 'bedside table', 'bedside', 'éjjeliszekrény', 'ejjeliszekreny'],
  },
  {
    id: 'desk',
    label: 'Desk',
    fallback: {width: 1.4, depth: 0.7, height: 0.75},
    oriented: true,
    keywords: ['desk', 'íróasztal', 'iroasztal', 'számítógépasztal', 'szamitogepasztal'],
  },
  {
    id: 'diningTable',
    label: 'Table',
    fallback: {width: 1.6, depth: 0.9, height: 0.75},
    oriented: false,
    keywords: ['dining table', 'table', 'étkezőasztal', 'etkezoasztal', 'ebédlőasztal', 'asztal'],
  },
  {
    id: 'sofa',
    label: 'Sofa',
    fallback: {width: 2.0, depth: 0.9, height: 0.85},
    oriented: true,
    keywords: ['sofa', 'couch', 'sectional', 'settee', 'loveseat', 'kanapé', 'kanape', 'ülőgarnitúra', 'ulogarnitura', 'heverő', 'hevero'],
  },
  {
    // Before the armchair, whose "fotel" is in "függőfotel". Not "hintafotel": that one rocks on the floor.
    id: 'hangingChair',
    label: 'Hanging chair',
    fallback: {width: 1.03, depth: 1.03, height: 2.0},
    oriented: true,
    keywords: [
      'hanging chair', 'hanging egg', 'egg chair', 'swing chair', 'cocoon chair', 'hanging basket chair',
      'függő fotel', 'fuggo fotel', 'függőfotel', 'fuggofotel', 'függőszék', 'fuggoszek', 'tojásfotel', 'tojasfotel',
      'hängesessel', 'hangesessel',
    ],
  },
  {
    id: 'armchair',
    label: 'Armchair',
    fallback: {width: 0.85, depth: 0.85, height: 0.9},
    oriented: true,
    keywords: ['armchair', 'recliner', 'fotel', 'karosszék', 'karosszek', 'pihenőszék'],
  },
  {
    id: 'bed',
    label: 'Bed',
    fallback: {width: 1.6, depth: 2.0, height: 0.5},
    oriented: true,
    keywords: ['bed frame', 'bed', 'mattress', 'ágykeret', 'agykeret', 'franciaágy', 'franciaagy', 'ágy', 'matrac'],
  },
  {
    id: 'wardrobe',
    label: 'Wardrobe',
    fallback: {width: 1.5, depth: 0.6, height: 2.0},
    oriented: true,
    keywords: ['wardrobe', 'closet', 'armoire', 'gardrób', 'gardrob', 'ruhásszekrény', 'ruhasszekreny', 'szekrény', 'szekreny'],
  },
  {
    id: 'dresser',
    label: 'Dresser',
    fallback: {width: 1.0, depth: 0.45, height: 0.8},
    oriented: true,
    keywords: ['chest of drawers', 'dresser', 'sideboard', 'komód', 'komod', 'fiókos', 'fiokos'],
  },
  {
    id: 'shelf',
    label: 'Shelving',
    fallback: {width: 0.8, depth: 0.3, height: 1.8},
    oriented: true,
    keywords: ['bookcase', 'bookshelf', 'shelving', 'shelf', 'könyvespolc', 'konyvespolc', 'polc', 'regál', 'regal'],
  },
  {
    id: 'chair',
    label: 'Chair',
    fallback: {width: 0.45, depth: 0.5, height: 0.9},
    oriented: true,
    keywords: ['chair', 'stool', 'bench', 'szék', 'szek', 'ülőke', 'uloke', 'zsámoly'],
  },
  // Audio, air treatment and console gear. Order matters inside this block:
  // "PlayStation 5 DualSense controller" and "PlayStation Portal charger" both
  // contain "playstation", so the accessory categories must be tried first.
  {
    id: 'gameController',
    label: 'Game controller',
    fallback: {width: 0.16, depth: 0.11, height: 0.06},
    oriented: true,
    keywords: ['dualshock', 'dualsense', 'controller', 'gamepad', 'kontroller', 'joystick', 'joy-con'],
  },
  {
    id: 'chargingDock',
    label: 'Charging dock',
    fallback: {width: 0.18, depth: 0.12, height: 0.06},
    oriented: true,
    keywords: ['charging dock', 'charging station', 'charger', 'dock', 'töltő', 'tolto', 'dokkoló', 'dokkolo'],
  },
  {
    id: 'gameConsole',
    label: 'Games console',
    fallback: {width: 0.22, depth: 0.26, height: 0.39},
    oriented: true,
    keywords: ['playstation', 'ps5', 'ps4', 'xbox', 'nintendo', 'console', 'konzol'],
  },
  {
    id: 'subwoofer',
    label: 'Subwoofer',
    fallback: {width: 0.35, depth: 0.35, height: 0.4},
    oriented: true,
    keywords: ['subwoofer', 'sub woofer', 'mélynyomó', 'melynyomo', 'mélysugárzó'],
  },
  {
    id: 'soundbar',
    label: 'Soundbar',
    fallback: {width: 1.0, depth: 0.11, height: 0.07},
    oriented: true,
    keywords: ['soundbar', 'sound bar', 'hangprojektor', 'hangsáv', 'hangsav'],
  },
  {
    id: 'bluetoothSpeaker',
    label: 'Bluetooth speaker',
    fallback: {width: 0.2, depth: 0.09, height: 0.09},
    oriented: false,
    keywords: [
      'bluetooth speaker', 'portable speaker', 'wireless speaker', 'smart speaker',
      'bluetooth hangszóró', 'hordozható hangszóró', 'hordozhato hangszoro',
    ],
  },
  {
    id: 'surroundSpeaker',
    label: 'Speaker',
    fallback: {width: 0.16, depth: 0.16, height: 0.26},
    oriented: true,
    keywords: [
      'surround', 'satellite speaker', 'bookshelf speaker', 'floorstanding', 'speaker',
      'hangfal', 'hangszóró', 'hangszoro', 'hangsugárzó',
    ],
  },
  {
    id: 'airPurifier',
    label: 'Air purifier',
    fallback: {width: 0.3, depth: 0.3, height: 0.6},
    oriented: false,
    keywords: ['air purifier', 'air filter', 'air cleaner', 'purifier', 'légtisztító', 'legtisztito', 'hepa'],
  },
  {
    id: 'humidifier',
    label: 'Humidifier',
    fallback: {width: 0.24, depth: 0.24, height: 0.35},
    oriented: false,
    // "dehumidifier" contains "humidifier", so one keyword covers both.
    keywords: [
      'humidifier', 'humidity', 'párásító', 'parasito', 'páratlanító', 'paratlanito',
      'páramentesítő', 'paramentesito', 'párásitó',
    ],
  },
  {
    id: 'rug',
    label: 'Rug',
    fallback: {width: 2.0, depth: 1.4, height: 0.01},
    oriented: false,
    keywords: ['rug', 'carpet', 'szőnyeg', 'szonyeg'],
  },
  {
    id: 'tv',
    label: 'TV',
    fallback: {width: 1.2, depth: 0.08, height: 0.7},
    oriented: true,
    keywords: ['tv', 'television', 'televízió', 'televizio', 'monitor', 'képernyő'],
  },
  {
    id: 'lamp',
    label: 'Lamp',
    fallback: {width: 0.4, depth: 0.4, height: 1.6},
    oriented: false,
    keywords: [
      'lamp', 'floor light', 'ceiling light', 'pendant', 'chandelier', 'spotlight',
      'lámpa', 'lampa', 'világítás', 'vilagitas', 'függeszték', 'fuggesztek', 'csillár', 'csillar',
    ],
  },
  // Pots and their saucers are picked by classifyItem's dedicated
  // shape-aware branch, not by these keyword lists, so the lists stay empty.
  {
    id: 'potRound',
    label: 'Flower pot (round)',
    fallback: {width: 0.35, depth: 0.35, height: 0.32},
    oriented: false,
    keywords: [],
  },
  {
    id: 'potRect',
    label: 'Flower pot (rectangular)',
    fallback: {width: 0.4, depth: 0.2, height: 0.2},
    oriented: false,
    keywords: [],
  },
  {
    id: 'potBowlRound',
    label: 'Pot bowl (round)',
    fallback: {width: 0.4, depth: 0.4, height: 0.05},
    oriented: false,
    keywords: [],
  },
  {
    id: 'potBowlRect',
    label: 'Pot bowl (rectangular)',
    fallback: {width: 0.45, depth: 0.22, height: 0.05},
    oriented: false,
    keywords: [],
  },
  // A "two-way" planter: a channel underneath straddles a handrail, with soil
  // on both sides of it. Sized after the common 50 cm one.
  {
    id: 'potRail',
    label: 'Rail planter (2-way)',
    fallback: {width: 0.5, depth: 0.3, height: 0.23},
    oriented: false,
    keywords: [],
  },
  {
    // Flat-roofed, as Trixie's Natura and Kerbl's Kenny are: about a metre long outside, on low feet.
    id: 'dogHouse',
    label: 'Dog house',
    fallback: {width: 1.0, depth: 0.75, height: 0.8},
    oriented: true,
    keywords: ['dog house', 'doghouse', 'dog kennel', 'kennel', 'kutyaház', 'kutyahaz', 'kutyaól', 'kutyaol', 'hundehütte', 'hundehutte'],
  },
  {
    // A feeding house on a post with a three-legged stand, as dobar's "Bird Villa" (44 × 44 × 101 cm).
    id: 'birdFeeder',
    label: 'Bird feeder',
    fallback: {width: 0.44, depth: 0.44, height: 1.0},
    oriented: false,
    keywords: [
      'bird feeder', 'bird table', 'bird house', 'birdhouse', 'bird villa', 'madáretető', 'madaretető', 'madaretetö', 'madaretet',
      'madárház', 'madarhaz', 'vogelhaus', 'futterhaus', 'vogelfutterhaus',
    ],
  },
  // A garden's: before the plants and pots, so a "raised bed planter" is the bed. Short words are avoided: a
  // home's keywords match inside words, and "tree" is in "street", "pad" in "padló".
  {
    id: 'gardenShed',
    label: 'Garden shed',
    fallback: {width: 2.4, depth: 1.8, height: 2.2},
    oriented: true,
    keywords: ['garden shed', 'tool shed', 'storage shed', 'kerti tároló', 'kerti tarolo', 'kerti ház', 'kerti haz', 'szerszámos ház', 'szerszamos haz', 'gerätehaus', 'geratehaus'],
  },
  {
    id: 'trampoline',
    label: 'Trampoline',
    fallback: {width: 3.05, depth: 3.05, height: 2.5},
    oriented: false,
    keywords: ['trampoline', 'trambulin', 'trampolin'],
  },
  {
    id: 'barbecue',
    label: 'Barbecue',
    fallback: {width: 1.2, depth: 0.6, height: 1.15},
    oriented: true,
    keywords: ['barbecue', 'gas grill', 'charcoal grill', 'kettle grill', 'bbq', 'grillsütő', 'grillsuto', 'kerti grill', 'faszenes grill', 'gázgrill', 'gazgrill'],
  },
  {
    id: 'gardenBench',
    label: 'Garden bench',
    fallback: {width: 1.5, depth: 0.6, height: 0.85},
    oriented: true,
    keywords: ['garden bench', 'outdoor bench', 'kerti pad', 'kerti ülőpad', 'kerti ulopad', 'gartenbank'],
  },
  {
    id: 'lawn',
    label: 'Lawn',
    fallback: {width: 4, depth: 3, height: 0.03},
    oriented: false,
    keywords: ['lawn area', 'grass turf', 'turf roll', 'artificial grass', 'gyepszőnyeg', 'gyepszonyeg', 'tekercses gyep', 'műfű', 'mufu', 'pázsit', 'pazsit'],
  },
  {
    id: 'tree',
    label: 'Tree',
    fallback: {width: 4, depth: 4, height: 6},
    oriented: false,
    keywords: ['fruit tree', 'apple tree', 'cherry tree', 'shade tree', 'tree sapling', 'gyümölcsfa', 'gyumolcsfa', 'díszfa', 'diszfa', 'facsemete', 'lombhullató fa', 'obstbaum'],
  },
  {
    id: 'plant',
    label: 'Plant',
    fallback: {width: 0.5, depth: 0.5, height: 1.0},
    oriented: false,
    keywords: ['plant', 'növény', 'noveny', 'cserepes', 'pálma', 'palma'],
  },
  // A home's coffee machine (BLOK.MODELS.NESPRESSO), before a milk frother: a machine sold with a frother, or with
  // milk in its name (CitiZ&Milk), is the machine. A workplace's espresso machine is another list's.
  {
    id: 'coffeeMachine',
    label: 'Coffee machine',
    fallback: {width: 0.15, depth: 0.4, height: 0.3},
    oriented: true,
    keywords: [
      'coffee machine', 'coffee maker', 'capsule machine', 'pod machine', 'espresso machine', 'espresso maker',
      'vertuo', 'essenza', 'pixie', 'citiz', 'lattissima', 'creatista', 'inissia', 'dolce gusto',
      'kávéfőző', 'kavefozo', 'kapszulás kávéfőző', 'kapszulas kavefozo', 'kávégép', 'kavegep', 'kávéautomata', 'kaveautomata',
      'eszpresszógép', 'eszpresszogep', 'presszógép', 'presszogep', 'kaffeemaschine', 'kapselmaschine',
    ],
  },
  {
    id: 'milkFrother',
    label: 'Milk frother',
    fallback: {width: 0.1, depth: 0.1, height: 0.18},
    oriented: true,
    keywords: [
      'milk frother', 'milk foamer', 'frother', 'aeroccino', 'barista recipe maker',
      'tejhabosító', 'tejhabosito', 'tejhabkészítő', 'tejhabkeszito', 'tejhab készítő', 'tejhab keszito', 'milchaufschäumer', 'milchaufschaumer',
    ],
  },
  // A baby's kitchen appliances, before the appliance: a "steriliser and dryer" is no tumble dryer. The warmer
  // first, as a "2-in-1 warmer and steriliser" is a warmer with a steriliser on it.
  {
    id: 'bottleWarmer',
    label: 'Bottle warmer',
    fallback: {width: 0.16, depth: 0.15, height: 0.16},
    oriented: true,
    keywords: [
      'bottle warmer', 'baby bottle warmer', 'warmer and steriliser', 'warmer and sterilizer', 'warmer & steriliser', 'warmer & sterilizer',
      'cumisüveg melegítő', 'cumisuveg melegito', 'cumisüveg-melegítő', 'cumisuveg-melegito', 'cumisüvegmelegítő', 'üvegmelegítő', 'uvegmelegito',
      'bébiétel-melegítő', 'bebietel-melegito', 'flaschenwärmer',
    ],
  },
  {
    id: 'bottleSteriliser',
    label: 'Bottle steriliser',
    fallback: {width: 0.3, depth: 0.19, height: 0.37},
    oriented: true,
    keywords: [
      'steriliser and dryer', 'sterilizer and dryer', 'steam steriliser', 'steam sterilizer', 'bottle steriliser', 'bottle sterilizer',
      'steriliser', 'sterilizer', 'sterilisator', 'sterilizáló', 'sterilizalo', 'gőzsterilizáló', 'gozsterilizalo', 'bottle sanitiser', 'bottle sanitizer',
    ],
  },
  {
    id: 'babyFoodMaker',
    label: 'Baby food maker',
    fallback: {width: 0.25, depth: 0.2, height: 0.37},
    oriented: true,
    keywords: [
      'baby food maker', 'food maker', 'steamer blender', 'steamer and blender', 'steamer-blender', 'babynahrungszubereiter',
      'bébiétel-készítő', 'bebietel-keszito', 'bébiétel készítő', 'bebietel keszito', 'bébiételkészítő', 'bebietelkeszito',
      'pároló-turmixgép', 'parolo-turmixgep', 'pároló és turmixgép', 'parolo es turmixgep',
    ],
  },
  {
    id: 'appliance',
    label: 'Appliance',
    fallback: {width: 0.6, depth: 0.6, height: 0.85},
    oriented: true,
    keywords: [
      'refrigerator', 'fridge', 'freezer', 'washing machine', 'dishwasher', 'oven', 'dryer',
      'air fryer', 'airfryer', 'légsütő', 'legsuto',
      'hűtő', 'huto', 'fagyasztó', 'mosógép', 'mosogep', 'mosogatógép', 'sütő', 'suto', 'szárítógép',
    ],
  },
];

export const DOMESTIC_CATEGORIES: CategoryDefinition[] = DOMESTIC_ENTRIES.map((entry) => ({
  ...entry,
  mode: 'domestic',
  group: DOMESTIC_GROUP[entry.id],
}));

/** Anything neither list has a type for. */
const GENERIC: CategoryDefinition = {
  id: 'generic',
  label: 'Item',
  mode: 'both',
  group: 'Other',
  fallback: {width: 0.8, depth: 0.6, height: 0.8},
  oriented: false,
  keywords: [],
};

/**
 * An app's own list of item types, registered with `registerCatalogue`: the
 * domestic list is built in, and an app that plans workplaces adds the
 * industrial one (BLOK.AI's src/data/industrialCategories.ts).
 */
export interface ItemCatalogue {
  /** The projects that offer it; its types are tried first in such a project's classifier. */
  mode: Exclude<ItemMode, 'domestic'>;
  categories: CategoryDefinition[];
  /** Its types that can be hung on a wall, fixed to the ceiling, or give light. */
  wallMountable?: ItemCategory[];
  ceilingMountable?: ItemCategory[];
  lights?: ItemCategory[];
}

/** The industrial types registered, in the order their keywords are tried (a live binding). */
export const INDUSTRIAL_CATEGORIES: CategoryDefinition[] = [];

/** Every type there is: domestic, those registered, and the generic item last (a live binding). */
export const ITEM_CATEGORIES: CategoryDefinition[] = [...DOMESTIC_CATEGORIES, GENERIC];

/** The types a project in this mode offers, the generic item last. */
export function categoriesFor(mode: ItemMode): CategoryDefinition[] {
  return [...(mode === 'industrial' ? INDUSTRIAL_CATEGORIES : DOMESTIC_CATEGORIES), GENERIC];
}

/**
 * The types a project in this mode offers, by group in the list's order, for
 * a choice of type. An item whose type is from the other list keeps it, so it
 * is offered too, first and said to be from there.
 */
export function typeGroups(mode: ItemMode, current?: ItemCategory): {group: string; types: CategoryDefinition[]}[] {
  // The domestic list is in the order its keywords must be tried, not by room,
  // so its groups are gathered, in the order a home is walked through.
  const byGroup = new Map<string, CategoryDefinition[]>(
    (mode === 'domestic' ? DOMESTIC_GROUP_ORDER : []).map((group) => [group, []]),
  );
  for (const entry of categoriesFor(mode)) {
    if (!byGroup.has(entry.group)) byGroup.set(entry.group, []);
    byGroup.get(entry.group)!.push(entry);
  }
  const groups = [...byGroup].filter(([, types]) => types.length).map(([group, types]) => ({group, types}));
  const own = current ? getCategory(current) : null;
  if (own && own.mode !== 'both' && own.mode !== mode) {
    groups.unshift({group: `From the ${own.mode} list`, types: [own]});
  }
  return groups;
}

/**
 * Things routinely hung on a wall. Offering the option everywhere would be
 * noise; a wall-mounted wardrobe is not a thing.
 */
const wallMountable = new Set<ItemCategory>(['tv', 'soundbar', 'surroundSpeaker', 'shelf']);
export const WALL_MOUNTABLE: ReadonlySet<ItemCategory> = wallMountable;

/** Things that can be fixed to the ceiling: lights, and what a registered list adds. */
const ceilingMountable = new Set<ItemCategory>(['lamp']);
export const CEILING_MOUNTABLE: ReadonlySet<ItemCategory> = ceilingMountable;

/** The categories that give light: what a product page's lighting data (lumen, kelvin, ...) is kept for. */
const lights = new Set<ItemCategory>(['lamp']);
export const LIGHT_CATEGORIES: ReadonlySet<ItemCategory> = lights;

const BY_ID = new Map(ITEM_CATEGORIES.map((entry) => [entry.id, entry]));

/**
 * Adds an app's list of item types. Registering one whose types are there
 * already replaces them, so a module that registers may be loaded twice.
 */
export function registerCatalogue(catalogue: ItemCatalogue): void {
  const target = INDUSTRIAL_CATEGORIES;
  const ids = new Set(catalogue.categories.map((entry) => entry.id));
  for (const id of ids) {
    if (DOMESTIC_CATEGORIES.some((entry) => entry.id === id) || id === GENERIC.id) {
      throw new Error(`The item type ${id} is built in`);
    }
  }
  const keep = target.filter((entry) => !ids.has(entry.id));
  target.splice(0, target.length, ...keep, ...catalogue.categories);
  ITEM_CATEGORIES.splice(0, ITEM_CATEGORIES.length, ...DOMESTIC_CATEGORIES, ...INDUSTRIAL_CATEGORIES, GENERIC);
  for (const entry of catalogue.categories) BY_ID.set(entry.id, entry);
  for (const id of catalogue.wallMountable ?? []) wallMountable.add(id);
  for (const id of catalogue.ceilingMountable ?? []) ceilingMountable.add(id);
  for (const id of catalogue.lights ?? []) lights.add(id);
}

/** True for a piece that gives light, the one kind that keeps its page's lighting data. */
export function isLight(category: ItemCategory): boolean {
  return LIGHT_CATEGORIES.has(category);
}

/** Highest a mounted piece's bottom edge may be set, in metres. */
export const MAX_MOUNT_HEIGHT = 4;

/**
 * Planters, which can be placed on top of the terrace's outer wall or at its
 * foot. A plant counts: it is a pot with something in it.
 */
export const PLANTERS: ReadonlySet<ItemCategory> = new Set<ItemCategory>([
  'potRound',
  'potRect',
  'potBowlRound',
  'potBowlRect',
  'potRail',
  'plant',
]);

export function getCategory(id: ItemCategory): CategoryDefinition {
  return BY_ID.get(id) ?? BY_ID.get('generic')!;
}

/** Strips accents so "szőnyeg" also matches a page that wrote "szonyeg". */
function fold(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
}

/**
 * Planters need three independent decisions — is it a pot, is it the saucer
 * that goes under one, and is it round or rectangular — so they cannot be
 * expressed as a flat first-match keyword list like the other categories.
 */
const POT_WORDS = [
  'flower pot', 'flowerpot', 'plant pot', 'planter', 'virágcserép', 'viragcserep',
  'cserép', 'cserep', 'kaspó', 'kaspo', 'virágláda', 'viraglada', 'balkonláda', 'balkonlada',
];

/** Unambiguously the dish that sits under a pot. */
const SAUCER_WORDS = [
  'saucer', 'drip tray', 'plant tray', 'pot tray', 'cseréptálca', 'csereptalca', 'alátét', 'alatet',
];

/** Only mean "saucer" when a pot word is present too. */
const SAUCER_WORDS_WEAK = ['tálca', 'talca', 'bowl', 'tray'];

const RECTANGULAR_WORDS = [
  'rectangular', 'rectangle', 'square', 'box', 'trough',
  'szögletes', 'szogletes', 'négyzetes', 'negyzetes', 'láda', 'lada', 'téglalap', 'teglalap',
];

/** Beats a rectangular word when both appear, e.g. "cylinder" in a boxed set. */
const ROUND_WORDS = ['round', 'circular', 'cylinder', 'zylinder', 'kerek', 'kör', 'kor', 'henger'];

/**
 * A planter made to sit on a railing: "2-Way" in the trade name, or sold as
 * going on the rail ("korlátra rakható").
 */
const RAIL_WORDS = [
  '2-way', '2 way', 'two-way', 'two way', 'korlátra', 'korlatra', 'railing', 'rail planter',
  'saddle', 'nyereg',
];

function classifyPlanter(haystack: string): ItemCategory | null {
  const has = (words: string[]) => words.some((word) => haystack.includes(fold(word)));

  const isPot = has(POT_WORDS);
  const isSaucer = has(SAUCER_WORDS) || (isPot && has(SAUCER_WORDS_WEAK));
  if (!isPot && !isSaucer) return null;
  if (isPot && !isSaucer && has(RAIL_WORDS)) return 'potRail';

  // Round is the default: most planters are, and a name rarely says so.
  const isRectangular = has(RECTANGULAR_WORDS) && !has(ROUND_WORDS);

  if (isSaucer) return isRectangular ? 'potBowlRect' : 'potBowlRound';
  return isRectangular ? 'potRect' : 'potRound';
}

/**
 * Whether a keyword is in the name. Industrial keywords of fewer than five
 * letters ("bar", "ups", "pump") must be whole words, or a soundbar would be
 * a bar counter; the domestic list keeps matching inside words, which
 * Hungarian compounds need ("könyvespolc" holds "polc").
 */
function contains(haystack: string, keyword: string, wholeShortWords: boolean): boolean {
  const word = fold(keyword);
  // Two letters are a word of their own anywhere: "tv" is in "ütvefúró", an impact drill.
  if ((!wholeShortWords && word.length > 2) || word.length >= 5) return haystack.includes(word);
  return new RegExp(`(^|[^a-z0-9])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9])`).test(haystack);
}

/** The first type in the list a keyword of the name matches: multi-word keywords first, then single words. */
function firstMatch(haystack: string, list: CategoryDefinition[], singleWords: boolean, wholeShortWords = false): ItemCategory | null {
  const matches = (entry: CategoryDefinition, wantCompound: boolean) =>
    entry.keywords.some(
      (keyword) => keyword.includes(' ') === wantCompound && contains(haystack, keyword, wholeShortWords || entry.mode === 'industrial'),
    );
  // Multi-word keywords win over single words regardless of category order. In
  // these compounds the head noun comes last — a "bookshelf speaker" is a
  // speaker, a "DualSense charging station" is a dock — so a bare keyword from
  // an earlier category must not claim them first.
  for (const entry of list) {
    if (matches(entry, true)) return entry.id;
  }
  if (!singleWords) return null;
  for (const entry of list) {
    if (matches(entry, false)) return entry.id;
  }
  return null;
}

/**
 * The type a product name reads as, in a project of this mode: its own list
 * first, then the other. A domestic project takes only an industrial phrase
 * from the other list ("air compressor", not "pump"), so a home's bin or
 * strongbox is not given a commercial size; an industrial one takes any
 * domestic match, as offices have sofas.
 */
/**
 * A name without what it says the product comes without: "akku és töltő
 * nélkül", "without charger", "ohne Akku". A bare drill is no charger.
 */
export function withoutAbsent(folded: string): string {
  const word = '[a-z0-9][a-z0-9-]*';
  return folded
    .replace(new RegExp(`(?:\\b${word}\\s+(?:es|and|und|vagy)\\s+)?\\b${word}\\s+nelkul\\b`, 'g'), ' ')
    .replace(new RegExp(`\\b(?:without|ohne)\\s+(?:an?\\s+|the\\s+)?${word}(?:\\s+(?:and|or|und|oder)\\s+${word})?`, 'g'), ' ');
}

export function classifyItem(name: string, mode: ItemMode = 'domestic', footprint?: Partial<ItemDimensions>): ItemCategory {
  const haystack = withoutAbsent(fold(name || ''));
  if (!haystack) return 'generic';

  const category =
    mode === 'domestic'
      ? (classifyPlanter(haystack) ??
        firstMatch(haystack, DOMESTIC_CATEGORIES, true) ??
        firstMatch(haystack, INDUSTRIAL_CATEGORIES, false) ??
        'generic')
      : (firstMatch(haystack, INDUSTRIAL_CATEGORIES, true) ??
        classifyPlanter(haystack) ??
        // A home's short words, whole: an "ütvefúró" (impact drill) is no "tv".
        firstMatch(haystack, DOMESTIC_CATEGORIES, true, true) ??
        'generic');
  return oblongPlanter(category, haystack, footprint);
}

/**
 * A planter or saucer taken as round because its name does not say, whose
 * page gives a footprint half as long again as it is wide, is rectangular:
 * "cserépalátét 52 cm" at 53 × 22 cm is no round dish. A name that says round
 * keeps it round.
 */
function oblongPlanter(category: ItemCategory, haystack: string, footprint?: Partial<ItemDimensions>): ItemCategory {
  if (category !== 'potRound' && category !== 'potBowlRound') return category;
  // A saucer's footprint is its two larger sizes, whatever its page calls them: see asShallowDish.
  const {width, depth} = category === 'potBowlRound' ? asShallowDish(footprint ?? {}) : (footprint ?? {});
  if (!width || !depth || width <= 0 || depth <= 0) return category;
  if (Math.max(width, depth) < 1.5 * Math.min(width, depth)) return category;
  // Whole words for the short ones: "dekor" and "korlátra" do not say "kör".
  if (ROUND_WORDS.some((word) => contains(haystack, word, true))) return category;
  return category === 'potRound' ? 'potRect' : 'potBowlRect';
}

/**
 * A saucer's sizes the right way round: it is shallower than it is wide or
 * deep, so the smallest of three sizes is its height, and the other two its
 * footprint, the larger its width. OBI gives a 21 cm round saucer as
 * "szélesség 21,1 cm, mélység 3,0 cm, magasság 21,1 cm", its depth and height
 * swapped. Only a smallest size a saucer can be tall, 15 cm at most, is taken
 * for its height: a page that gives no such size gives a pot's height with
 * the saucer's footprint, and is left as it is, as are fewer than three sizes.
 */
export function asShallowDish(sizes: Partial<ItemDimensions>): Partial<ItemDimensions> {
  const {width, depth, height} = sizes;
  if (![width, depth, height].every((value) => typeof value === 'number' && value > 0)) return sizes;
  const [a, b, c] = [width!, depth!, height!].sort((x, y) => y - x);
  if (c > MAX_DISH_HEIGHT) return sizes;
  return {width: a, depth: b, height: c};
}

/** The tallest a saucer is. */
const MAX_DISH_HEIGHT = 0.15;

/**
 * Fills in whatever the page did not provide from the category default.
 *
 * @returns the completed footprint and whether anything had to be guessed.
 */
export function resolveDimensions(
  category: ItemCategory,
  collected: Partial<ItemDimensions> | undefined,
): {dimensions: Required<ItemDimensions>; estimated: boolean} {
  const {fallback} = getCategory(category);
  let width = collected?.width;
  let depth = collected?.depth;
  let height = collected?.height;

  // A hanging chair stands taller than it is wide, whatever order its page writes the sizes in
  // ("207 cm x 103 cm x 103 cm"); a page that gives under 1.4 m gives its basket, without the stand.
  if (category === 'hangingChair') {
    const sizes = [width, depth, height].filter((value): value is number => value !== undefined).sort((a, b) => b - a);
    if (sizes.length === 3) [height, width, depth] = sizes;
    if (height !== undefined && height < 1.4) height = fallback.height;
  }
  // A saucer is shallow, whichever of its sizes its page calls the height.
  if (category === 'potBowlRound' || category === 'potBowlRect') ({width, depth, height} = asShallowDish({width, depth, height}));

  // Height being missing is common and harmless for a plan view, so it does
  // not by itself make the footprint "estimated".
  const estimated = width === undefined || depth === undefined;

  return {
    dimensions: {
      width: width ?? fallback.width,
      depth: depth ?? fallback.depth,
      height: height ?? fallback.height,
    },
    estimated,
  };
}
