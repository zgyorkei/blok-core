/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * BLOK's built-in models of branded products (BLOK.MODELS.AVENT): a GLB per product body, built in Blender
 * to the outer size the maker states (blender/brand-models/<brand>/models.py writes them to
 * src/three/brandModels/<brand>/), and the products each one is. A piece that is one of them is drawn by
 * it in the 3D views at once, nothing to make: matched on the maker's part number first, with or without
 * its regional suffix (SCF293/01, SCF293_01 in a page's address, SCF29301), then on its product name with
 * the brand in it. Its own measured size still rules: the model is fitted to it as a maker's model is
 * (src/three/itemObject.ts). Proportions and the maker's colours only, no logo or artwork.
 *
 * A new brand is its model files, its entries here and their files in src/three/brandModels.ts.
 *
 * One body sold in several colours (Nespresso's, BLOK.MODELS.NESPRESSO) is one file and one entry, its colours
 * its finishes: a piece's colour code or colour words pick one, and its body is drawn in that colour.
 */

import {DomesticCategory, Item} from '../types/items';
import {isDesigned} from './designModel';

/** A colour one body is sold in: the model file's material named "body" is drawn in it. */
export interface BrandFinish {
  /** As the seller names it: "Dark Grey". */
  name: string;
  /** Its body's colour as drawn, sRGB hex: the seller's own swatch, a pure black drawn as a near black. */
  body: string;
  /**
   * Its codes as sold, each matched whole: Nespresso's with any two-letter region for "*" ("GDV1-*-GR" is
   * GDV1-GB-GR-NE2 and GDV1-ME-GR-NE), a maker's own ("EN510.W", "SVE850BSS" in SVE850BSS4GUK1).
   */
  codes: string[];
  /** A product name without a code is this colour when it has every word of one of these (folded; English and Hungarian), tried in the order listed. */
  words: string[][];
}

export interface BrandModel {
  /** Its file's name in src/three/brandModels.ts: "avent-scf293". */
  id: string;
  /** As the maker sells it. */
  brand: string;
  name: string;
  category: DomesticCategory;
  /**
   * The maker's part numbers it is, without the regional suffix: every variant of each shares its body. One
   * ending in "#" takes a colour digit or letter after it, as Krups writes them (XN910# is XN9101, XN910B).
   */
  parts: string[];
  /** The seller's own codes for the body, matched only as it writes them, a region and a colour after: GDV1 in GDV1-GB-GR-NE2. */
  codes?: string[];
  /** The variants the seller lists, for the record: any other suffix of a part or colour of a code matches too. */
  variants: string[];
  /** The colours it is sold in, when it comes in several: one of them is the colour its file holds. */
  finishes?: BrandFinish[];
  /** A name without a part number is this one when it has the brand and every word of one of these (folded, "4-in-1" as "4in1"). */
  names: string[][];
  /** Its outer size as the maker states it, in metres: the model file is built to it. */
  size: {width: number; depth: number; height: number};
  /** Its colours as drawn, from the maker's own word for its parts where its pages give no colour for the whole. */
  colours: string[];
  /** Where its size is from. */
  source: string;
  /**
   * The maker's page for it, checked to load (BLOK.CORE.APPLIANCES-CATALOGUE, December 2026): a product made
   * from it takes this as its page's address. Left out when no page has been checked, never guessed. A Philips
   * address holds the part number, so the piece made with it is matched as this model by its address alone.
   */
  productUrl?: string;
}

interface Brand {
  /** Words a product name or brand field has when it is this brand's. */
  words: string[];
  models: BrandModel[];
}

const mm = (width: number, depth: number, height: number) => ({width: width / 1000, depth: depth / 1000, height: height / 1000});

/** Where each maker's product pages are: a Philips page is /c-p/<part>_<region>/<name>, a Nespresso one is under /order/. */
const PHILIPS_PAGE = 'https://www.philips.co.uk/c-p/';
const NESPRESSO_PAGE = 'https://www.nespresso.com/uk/en/order/';

/**
 * Philips Avent's electric kitchen appliances, as philips.co.uk sold them in December 2026. Philips states each
 * size as three figures, at times labelled W x H x D; the tallest is taken as the height where a reading as
 * labelled would leave no room for the bottles inside. Its pages state no colour for the whole: the parts lists
 * name the parts' (white filters and baskets, a grey base plate; a dark grey steamer lid and blade unit, a clear jug).
 * Its microwave steriliser (SCF281) is no appliance, and its 2-in-1 food makers (SCF862, SCF870, SCF875) are no longer sold.
 */
const AVENT: Brand = {
  words: ['avent', 'philips'],
  // In the order names are tried: the 2-in-1 warmer and steriliser before a steriliser and a premium warmer, a premium fast warmer before a fast one.
  models: [
    {
      id: 'avent-scf359', brand: 'Philips Avent', name: '2-in-1 Warmer and Steriliser Premium', category: 'bottleWarmer',
      parts: ['SCF359'], variants: ['SCF359/00', 'SCF359/20'],
      names: [['2in1', 'warm', 'steril'], ['2in1', 'melegit', 'steril']],
      size: mm(150, 210.5, 260.4), colours: ['white', 'grey'],
      // One Philips page calls it discontinued; its page still loads, and no newer one is named.
      productUrl: `${PHILIPS_PAGE}SCF359_00/2-in-1-warmer-steriliser-premium`,
      source: 'philips.co.uk/c-p/SCF359_00 (260.4 x 150 x 210.5 mm)',
    },
    {
      id: 'avent-scf293', brand: 'Philips Avent', name: 'Premium steriliser and dryer', category: 'bottleSteriliser',
      parts: ['SCF293'], variants: ['SCF293/00', 'SCF293/01', 'SCF293/02'],
      names: [['steril', 'dry'], ['steril', 'szarit'], ['premium', 'steril']],
      size: mm(304, 191, 378), colours: ['white', 'grey'],
      productUrl: `${PHILIPS_PAGE}SCF293_01/avent-steriliser`,
      source: 'philips.co.uk/c-p/SCF293_01 and its leaflet, documents.philips.com/assets/20210106/566ba78efc1640e98276aca8004ee446.pdf (304 x 191 x 378 mm, 2.4 kg)',
    },
    {
      id: 'avent-scf291', brand: 'Philips Avent', name: 'Advanced electric steam steriliser', category: 'bottleSteriliser',
      parts: ['SCF291'], variants: ['SCF291/00', 'SCF291/01', 'SCF291/30'],
      names: [['advanced', 'steril']],
      size: mm(304, 183, 359), colours: ['white', 'grey'],
      productUrl: `${PHILIPS_PAGE}SCF291_01/avent-steriliser`,
      source: 'philips.co.uk/c-p/SCF291_01 and its leaflet, documents.philips.com/assets/20220407/49fc135ad4b245f29deeae7000294b1e.pdf (304 x 183 x 359 mm, 1.78 kg)',
    },
    {
      id: 'avent-scf284', brand: 'Philips Avent', name: '3-in-1 electric steam steriliser', category: 'bottleSteriliser',
      parts: ['SCF284'], variants: ['SCF284/01', 'SCF284/02', 'SCF284/03', 'SCF284/04', 'SCF284/05'],
      names: [['3in1', 'steril']],
      size: mm(290, 160, 350), colours: ['white', 'grey'],
      // The SCF284_01 page is marked discontinued; the newer SCF284_02 is this model's page.
      productUrl: `${PHILIPS_PAGE}SCF284_02/avent-3-in-1-electric-steam-steriliser`,
      source: 'Philips leaflet SCF284-287, documents.philips.com/assets/20201021/8e7ca01b19e946cd8cc9ac5b01538da8.pdf (290 x 160 x 350 mm)',
    },
    {
      id: 'avent-scf358', brand: 'Philips Avent', name: 'Premium fast bottle warmer', category: 'bottleWarmer',
      parts: ['SCF358'], variants: ['SCF358/00'],
      names: [['premium', 'warm'], ['premium', 'melegit']],
      size: mm(160.4, 148.55, 139.9), colours: ['white', 'grey'],
      productUrl: `${PHILIPS_PAGE}SCF358_00/avent-fast-bottle-warmer`,
      source: 'philips.co.uk/c-p/SCF358_00 (160.4 x 139.9 x 148.55 mm, W x H x D)',
    },
    {
      id: 'avent-scf355', brand: 'Philips Avent', name: 'Fast bottle warmer', category: 'bottleWarmer',
      parts: ['SCF355'], variants: ['SCF355/07', 'SCF355/08', 'SCF355/09'],
      names: [['fast', 'warm'], ['gyors', 'melegit']],
      size: mm(160.4, 148.55, 139.9), colours: ['white', 'grey'],
      productUrl: `${PHILIPS_PAGE}SCF355_09/advanced-fast-bottle-warmer`,
      source: 'philips.co.uk/c-p/SCF355_09 (160.4 x 139.9 x 148.55 mm, W x H x D)',
    },
    {
      id: 'avent-scf883', brand: 'Philips Avent', name: 'Premium 4-in-1 healthy baby food maker (steamer-blender)', category: 'babyFoodMaker',
      parts: ['SCF883', 'SCF885'], variants: ['SCF883/01', 'SCF883/02', 'SCF885/01'],
      names: [['4in1', 'food'], ['4in1', 'steamer'], ['4in1', 'bebiet'], ['steamer', 'blender']],
      size: mm(245, 194, 368), colours: ['white', 'dark grey', 'clear'],
      // SCF885_01 has a page of the same name; this model covers both parts, and the SCF883_02 page is the one kept.
      productUrl: `${PHILIPS_PAGE}SCF883_02/4-in-1-healthy-baby-food-maker`,
      source: 'philips.co.uk/c-p/SCF883_02 (245 W x 194 D x 368 H mm, 2.47 kg; SCF885/01 is the same steamer-blender)',
    },
  ],
};

/** A finish: its name, its colour, its codes, and the ways a name says it ("matt black": both words, in any order). */
const finish = (name: string, body: string, codes: string[], ...ways: string[]): BrandFinish => ({
  name, body, codes, words: ways.map((way) => way.split(' ')),
});

const BLACK = ['black', 'fekete'];
const WHITE = ['white', 'feher'];
const GREY = ['grey', 'gray', 'szurke'];
const RED = ['red', 'piros', 'voros'];

/**
 * Nespresso's home capsule machines, both systems, and its Aeroccino milk frothers, as nespresso.com/uk sold them
 * in December 2026 (BLOK.MODELS.NESPRESSO). Nespresso states each size as width x depth x height in cm, on the
 * product page or in its range's comparison table. De'Longhi, Krups, Breville, Sage and Magimix build them: the
 * makers' part numbers are those Nespresso's pages name (EN510, EN640, EN650, ENV300, SVE850), else as retailers
 * list them, and Nespresso's own codes (GDV1-GB-GR-NE2: the body, the region, the colour, the maker) are those
 * its UK shop sells, with their colours' names and swatches. One body in several colours is one file: its finishes.
 */
const NESPRESSO: Brand = {
  words: ['nespresso', 'vertuo', 'krups', 'delonghi', "de'longhi", 'de longhi', 'breville', 'sage', 'magimix'],
  // In the order names are tried: Vertuo's milk machines before its others, Pop+ before Pop, Vertuo Plus after Pop+
  // ("Vertuo Pop Plus"); Gran Lattissima before Lattissima One; Creatista Pro before Plus; CitiZ's own before CitiZ;
  // a frother last, so a machine sold with one is the machine.
  models: [
    {
      id: 'nespresso-vertuo-creatista', brand: 'Nespresso (Sage)', name: 'Vertuo Creatista', category: 'coffeeMachine',
      parts: ['SVE850', 'BVE850'], codes: ['GCV5'], variants: ['GCV5-GB-BK-SAG', 'GCV5-GB-ME-SAG', 'SVE850BSS4GUK1', 'SVE850BTR4GUK1'],
      names: [['vertuo', 'creatista']],
      size: mm(245, 417, 322), colours: ['black truffle', 'brushed stainless steel'],
      finishes: [
        finish('Black Truffle', '#333333', ['GCV5-*-BK', 'SVE850BTR'], 'truffle', ...BLACK),
        finish('Brushed Stainless Steel', '#adb2bd', ['GCV5-*-ME', 'SVE850BSS'], 'stainless', 'steel', 'acel', 'rozsdamentes'),
      ],
      productUrl: `${NESPRESSO_PAGE}machines/vertuo/vertuo-creatista-stainless-steel`,
      source: 'nespresso.com/uk, vertuo-creatista-stainless-steel (24.5 x 41.7 x 32.2 cm); Sage SVE850 named there',
    },
    {
      id: 'nespresso-vertuo-lattissima', brand: "Nespresso (De'Longhi)", name: 'Vertuo Lattissima', category: 'coffeeMachine',
      parts: ['ENV300'], codes: ['GDV5'], variants: ['GDV5-GB-BK-DL', 'GDV5-GB-WH-DL', 'ENV300.B', 'ENV300.W'],
      names: [['vertuo', 'lattissima']],
      size: mm(190, 407, 315), colours: ['matte black', 'white'],
      finishes: [
        finish('Matte Black', '#222121', ['GDV5-*-BK', 'ENV300.B'], ...BLACK),
        finish('White', '#ffffff', ['GDV5-*-WH', 'ENV300.W'], ...WHITE),
      ],
      productUrl: `${NESPRESSO_PAGE}machines/vertuo/vertuo-lattissima-matte-white-and-glossy`,
      source: "nespresso.com/uk, vertuo-lattissima-matte-white-and-glossy (19 x 40.7 x 31.5 cm); De'Longhi ENV300 named there",
    },
    {
      id: 'nespresso-vertuo-pop-plus', brand: 'Nespresso', name: 'Vertuo Pop+', category: 'coffeeMachine',
      parts: ['ENV92'], codes: ['GCV6'], variants: ['GCV6-GB-TI-NE'],
      names: [['vertuo', 'pop+'], ['vertuo', 'pop plus'], ['vertuo', 'popplus']],
      size: mm(219, 356, 265), colours: ['titan'],
      finishes: [finish('Titan', '#857f7b', ['GCV6-*-TI'], 'titan')],
      productUrl: `${NESPRESSO_PAGE}machines/vertuo/vertuo-pop-plus-titan-nespresso-coffee-machine`,
      source: "nespresso.com/uk, vertuo-pop-plus-titan-nespresso-coffee-machine (219 x 356 x 265 mm, its water tank at its side); De'Longhi ENV92 as retailers list it",
    },
    {
      id: 'nespresso-vertuo-pop', brand: 'Nespresso', name: 'Vertuo Pop', category: 'coffeeMachine',
      parts: ['ENV90', 'XN920#'], codes: ['GCV2', 'GDV2'],
      variants: ['GDV2-GB-BK-NE2', 'GDV2-GB-PK-NE2', 'GDV2-GB-YE-NE2', 'GCV2-GB-WH-NE', 'GCV2-GB-LI-NE2'],
      names: [['vertuo', 'pop']],
      size: mm(136, 426, 250), colours: ['liquorice black', 'candy pink', 'mango yellow', 'coconut white', 'lilac'],
      finishes: [
        finish('Liquorice Black', '#0e0e10', ['GDV2-*-BK'], 'liquorice', ...BLACK),
        finish('Candy Pink', '#e7abb7', ['GDV2-*-PK'], 'pink', 'rozsaszin'),
        finish('Mango Yellow', '#ffa400', ['GDV2-*-YE'], 'yellow', 'mango', 'sarga'),
        finish('Coconut White', '#e9e0d2', ['GCV2-*-WH'], 'coconut', ...WHITE),
        finish('Lilac', '#ead6f6', ['GCV2-*-LI'], 'lilac', 'lila'),
      ],
      productUrl: `${NESPRESSO_PAGE}machines/vertuo/vertuo-pop-candy-pink-nespresso-coffee-machine`,
      source: "nespresso.com/uk, vertuo-pop-candy-pink-nespresso-coffee-machine (13.6 x 42.6 x 25 cm); De'Longhi ENV90 and Krups XN920 as retailers list them",
    },
    {
      id: 'nespresso-vertuo-next', brand: 'Nespresso', name: 'Vertuo Next', category: 'coffeeMachine',
      parts: ['ENV120', 'XN910#'], codes: ['GCV1', 'GDV1'],
      variants: ['GDV1-GB-GR-NE2', 'GDV1-GB-WH-NE2', 'GDV1-GB-BR-NE2', 'GCV1-GB-SI-NE2', 'GCV1-GB-MB-NE2', 'GCV1-GB-BK-NE2', 'GCV1-GB-ME-NE2', 'ENV120.GY', 'ENV120.W'],
      names: [['vertuo', 'next']],
      size: mm(142, 429, 314), colours: ['light grey', 'dark grey', 'white', 'matt black', 'black chrome', 'dark chrome', 'rich brown'],
      finishes: [
        finish('Black Chrome', '#1d1d1f', ['GCV1-*-BK'], 'black chrome', 'fekete krom'),
        finish('Dark Chrome', '#808080', ['GCV1-*-ME'], 'chrome', 'krom'),
        finish('Rich Brown', '#3c302e', ['GDV1-*-BR'], 'brown', 'barna'),
        finish('Light Grey', '#c3c1ba', ['GCV1-*-SI'], 'light grey', 'light gray', 'vilagosszurke', 'vilagos szurke'),
        finish('Dark Grey', '#696868', ['GDV1-*-GR', 'ENV120.GY'], 'dark grey', 'dark gray', 'sotetszurke', 'sotet szurke', ...GREY),
        finish('Matt Black', '#141517', ['GCV1-*-MB'], 'matt black', 'matt fekete', ...BLACK),
        finish('White', '#ffffff', ['GDV1-*-WH', 'ENV120.W'], ...WHITE),
      ],
      productUrl: `${NESPRESSO_PAGE}machines/vertuo/vertuo-next-dark-grey`,
      source: "nespresso.com/uk, vertuo-next-dark-grey (14.2 x 42.9 x 31.4 cm, 4 kg); De'Longhi ENV120 and Krups XN910 as retailers list them",
    },
    {
      id: 'nespresso-vertuo-up', brand: 'Nespresso', name: 'Vertuo Up', category: 'coffeeMachine',
      parts: ['ENV200', 'XN940#', 'BNV620'], codes: ['MC1', 'MD1'],
      variants: ['MC1-ME-BK-NE', 'MC1-ME-BL-NE', 'MD1-ME-GR-NE', 'MD1-ME-WH-NE', 'XN9408G0', 'XN9404G0'],
      names: [['vertuo up']],
      size: mm(120, 490, 255), colours: ['ink black', 'ocean blue', 'graphite', 'pearl white'],
      finishes: [
        finish('Ocean Blue', '#283438', ['MC1-*-BL', 'XN9404'], 'blue', 'kek'),
        finish('Graphite', '#4e4b48', ['MD1-*-GR'], 'graphite', 'grafit', ...GREY),
        finish('Pearl White', '#dcd8d2', ['MD1-*-WH'], 'pearl', ...WHITE),
        finish('Ink Black', '#37393b', ['MC1-*-BK', 'XN9408'], 'ink', ...BLACK),
      ],
      productUrl: `${NESPRESSO_PAGE}machines/vertuo/vertuo-up-ink-black`,
      source: "nespresso.com/uk, vertuo-up-ink-black (12 x 49 x 25.5 cm with its water tank at the back, as drawn; 22 x 39 x 25.5 cm with it turned to the side); De'Longhi ENV200, Krups XN940 and Breville BNV620 as retailers list them",
    },
    {
      id: 'nespresso-vertuo-plus', brand: 'Nespresso', name: 'VertuoPlus', category: 'coffeeMachine',
      parts: ['ENV150', 'ENV155', 'XN903#'], codes: ['GCB2', 'GDB2'], variants: ['GCB2-GB-IB-NE2', 'GDB2-GB-CR-NE2', 'XN903140'],
      names: [['vertuoplus'], ['vertuo plus']],
      size: mm(220, 349, 325.1), colours: ['ink black', 'cherry red'],
      finishes: [
        finish('Cherry Red', '#a50d24', ['GDB2-*-CR'], 'cherry', ...RED),
        finish('Ink Black', '#1d1d1f', ['GCB2-*-IB'], 'ink', ...BLACK),
      ],
      // The page of the cherry red one; it carries no GCB2 or GDB2 code, so the model is matched by its name.
      productUrl: `${NESPRESSO_PAGE}machines/vertuo/vertuo-plus-cherry-red-d`,
      source: "Krups XN903140 as retailers list it (220 x 349 x 325.1 mm, its water tank at its side); nespresso.com/uk sells it (GCB2, GDB2) with no size stated; De'Longhi ENV150 and ENV155 as retailers list them",
    },
    {
      id: 'nespresso-gran-lattissima', brand: "Nespresso (De'Longhi)", name: 'Gran Lattissima', category: 'coffeeMachine',
      parts: ['EN640', 'EN650'], codes: ['F531'], variants: ['F531-GB-BK-DL', 'F531-GB-WH-DL', 'EN640.B', 'EN640.W', 'EN650.WH'],
      names: [['gran', 'lattissima']],
      size: mm(203, 367, 276), colours: ['black', 'white'],
      finishes: [
        finish('Black', '#171717', ['F531-*-BK', 'EN640.B'], ...BLACK),
        finish('White', '#e9e8e8', ['F531-*-WH', 'EN640.W', 'EN650.WH'], ...WHITE),
      ],
      productUrl: `${NESPRESSO_PAGE}machines/original/delonghi-gran-lattissima-dark-coffee-machine`,
      source: "nespresso.com/uk, delonghi-gran-lattissima-dark-coffee-machine (20.3 x 36.7 x 27.6 cm, 5.2 kg); De'Longhi EN640 and EN650 named there",
    },
    {
      id: 'nespresso-lattissima-one', brand: "Nespresso (De'Longhi)", name: 'Lattissima One', category: 'coffeeMachine',
      parts: ['EN510'], codes: ['F121'], variants: ['F121-GB-BK-DL', 'F121-GB-WH-DL', 'EN510.B', 'EN510.W'],
      names: [['lattissima', 'one']],
      size: mm(154, 324, 256), colours: ['black', 'white'],
      finishes: [
        finish('Black', '#1d1d1f', ['F121-*-BK', 'EN510.B'], ...BLACK),
        finish('White', '#ffffff', ['F121-*-WH', 'EN510.W'], ...WHITE),
      ],
      productUrl: `${NESPRESSO_PAGE}machines/original/lattissima-one-coffee-machine-shadow-black`,
      source: "nespresso.com/uk, lattissima-one-coffee-machine-shadow-black (15.4 x 32.4 x 25.6 cm); De'Longhi EN510 named there",
    },
    {
      id: 'nespresso-creatista-pro', brand: 'Nespresso (Sage)', name: 'Creatista Pro', category: 'coffeeMachine',
      parts: ['BNE900'], codes: ['J620'], variants: ['J620-GB-ME-SAG'],
      names: [['creatista', 'pro']],
      size: mm(196.5, 429.4, 327.5), colours: ['aluminium'],
      finishes: [finish('Aluminium', '#adb2bd', ['J620-*-ME'], 'aluminium', 'steel', 'acel')],
      productUrl: `${NESPRESSO_PAGE}machines/original/creatista-pro-coffee-machine-sage`,
      source: 'nespresso.com/uk, creatista-pro-coffee-machine-sage (429.4 x 327.5 x 196.5 labelled W x D x H in cm: depth, height and width in mm, as its comparison table\'s 19.6 x 42.9 x 32.8 cm); Sage BNE900 as retailers list it',
    },
    {
      id: 'nespresso-creatista-plus', brand: 'Nespresso (Sage)', name: 'Creatista Plus', category: 'coffeeMachine',
      parts: ['BNE800'], codes: ['J520'], variants: ['J520-GB-MB-SAG', 'J520-GB-ME-SAG'],
      names: [['creatista', 'plus']],
      size: mm(171, 393, 308), colours: ['black truffle', 'stainless steel'],
      finishes: [
        finish('Black Truffle', '#1d1d1f', ['J520-*-MB'], 'truffle', ...BLACK),
        finish('Stainless Steel', '#e0dfdb', ['J520-*-ME'], 'stainless', 'steel', 'acel', 'rozsdamentes'),
      ],
      productUrl: `${NESPRESSO_PAGE}machines/original/creatista-plus-sage-coffee-machine`,
      source: 'nespresso.com/uk, creatista-plus-sage-coffee-machine (17.1 x 39.3 x 30.8 cm, 5.46 kg); Sage BNE800 as retailers list it',
    },
    {
      id: 'nespresso-citiz-platinum', brand: 'Nespresso', name: 'CitiZ Platinum', category: 'coffeeMachine',
      parts: [], codes: ['D140'], variants: ['D140-ME-TI-NE', 'D140-ME-SW-NE'],
      names: [['citiz', 'platinum']],
      size: mm(130, 389, 274), colours: ['titan', 'chrome'],
      finishes: [
        finish('Chrome', '#808080', ['D140-*-SW'], 'swarovski', 'chrome', 'krom'),
        finish('Titan', '#b6afa9', ['D140-*-TI'], 'titan'),
      ],
      productUrl: `${NESPRESSO_PAGE}machines/original/citiz-platinum-titan-coffee-machine`,
      source: 'nespresso.com/uk, citiz-platinum-titan-coffee-machine (13 x 38.9 x 27.4 cm, 4 kg)',
    },
    {
      id: 'nespresso-citiz-milk', brand: 'Nespresso', name: 'CitiZ&Milk', category: 'coffeeMachine',
      parts: ['EN267', 'XN760#'], codes: ['C123', 'D123'], variants: ['C123-ME-CR-NE2', 'C123-ME-SI-NE2', 'D123-ME-BK-NE2', 'D123-ME-WH-NE2'],
      names: [['citiz', 'milk'], ['citiz', 'tej']],
      size: mm(219, 372, 278), colours: ['cherry red', 'silver', 'black', 'white'],
      finishes: [
        finish('Cherry Red', '#a50d24', ['C123-*-CR'], 'cherry', ...RED),
        finish('Silver', '#cccccc', ['C123-*-SI'], 'silver', 'ezust'),
        finish('Black', '#1d1d1f', ['D123-*-BK'], ...BLACK),
        finish('White', '#ffffff', ['D123-*-WH'], ...WHITE),
      ],
      productUrl: `${NESPRESSO_PAGE}machines/original/citizandmilk-d123-white-refresh`,
      source: "nespresso.com/uk, citizandmilk-d123-white-refresh (21.9 x 37.2 x 27.8 cm, 4 kg, an Aeroccino at its side); De'Longhi EN267 and Krups XN760 as retailers list them",
    },
    {
      id: 'nespresso-citiz', brand: 'Nespresso', name: 'CitiZ', category: 'coffeeMachine',
      parts: ['EN167', 'XN740#'], codes: ['C113', 'D113'],
      variants: ['C113-ME-CR-NE2', 'C113-ME-SI-NE2', 'D113-GB-PK-MX', 'D113-ME-BK-NE2', 'D113-ME-WH-NE2'],
      names: [['citiz']],
      size: mm(130, 372, 278), colours: ['cherry red', 'silver', 'rose pink', 'limousine black', 'white'],
      finishes: [
        finish('Cherry Red', '#a50d24', ['C113-*-CR'], 'cherry', ...RED),
        finish('Silver', '#cccccc', ['C113-*-SI'], 'silver', 'ezust'),
        finish('Rose Pink', '#edccc9', ['D113-*-PK'], 'pink', 'rozsaszin'),
        finish('Limousine Black', '#1d1d1f', ['D113-*-BK'], 'limousine', ...BLACK),
        finish('White', '#ffffff', ['D113-*-WH'], ...WHITE),
      ],
      // The page of the limousine black one; it carries no C113 or D113 code, so the model is matched by its name.
      productUrl: `${NESPRESSO_PAGE}machines/original/nespresso-citiz-limousine-black-refresh`,
      source: "nespresso.com/uk, its Original machines' comparison table (13.0 x 37.2 x 27.8 cm); De'Longhi EN167 and Krups XN740 as retailers list them, Magimix's 11744 (pink) named there",
    },
    {
      id: 'nespresso-essenza-mini', brand: 'Nespresso', name: 'Essenza Mini', category: 'coffeeMachine',
      parts: ['EN85', 'XN110#'], codes: ['C30'], variants: ['C30-ME-CM-NE2', 'C30-ME-GR-NE2', 'C30-ME-MM-NE2'],
      names: [['essenza', 'mini']],
      size: mm(84, 330, 204), colours: ['matte cream', 'intense grey', 'matte black'],
      finishes: [
        finish('Matte Cream', '#c1b1a2', ['C30-*-CM'], 'cream', 'krem'),
        finish('Intense Grey', '#808080', ['C30-*-GR'], ...GREY),
        finish('Matte Black', '#1d1d1f', ['C30-*-MM'], ...BLACK),
      ],
      productUrl: `${NESPRESSO_PAGE}machines/original/essenza-mini-c30-matt-black`,
      source: "nespresso.com/uk, essenza-mini-c30-matt-black and its comparison table (8.4 x 33.0 x 20.4 cm); De'Longhi EN85 and Krups XN110 as retailers list them",
    },
    {
      id: 'nespresso-pixie', brand: 'Nespresso', name: 'Pixie', category: 'coffeeMachine',
      parts: [], codes: ['C62', 'D62'], variants: ['C62-ME-TI-NE', 'C62-ME-GR-NE', 'D62-ME-SI-NE'],
      names: [['pixie']],
      size: mm(116.6, 324.2, 234.6), colours: ['titan', 'dark green', 'silver'],
      finishes: [
        finish('Titan', '#857f7b', ['C62-*-TI'], 'titan'),
        finish('Dark Green', '#008000', ['C62-*-GR'], 'green', 'zold'),
        finish('Silver', '#cccccc', ['D62-*-SI'], 'silver', 'ezust'),
      ],
      productUrl: `${NESPRESSO_PAGE}machines/original/pixie-coffee-machine-silver`,
      source: 'nespresso.com/uk, pixie-coffee-machine-silver (11.66 x 32.42 x 23.46 cm)',
    },
    {
      id: 'nespresso-aeroccino4', brand: 'Nespresso', name: 'Aeroccino4', category: 'milkFrother',
      parts: [], codes: ['4192', '4194'], variants: ['4192-GB-SI-NE2', '4194-GB-SI-NE'],
      names: [['aeroccino4'], ['aeroccino 4']],
      size: mm(100, 100, 170), colours: ['silver'],
      productUrl: `${NESPRESSO_PAGE}accessories/original/aeroccino-4-milk-frother`,
      source: 'nespresso.com/uk, aeroccino-4-milk-frother (diameter 10 cm, height 17 cm)',
    },
    {
      id: 'nespresso-aeroccino3', brand: 'Nespresso', name: 'Aeroccino3', category: 'milkFrother',
      parts: [], codes: ['3694'], variants: ['3694-GB-BK'],
      // A plain "Aeroccino" is taken for the 3, the one most sold alone and with machines.
      names: [['aeroccino3'], ['aeroccino 3'], ['aeroccino']],
      size: mm(90, 90, 186), colours: ['black'],
      productUrl: `${NESPRESSO_PAGE}accessories/original/aeroccino-3-black`,
      source: 'nespresso.com/uk, aeroccino-3-black (9 x 18.6 cm, its width across and its height)',
    },
  ],
};

/** Every brand's, in the order they are tried. */
const BRANDS: Brand[] = [AVENT, NESPRESSO];

/** Every built-in model. */
export const BRAND_MODELS: BrandModel[] = BRANDS.flatMap((brand) => brand.models);

/** Lower case, accents off, and "4-in-1", "4 in 1", "4 az 1-ben" all as "4in1". */
export function foldName(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/(\d)\s*-?\s*(?:in|az)\s*-?\s*1(?:\s*-?\s*ben)?(?![0-9])/g, '$1in1');
}

/**
 * A part number in text: its letters and digits, apart or not, then its colour digit or letter where it takes one
 * ("XN910#"), a regional suffix or none, and no digit after: a maker's colour suffix may follow (ENV120.GY, EN85.B).
 */
function partPattern(part: string): RegExp {
  const [, letters, digits, colour] = /^([A-Z]+)(\d+)(#?)$/i.exec(part) ?? [null, part, '', ''];
  return new RegExp(`(^|[^a-z0-9])${letters}[\\s-]?${digits}${colour ? '[0-9a-z]?' : ''}(?:[/_\\s.-]?\\d{2})?(?![0-9])`, 'i');
}

/** A seller's code for a body, only as it writes it: the code, a two-letter region and a two-letter colour (GDV1-GB-GR-NE2). */
const codePattern = (code: string) => new RegExp(`(^|[^a-z0-9])${code}-[a-z]{2}-[a-z]{2}(?![a-z0-9])`, 'i');

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A finish's code, whole: "*" any two-letter region; after it no letter, or no digit for one ending in a digit (XN9408G0). */
function finishPattern(code: string): RegExp {
  const body = escaped(code).replace(/\\\*/g, '[a-z]{2}');
  return new RegExp(`(^|[^a-z0-9])${body}${/\d$/.test(code) ? '(?![0-9])' : '(?![a-z])'}`, 'i');
}

const PATTERNS = new Map(BRAND_MODELS.flatMap((model) => [
  ...model.parts.map((part) => [part, partPattern(part)] as const),
  ...(model.codes ?? []).map((code) => [`code:${code}`, codePattern(code)] as const),
]));
const FINISH_PATTERNS = new Map(BRAND_MODELS.flatMap((model) => (model.finishes ?? []).flatMap((entry) => entry.codes.map((code) => [code, finishPattern(code)] as const))));

type Identified = Pick<Item, 'name'> & Partial<Pick<Item, 'url' | 'sourcing'>>;

/** What a product's codes are read in: its name, its page's address, and the offer it was chosen from. */
function codeText(item: Identified): string {
  const chosen = item.sourcing?.chosen;
  return [item.name, item.url, chosen?.mpn, chosen?.name].filter(Boolean).join(' ');
}

/**
 * The built-in model a product is, whether or not it is drawn: its part number or its seller's code in its name,
 * its page's address, or the offer it was chosen from; else its name, with its brand in it or in that offer's.
 */
export function brandModelOf(item: Identified): BrandModel | null {
  const chosen = item.sourcing?.chosen;
  const text = codeText(item);
  for (const model of BRAND_MODELS) {
    if (model.parts.some((part) => PATTERNS.get(part)!.test(text))) return model;
    if (model.codes?.some((code) => PATTERNS.get(`code:${code}`)!.test(text))) return model;
  }
  const name = foldName([item.name, chosen?.name].filter(Boolean).join(' '));
  const brandText = foldName(`${name} ${chosen?.brand ?? ''}`);
  for (const brand of BRANDS) {
    if (!brand.words.some((word) => brandText.includes(word))) continue;
    const model = brand.models.find((entry) => entry.names.some((words) => words.every((word) => name.includes(word))));
    if (model) return model;
  }
  return null;
}

/**
 * The colour a product of this model is sold in, when it comes in several: the finish its code names (in its
 * name, its page's address or its offer), else the first whose words its name has, each word at a word's start
 * ("red" is not in "coloured"); null when it says none, and its file's own colour is drawn.
 */
export function brandFinishOf(item: Identified, model: BrandModel): BrandFinish | null {
  const finishes = model.finishes ?? [];
  if (!finishes.length) return null;
  const text = codeText(item);
  const coded = finishes.find((entry) => entry.codes.some((code) => FINISH_PATTERNS.get(code)!.test(text)));
  if (coded) return coded;
  const name = foldName([item.name, item.sourcing?.chosen?.name].filter(Boolean).join(' '));
  const said = (word: string) => new RegExp(`(^|[^a-z0-9])${escaped(word)}`).test(name);
  return finishes.find((entry) => entry.words.some((words) => words.every(said))) ?? null;
}

/**
 * The built-in model the views draw a piece by: its match, unless it is switched off on the piece, the piece is
 * a designed one (its own model is its design's), or it has its maker's own model in use, which comes first.
 * It takes the place of one made from the photo.
 */
export function builtInModelOf(item: Item): BrandModel | null {
  if (item.builtInModelOff || isDesigned(item)) return null;
  if (item.model?.use && item.model.file && item.model.style === 'product') return null;
  return brandModelOf(item);
}

/** A size in millimetres as it is written: "304 × 191 × 378 mm" (width, depth, height). */
export function describeBrandSize(model: BrandModel): string {
  const {width, depth, height} = model.size;
  return `${[width, depth, height].map((metres) => Math.round(metres * 10000) / 10).join(' × ')} mm`;
}
