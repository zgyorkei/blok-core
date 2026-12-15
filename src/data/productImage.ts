/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * What a product photo shows, worked out from its pixels: whether it is a
 * clean product shot, which pixels are the product, and its main colours.
 *
 * Retailers photograph a product alone on a plain background, usually white
 * (IKEA, OBI). Such a photo is cut out by filling the background in from the
 * edges: a pixel is background when it is close to the background's colour,
 * sits in a smooth patch, and is connected to the edge through others like it.
 * The product's own outline, even a white cabinet's, is drawn in shading and
 * anti-aliasing the fill does not cross.
 *
 * Makers often publish a product already cut out, a PNG on a see-through
 * background (Polk, Sony). Such a photo's own transparency is the cut-out:
 * its see-through pixels read as black, which the fill would take for the
 * background of a black product and eat it.
 *
 * Anything else, a box photographed on a table or a room set, is a scene: it
 * is left whole and no colours are taken from it, since they are as likely
 * the table's as the product's.
 *
 * Pure, pixels in and findings out, so it can be checked without a browser;
 * src/hooks/useProductAppearance.ts runs it on the cached photos.
 */

/** RGBA pixels, row by row, as a canvas gives them. */
export interface PixelImage {
  width: number;
  height: number;
  data: Uint8ClampedArray | Uint8Array;
}

export interface ProductColour {
  /** #rrggbb */
  hex: string;
  /** Share of the product's pixels, 0 to 1. */
  share: number;
}

export interface PhotoAnalysis {
  /** A product alone on a plain background, or anything else. */
  kind: 'cutout' | 'scene';
  /** One byte per pixel, 1 for the product; null for a scene. */
  mask: Uint8Array | null;
  /** The product's box within the photo, in pixels; null for a scene. */
  box: {x: number; y: number; width: number; height: number} | null;
  /** The product's main colours, most first; empty for a scene. */
  colours: ProductColour[];
}

/**
 * Bumped when the analysis changes enough that stored results should be redone.
 * 2: soft shadows cast on the backdrop are background, not product.
 */
export const APPEARANCE_VERSION = 2;

/** How wide a frame round the edge is read to find the background. */
const BORDER = 3;
/** Share of that frame that must be one colour for the photo to be a product shot. */
const PLAIN_BACKGROUND = 0.9;
/** How far, per channel, an edge pixel may be from the background's colour and count as it. */
const BACKGROUND_TOLERANCE = 12;
/**
 * How far a pixel may be from the background's colour for the fill to cross
 * it. Tighter than the edge test: a white panel lit almost to the background's
 * white would otherwise be eaten into.
 */
const FILL_TOLERANCE = 6;
/** How far background seen through the product, enclosed, may be from the background's colour. */
const HOLE_TOLERANCE = 3;
/** How much a pixel may differ from its neighbours and still be smooth background. */
const SMOOTH = 10;
/**
 * A soft shadow cast on the backdrop, as a studio shot of a tall piece has
 * beside it: grey (its channels this close), no darker than SHADOW_FLOOR,
 * and a gentler slope than any product's edge (SHADOW_SMOOTH per pixel).
 */
const SHADOW_GREY = 6;
const SHADOW_FLOOR = 150;
const SHADOW_SMOOTH = 2;
/** Pieces of product, or enclosed holes, smaller than this share of the photo are specks. */
const MIN_PIECE = 0.002;
/** Alpha below which an edge pixel is see-through, and from which a pixel is solid product. */
const CLEAR = 16;
const SOLID = 128;
/** A cut-out with less product than this, or more, has not found the product. */
const MIN_PRODUCT = 0.01;
const MAX_PRODUCT = 0.97;
/** Pixels sampled for the colours, at most. */
const COLOUR_SAMPLES = 40000;
/** Colours found, before close ones are merged and small ones dropped. */
const CLUSTERS = 5;
const MIN_COLOUR_SHARE = 0.05;

const index = (img: PixelImage, x: number, y: number) => (y * img.width + x) * 4;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

/** Calls `each` with the data index of every pixel in the frame round the edge. */
function eachOnBorder(img: PixelImage, each: (i: number) => void) {
  const {width, height} = img;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (x >= BORDER && x < width - BORDER && y >= BORDER && y < height - BORDER) {
        x = width - BORDER - 1; // skip the inside of the row
        continue;
      }
      each(index(img, x, y));
    }
  }
}

/** Share of the frame round the edge that is see-through. */
export function clearShare(img: PixelImage): number {
  let clear = 0;
  let all = 0;
  eachOnBorder(img, (i) => {
    all++;
    if (img.data[i + 3] < CLEAR) clear++;
  });
  return all ? clear / all : 0;
}

/** The colour that fills the frame round the edge, and how much of it does. */
export function backgroundOf(img: PixelImage): {colour: [number, number, number]; share: number} {
  const r: number[] = [];
  const g: number[] = [];
  const b: number[] = [];
  const {data} = img;
  eachOnBorder(img, (i) => {
    r.push(data[i]);
    g.push(data[i + 1]);
    b.push(data[i + 2]);
  });
  const colour: [number, number, number] = [median(r), median(g), median(b)];
  let close = 0;
  for (let i = 0; i < r.length; i++) {
    if (Math.max(Math.abs(r[i] - colour[0]), Math.abs(g[i] - colour[1]), Math.abs(b[i] - colour[2])) <= BACKGROUND_TOLERANCE) {
      close++;
    }
  }
  return {colour, share: r.length ? close / r.length : 0};
}

/**
 * Calls `each` with the pixels of every 4-connected piece of `member`, using
 * one queue for all of them.
 */
function pieces(member: Uint8Array, width: number, each: (pixels: Int32Array, size: number) => void) {
  const count = member.length;
  const seen = new Uint8Array(count);
  const queue = new Int32Array(count);
  for (let start = 0; start < count; start++) {
    if (!member[start] || seen[start]) continue;
    let head = 0;
    let tail = 0;
    seen[start] = 1;
    queue[tail++] = start;
    while (head < tail) {
      const p = queue[head++];
      const x = p % width;
      const visit = (q: number) => {
        if (member[q] && !seen[q]) {
          seen[q] = 1;
          queue[tail++] = q;
        }
      };
      if (x > 0) visit(p - 1);
      if (x < width - 1) visit(p + 1);
      if (p >= width) visit(p - width);
      if (p < count - width) visit(p + width);
    }
    each(queue, tail);
  }
}

/**
 * The product's pixels: everything the background fill from the edges does
 * not reach, less the background seen through it and less specks.
 */
function productMask(img: PixelImage, background: [number, number, number]): Uint8Array {
  const {width, height, data} = img;
  const count = width * height;
  // Each pixel's distance from the background's colour, and whether it is smooth.
  const distance = new Uint8Array(count);
  const smooth = new Uint8Array(count);
  const shadowy = new Uint8Array(count);
  const brightest = Math.max(...background);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = index(img, x, y);
      const p = y * width + x;
      distance[p] = Math.max(Math.abs(data[i] - background[0]), Math.abs(data[i + 1] - background[1]), Math.abs(data[i + 2] - background[2]));
      const high = Math.max(data[i], data[i + 1], data[i + 2]);
      const low = Math.min(data[i], data[i + 1], data[i + 2]);
      const grey = high - low <= SHADOW_GREY && low >= SHADOW_FLOOR && high <= brightest + 2;
      // No step to the next pixel right or down bigger than SMOOTH.
      let step = 0;
      if (x + 1 < width) {
        const j = i + 4;
        step = Math.max(step, Math.abs(data[i] - data[j]), Math.abs(data[i + 1] - data[j + 1]), Math.abs(data[i + 2] - data[j + 2]));
      }
      if (y + 1 < height) {
        const j = i + width * 4;
        step = Math.max(step, Math.abs(data[i] - data[j]), Math.abs(data[i + 1] - data[j + 1]), Math.abs(data[i + 2] - data[j + 2]));
      }
      smooth[p] = step <= SMOOTH ? 1 : 0;
      shadowy[p] = grey && step <= SHADOW_SMOOTH ? 1 : 0;
    }
  }

  // Fill the background in from every passable pixel on the edge.
  const filled = new Uint8Array(count);
  const queue = new Int32Array(count);
  let head = 0;
  let tail = 0;
  const seed = (p: number) => {
    if (!filled[p] && smooth[p] && distance[p] <= FILL_TOLERANCE) {
      filled[p] = 1;
      queue[tail++] = p;
    }
  };
  for (let x = 0; x < width; x++) {
    seed(x);
    seed((height - 1) * width + x);
  }
  for (let y = 0; y < height; y++) {
    seed(y * width);
    seed(y * width + width - 1);
  }
  while (head < tail) {
    const p = queue[head++];
    const x = p % width;
    if (x > 0) seed(p - 1);
    if (x < width - 1) seed(p + 1);
    if (p >= width) seed(p - width);
    if (p < count - width) seed(p + width);
  }

  // Then the soft shadows the piece casts on the backdrop, from the background
  // the fill reached: grey, and sloping more gently than any edge of the
  // piece, which the shadow stops at.
  head = 0;
  tail = 0;
  for (let p = 0; p < count; p++) if (filled[p]) queue[tail++] = p;
  const shade = (p: number) => {
    if (!filled[p] && shadowy[p]) {
      filled[p] = 1;
      queue[tail++] = p;
    }
  };
  while (head < tail) {
    const p = queue[head++];
    const x = p % width;
    if (x > 0) shade(p - 1);
    if (x < width - 1) shade(p + 1);
    if (p >= width) shade(p - width);
    if (p < count - width) shade(p + width);
  }

  const minPiece = Math.max(16, Math.round(count * MIN_PIECE));

  // Background seen through the product, as through a shelf's open cubes:
  // enclosed, so the fill cannot reach it, but the background's own colour,
  // smooth, and too big to be a highlight.
  const hole = new Uint8Array(count);
  for (let p = 0; p < count; p++) hole[p] = !filled[p] && smooth[p] && distance[p] <= HOLE_TOLERANCE ? 1 : 0;
  pieces(hole, width, (pixels, size) => {
    if (size >= minPiece) for (let k = 0; k < size; k++) filled[pixels[k]] = 1;
  });

  // What is left is product, but for specks: pieces too small to matter.
  const mask = new Uint8Array(count);
  const left = new Uint8Array(count);
  for (let p = 0; p < count; p++) left[p] = filled[p] ? 0 : 1;
  pieces(left, width, (pixels, size) => {
    if (size >= minPiece) for (let k = 0; k < size; k++) mask[pixels[k]] = 1;
  });
  return mask;
}

/** The product's pixels in a photo already cut out: what is solid, less specks. */
function solidMask(img: PixelImage): Uint8Array {
  const count = img.width * img.height;
  const solid = new Uint8Array(count);
  for (let p = 0; p < count; p++) solid[p] = img.data[p * 4 + 3] >= SOLID ? 1 : 0;
  const minPiece = Math.max(16, Math.round(count * MIN_PIECE));
  const mask = new Uint8Array(count);
  pieces(solid, img.width, (pixels, size) => {
    if (size >= minPiece) for (let k = 0; k < size; k++) mask[pixels[k]] = 1;
  });
  return mask;
}

const hex =([r, g, b]: number[]) =>
  `#${[r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;

/** Distance between two colours, weighted as the eye weights the channels. */
function colourDistance(a: number[], b: number[]): number {
  const mean = (a[0] + b[0]) / 2;
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return Math.sqrt((2 + mean / 256) * dr * dr + 4 * dg * dg + (2 + (255 - mean) / 256) * db * db);
}

/**
 * The main colours of the product's pixels: k-means from evenly spread
 * starting colours, so the same photo always gives the same answer, then
 * close colours merged and small ones dropped.
 */
export function mainColours(img: PixelImage, mask: Uint8Array): ProductColour[] {
  const pixels: number[][] = [];
  const total = mask.reduce((sum, v) => sum + v, 0);
  if (total === 0) return [];
  const stride = Math.max(1, Math.floor(total / COLOUR_SAMPLES));
  let seen = 0;
  for (let p = 0; p < mask.length; p++) {
    if (!mask[p]) continue;
    if (seen++ % stride) continue;
    const i = p * 4;
    pixels.push([img.data[i], img.data[i + 1], img.data[i + 2]]);
  }

  // Starting colours spread through the pixels by brightness.
  const byLight = [...pixels].sort((a, b) => a[0] + a[1] + a[2] - (b[0] + b[1] + b[2]));
  let centres = Array.from({length: CLUSTERS}, (_, k) => [...byLight[Math.floor(((k + 0.5) / CLUSTERS) * byLight.length)]]);
  const assignment = new Int32Array(pixels.length);
  for (let round = 0; round < 12; round++) {
    const sums = centres.map(() => [0, 0, 0, 0]);
    pixels.forEach((pixel, n) => {
      let best = 0;
      let bestDistance = Infinity;
      centres.forEach((centre, k) => {
        const d = colourDistance(pixel, centre);
        if (d < bestDistance) {
          bestDistance = d;
          best = k;
        }
      });
      assignment[n] = best;
      const sum = sums[best];
      sum[0] += pixel[0];
      sum[1] += pixel[1];
      sum[2] += pixel[2];
      sum[3]++;
    });
    centres = sums.map((sum, k) => (sum[3] ? [sum[0] / sum[3], sum[1] / sum[3], sum[2] / sum[3]] : centres[k]));
  }

  const counts = centres.map(() => 0);
  for (const k of assignment) counts[k]++;
  let found = centres.map((centre, k) => ({centre, count: counts[k]})).filter((entry) => entry.count > 0);
  // Merge colours that would read as one.
  found.sort((a, b) => b.count - a.count);
  const merged: {centre: number[]; count: number}[] = [];
  for (const entry of found) {
    const into = merged.find((kept) => colourDistance(kept.centre, entry.centre) < 45);
    if (into) {
      const both = into.count + entry.count;
      into.centre = into.centre.map((v, c) => (v * into.count + entry.centre[c] * entry.count) / both);
      into.count = both;
    } else {
      merged.push({...entry, centre: [...entry.centre]});
    }
  }
  found = merged.sort((a, b) => b.count - a.count);
  return found
    .map((entry) => ({hex: hex(entry.centre), share: Number((entry.count / pixels.length).toFixed(3))}))
    .filter((colour) => colour.share >= MIN_COLOUR_SHARE);
}

/** Reads a photo: a product shot is cut out and its colours taken; anything else is a scene. */
export function analysePhoto(img: PixelImage): PhotoAnalysis {
  const scene: PhotoAnalysis = {kind: 'scene', mask: null, box: null, colours: []};
  if (img.width < 16 || img.height < 16) return scene;

  let mask: Uint8Array;
  if (clearShare(img) >= PLAIN_BACKGROUND) {
    mask = solidMask(img);
  } else {
    const background = backgroundOf(img);
    if (background.share < PLAIN_BACKGROUND) return scene;
    mask = productMask(img, background.colour);
  }
  let area = 0;
  let minX = img.width;
  let minY = img.height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      if (!mask[y * img.width + x]) continue;
      area++;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  const share = area / (img.width * img.height);
  if (share < MIN_PRODUCT || share > MAX_PRODUCT) return scene;

  return {
    kind: 'cutout',
    mask,
    box: {x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1},
    colours: mainColours(img, mask),
  };
}

// ---- colour names, for prompts -----------------------------------------------------

/** Named colours a prompt can use, as the eye sees them. */
const NAMED: [string, number[]][] = [
  ['white', [244, 244, 242]],
  ['off-white', [232, 228, 218]],
  ['light grey', [200, 201, 203]],
  ['warm grey', [170, 164, 156]],
  ['taupe', [140, 128, 116]],
  ['grey', [140, 142, 146]],
  ['dark grey', [78, 80, 84]],
  ['anthracite grey', [52, 55, 60]],
  ['black', [24, 24, 26]],
  ['beige', [214, 198, 170]],
  ['cream', [238, 226, 200]],
  ['sand', [210, 190, 150]],
  ['light oak', [200, 160, 112]],
  ['oak', [176, 132, 84]],
  ['walnut', [104, 70, 46]],
  ['brown', [122, 84, 56]],
  ['dark brown', [70, 48, 34]],
  ['terracotta', [182, 98, 66]],
  ['rust', [160, 74, 40]],
  ['orange', [228, 128, 48]],
  ['mustard', [206, 166, 52]],
  ['yellow', [236, 206, 70]],
  ['olive', [116, 118, 60]],
  ['sage green', [150, 168, 136]],
  ['green', [72, 122, 76]],
  ['dark green', [36, 70, 50]],
  ['teal', [40, 116, 120]],
  ['light blue', [150, 186, 214]],
  ['blue', [56, 96, 160]],
  ['navy', [32, 44, 80]],
  ['purple', [110, 70, 130]],
  ['pink', [222, 150, 166]],
  ['red', [176, 50, 46]],
  ['burgundy', [110, 32, 44]],
];

/** The nearest named colour to a #rrggbb. */
export function colourName(value: string): string {
  const rgb = [1, 3, 5].map((at) => parseInt(value.slice(at, at + 2), 16));
  let best = NAMED[0][0];
  let bestDistance = Infinity;
  for (const [name, named] of NAMED) {
    const d = colourDistance(rgb, named);
    if (d < bestDistance) {
      bestDistance = d;
      best = name;
    }
  }
  return best;
}
