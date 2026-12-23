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
 */

import {DomesticCategory, Item} from '../types/items';
import {isDesigned} from './designModel';

export interface BrandModel {
  /** Its file's name in src/three/brandModels.ts: "avent-scf293". */
  id: string;
  /** As the maker sells it. */
  brand: string;
  name: string;
  category: DomesticCategory;
  /** The maker's part numbers it is, without the regional suffix: every variant of each shares its body. */
  parts: string[];
  /** The regional variants the maker lists, for the record: any other suffix of a part matches too. */
  variants: string[];
  /** A name without a part number is this one when it has the brand and every word of one of these (folded, "4-in-1" as "4in1"). */
  names: string[][];
  /** Its outer size as the maker states it, in metres: the model file is built to it. */
  size: {width: number; depth: number; height: number};
  /** Its colours as drawn, from the maker's own word for its parts where its pages give no colour for the whole. */
  colours: string[];
  /** Where its size is from. */
  source: string;
}

interface Brand {
  /** Words a product name or brand field has when it is this brand's. */
  words: string[];
  models: BrandModel[];
}

const mm = (width: number, depth: number, height: number) => ({width: width / 1000, depth: depth / 1000, height: height / 1000});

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
      source: 'philips.co.uk/c-p/SCF359_00 (260.4 x 150 x 210.5 mm)',
    },
    {
      id: 'avent-scf293', brand: 'Philips Avent', name: 'Premium steriliser and dryer', category: 'bottleSteriliser',
      parts: ['SCF293'], variants: ['SCF293/00', 'SCF293/01', 'SCF293/02'],
      names: [['steril', 'dry'], ['steril', 'szarit'], ['premium', 'steril']],
      size: mm(304, 191, 378), colours: ['white', 'grey'],
      source: 'philips.co.uk/c-p/SCF293_01 and its leaflet, documents.philips.com/assets/20210106/566ba78efc1640e98276aca8004ee446.pdf (304 x 191 x 378 mm, 2.4 kg)',
    },
    {
      id: 'avent-scf291', brand: 'Philips Avent', name: 'Advanced electric steam steriliser', category: 'bottleSteriliser',
      parts: ['SCF291'], variants: ['SCF291/00', 'SCF291/01', 'SCF291/30'],
      names: [['advanced', 'steril']],
      size: mm(304, 183, 359), colours: ['white', 'grey'],
      source: 'philips.co.uk/c-p/SCF291_01 and its leaflet, documents.philips.com/assets/20220407/49fc135ad4b245f29deeae7000294b1e.pdf (304 x 183 x 359 mm, 1.78 kg)',
    },
    {
      id: 'avent-scf284', brand: 'Philips Avent', name: '3-in-1 electric steam steriliser', category: 'bottleSteriliser',
      parts: ['SCF284'], variants: ['SCF284/01', 'SCF284/02', 'SCF284/03', 'SCF284/04', 'SCF284/05'],
      names: [['3in1', 'steril']],
      size: mm(290, 160, 350), colours: ['white', 'grey'],
      source: 'Philips leaflet SCF284-287, documents.philips.com/assets/20201021/8e7ca01b19e946cd8cc9ac5b01538da8.pdf (290 x 160 x 350 mm)',
    },
    {
      id: 'avent-scf358', brand: 'Philips Avent', name: 'Premium fast bottle warmer', category: 'bottleWarmer',
      parts: ['SCF358'], variants: ['SCF358/00'],
      names: [['premium', 'warm'], ['premium', 'melegit']],
      size: mm(160.4, 148.55, 139.9), colours: ['white', 'grey'],
      source: 'philips.co.uk/c-p/SCF358_00 (160.4 x 139.9 x 148.55 mm, W x H x D)',
    },
    {
      id: 'avent-scf355', brand: 'Philips Avent', name: 'Fast bottle warmer', category: 'bottleWarmer',
      parts: ['SCF355'], variants: ['SCF355/07', 'SCF355/08', 'SCF355/09'],
      names: [['fast', 'warm'], ['gyors', 'melegit']],
      size: mm(160.4, 148.55, 139.9), colours: ['white', 'grey'],
      source: 'philips.co.uk/c-p/SCF355_09 (160.4 x 139.9 x 148.55 mm, W x H x D)',
    },
    {
      id: 'avent-scf883', brand: 'Philips Avent', name: 'Premium 4-in-1 healthy baby food maker (steamer-blender)', category: 'babyFoodMaker',
      parts: ['SCF883', 'SCF885'], variants: ['SCF883/01', 'SCF883/02', 'SCF885/01'],
      names: [['4in1', 'food'], ['4in1', 'steamer'], ['4in1', 'bebiet'], ['steamer', 'blender']],
      size: mm(245, 194, 368), colours: ['white', 'dark grey', 'clear'],
      source: 'philips.co.uk/c-p/SCF883_02 (245 W x 194 D x 368 H mm, 2.47 kg; SCF885/01 is the same steamer-blender)',
    },
  ],
};

/** Every brand's, in the order they are tried. */
const BRANDS: Brand[] = [AVENT];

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

/** A part number in text: its letters and digits, apart or not, then a regional suffix or none, and no digit after. */
function partPattern(part: string): RegExp {
  const [, letters, digits] = /^([A-Z]+)(\d+)$/i.exec(part) ?? [null, part, ''];
  return new RegExp(`(^|[^a-z0-9])${letters}[\\s-]?${digits}(?:[/_\\s.-]?\\d{2})?(?![0-9])`, 'i');
}

const PATTERNS = new Map(BRAND_MODELS.flatMap((model) => model.parts.map((part) => [part, partPattern(part)] as const)));

type Identified = Pick<Item, 'name'> & Partial<Pick<Item, 'url' | 'sourcing'>>;

/**
 * The built-in model a product is, whether or not it is drawn: its part number in its name, its page's address,
 * or the part number of the offer it was chosen from; else its name, with its brand in it or in that offer's.
 */
export function brandModelOf(item: Identified): BrandModel | null {
  const chosen = item.sourcing?.chosen;
  const text = [item.name, item.url, chosen?.mpn, chosen?.name].filter(Boolean).join(' ');
  for (const model of BRAND_MODELS) {
    if (model.parts.some((part) => PATTERNS.get(part)!.test(text))) return model;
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
