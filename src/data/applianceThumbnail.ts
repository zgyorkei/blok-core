/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The picture of an appliance in the Appliances menu (BLOK.CORE.APPLIANCES-CATALOGUE): a front view drawn as vector
 * (an SVG string, no file, no image), at the model's true proportions and tinted by the colour chosen. It is the
 * drawing the picked design (BLOK.APPLIANCES.DESIGN, choice B) shows on its cards and rows: simplified, one drawing per
 * kind of appliance (a Vertuo machine, an Original machine, each with or without its milk jug, a frother, a bottle
 * warmer, a steriliser, a blender), not the 3D model's own render.
 */

import type {Appliance} from './applianceCatalogue';

/** The drawing a model gets: its kind of appliance. */
export type ThumbnailKind = 'vertuo' | 'vertuo-milk' | 'original' | 'original-milk' | 'frother' | 'warmer' | 'steriliser' | 'blender';

type Rgb = [number, number, number];

const HEX = /^#[0-9a-f]{6}$/i;
const FALLBACK_HEX = '#cfd3d8';

const toRgb = (hex: string): Rgb => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as Rgb;
const toHex = (rgb: Rgb) => `#${rgb.map((value) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0')).join('')}`;
/** A colour moved towards another by a share (0 to 1). */
const mix = (from: string, to: string, share: number) => {
  const a = toRgb(from);
  const b = toRgb(to);
  return toHex([0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * share) as Rgb);
};
/** How light a colour is, 0 (black) to 1 (white). */
const lightness = (hex: string) => {
  const [r, g, b] = toRgb(hex);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
};
/** A number as a short attribute. */
const f = (value: number) => value.toFixed(2);

/** Which drawing an appliance gets: a coffee machine by its system and whether it has a milk jug, the others by their category. */
export function thumbnailKind(appliance: Pick<Appliance, 'category' | 'name'>): ThumbnailKind {
  if (appliance.category === 'coffeeMachine') {
    const milk = /creatista|lattissima|milk/i.test(appliance.name);
    if (/vertuo/i.test(appliance.name)) return milk ? 'vertuo-milk' : 'vertuo';
    return milk ? 'original-milk' : 'original';
  }
  switch (appliance.category) {
    case 'milkFrother': return 'frother';
    case 'bottleWarmer': return 'warmer';
    case 'bottleSteriliser': return 'steriliser';
    default: return 'blender';
  }
}

export interface ThumbnailOptions {
  /** The colour of its body (sRGB hex "#rrggbb"): the one chosen; else the appliance's own swatch. */
  swatch?: string;
  /** How much of the 100 × 100 picture its longer side fills: 82 unless given. */
  fill?: number;
}

/**
 * An appliance's picture as an SVG string, 100 × 100 units, to put in a page as it is (it has no script and no
 * outside reference). Its gradient's id is made from the model and the colour, so two pictures of one in one page
 * share it harmlessly, and two colours do not.
 */
export function applianceThumbnail(appliance: Appliance, options: ThumbnailOptions = {}): string {
  const hex = HEX.test(options.swatch ?? '') ? options.swatch!.toLowerCase() : HEX.test(appliance.swatch) ? appliance.swatch.toLowerCase() : FALLBACK_HEX;
  const fill = options.fill ?? 82;
  const id = `ap-${appliance.id}-${hex.slice(1)}-${Math.round(fill)}`;
  const kind = thumbnailKind(appliance);
  const sw = appliance.sizeMm.width;
  const sh = appliance.sizeMm.height;
  const scale = fill / Math.max(sw, sh);
  const W = sw * scale;
  const H = sh * scale;
  const x0 = (100 - W) / 2;
  const y0 = 95 - H;
  const light = mix(hex, '#ffffff', 0.3);
  const dark = mix(hex, '#000000', 0.32);
  const edge = mix(hex, '#000000', 0.5);
  const ink = lightness(hex) > 0.55 ? '#2a2f37' : '#e7eaee';
  const tray = '#22252b';
  const clearFill = mix(hex === '#cfe6f0' ? hex : '#dbeaf2', '#ffffff', 0.2);
  const body = `url(#${id}b)`;
  const rect = (x: number, y: number, w: number, h: number, rx: number, color: string, extra = '') =>
    `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" rx="${f(rx)}" fill="${color}" ${extra}/>`;
  const circle = (cx: number, cy: number, r: number, color: string, extra = '') =>
    `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r)}" fill="${color}" ${extra}/>`;
  const jug = (x: number, y: number, w: number, h: number, lidX: number, lidY: number, lidW: number) =>
    rect(x * W, y * H, w * W, h * H, 1.5, '#f4f6f8', 'stroke="#c3c9d0" stroke-width=".4"') + rect(lidX * W, lidY * H, lidW * W, 0.06 * H, 1, '#2a2f37');

  let g = '';
  if (kind === 'vertuo' || kind === 'vertuo-milk') {
    const trayH = 0.09 * H;
    g += rect(0, H - trayH, W, trayH, 1.2, tray);
    g += rect(0.12 * W, H - trayH + 0.02 * H, 0.76 * W, 0.012 * H + 0.4, 0.3, '#3a3e46');
    g += `<path d="M0 ${f(H - trayH)} V${f(0.32 * H)} Q0 0 ${f(0.5 * W)} 0 Q${f(W)} 0 ${f(W)} ${f(0.32 * H)} V${f(H - trayH)} Z" fill="${body}" stroke="${edge}" stroke-width=".4"/>`;
    g += circle(0.5 * W, 0.2 * H, Math.min(0.2 * W, 0.08 * H), dark, `stroke="${light}" stroke-width=".5"`);
    g += circle(0.5 * W, 0.2 * H, Math.min(0.1 * W, 0.04 * H), mix(hex, '#000000', 0.55));
    g += rect(0.36 * W, 0.46 * H, 0.28 * W, 0.07 * H, 1, mix(hex, '#000000', 0.55));
    g += rect(0.42 * W, 0.53 * H, 0.16 * W, 0.05 * H, 1, tray);
    if (kind === 'vertuo-milk') g += jug(0.7, 0.4, 0.26, 0.46, 0.68, 0.37, 0.3);
  } else if (kind === 'original' || kind === 'original-milk') {
    const trayH = 0.1 * H;
    g += rect(0, H - trayH, W, trayH, 1.2, tray);
    g += rect(0, 0.13 * H, W, H - 0.13 * H - trayH, Math.min(2.5, W * 0.12), body, `stroke="${edge}" stroke-width=".4"`);
    g += rect(0.1 * W, 0, 0.8 * W, 0.16 * H, 1.6, dark, `stroke="${edge}" stroke-width=".3"`);
    g += rect(0.16 * W, 0.04 * H, 0.68 * W, 0.03 * H, 0.6, light);
    g += circle(0.3 * W, 0.34 * H, Math.max(0.9, 0.07 * W), ink, 'opacity=".75"');
    g += circle(0.7 * W, 0.34 * H, Math.max(0.9, 0.07 * W), ink, 'opacity=".75"');
    g += rect(0.2 * W, 0.5 * H, 0.6 * W, 0.26 * H, 1.2, mix(hex, '#000000', 0.6));
    g += rect(0.44 * W, 0.46 * H, 0.12 * W, 0.08 * H, 0.8, tray);
    if (kind === 'original-milk') g += jug(0.66, 0.34, 0.3, 0.46, 0.64, 0.31, 0.34);
  } else if (kind === 'frother') {
    g += rect(0, 0.9 * H, 0.82 * W, 0.1 * H, 1, tray);
    g += rect(0, 0.2 * H, 0.82 * W, 0.7 * H, 2.5, body, `stroke="${edge}" stroke-width=".4"`);
    g += rect(-0.01 * W, 0.1 * H, 0.84 * W, 0.12 * H, 2, mix(hex, '#000000', 0.5));
    g += `<path d="M${f(0.82 * W)} ${f(0.3 * H)} Q${f(1.1 * W)} ${f(0.3 * H)} ${f(W)} ${f(0.55 * H)} Q${f(W)} ${f(0.78 * H)} ${f(0.82 * W)} ${f(0.78 * H)}" fill="none" stroke="${dark}" stroke-width="${f(Math.max(1.5, 0.07 * W))}"/>`;
    g += rect(0.12 * W, 0.34 * H, 0.1 * W, 0.4 * H, 1, light, 'opacity=".45"');
  } else if (kind === 'warmer') {
    if (appliance.sizeMm.height > 200) g += rect(0.1 * W, 0, 0.8 * W, 0.12 * H, 2, dark, `stroke="${edge}" stroke-width=".3"`);
    g += `<path d="M${f(0.04 * W)} ${f(0.12 * H)} H${f(0.96 * W)} L${f(0.86 * W)} ${f(H)} H${f(0.14 * W)} Z" fill="${body}" stroke="${edge}" stroke-width=".4"/>`;
    g += `<ellipse cx="${f(0.5 * W)}" cy="${f(0.12 * H)}" rx="${f(0.46 * W)}" ry="${f(0.07 * H)}" fill="${mix(hex, '#000000', 0.45)}" stroke="${edge}" stroke-width=".3"/>`;
    g += `<ellipse cx="${f(0.5 * W)}" cy="${f(0.13 * H)}" rx="${f(0.34 * W)}" ry="${f(0.045 * H)}" fill="${mix(hex, '#000000', 0.7)}"/>`;
    g += circle(0.5 * W, 0.62 * H, 0.13 * W, dark, `stroke="${light}" stroke-width=".4"`);
    g += rect(0.485 * W, 0.5 * H, 0.03 * W, 0.08 * H, 0.4, ink);
    g += circle(0.5 * W, 0.84 * H, Math.max(0.6, 0.02 * W), '#34d399');
  } else if (kind === 'steriliser') {
    g += rect(0, 0.6 * H, W, 0.4 * H, 2.5, body, `stroke="${edge}" stroke-width=".4"`);
    g += `<path d="M${f(0.02 * W)} ${f(0.62 * H)} V${f(0.3 * H)} Q${f(0.02 * W)} ${f(0.02 * H)} ${f(0.5 * W)} ${f(0.02 * H)} Q${f(0.98 * W)} ${f(0.02 * H)} ${f(0.98 * W)} ${f(0.3 * H)} V${f(0.62 * H)} Z" fill="${clearFill}" fill-opacity=".5" stroke="${mix('#9fb7c4', '#000000', 0.1)}" stroke-width=".5"/>`;
    for (let i = 0; i < 3; i++) {
      const bx = (0.2 + i * 0.25) * W;
      g += rect(bx, 0.3 * H, 0.14 * W, 0.3 * H, 1.5, '#ffffff', 'opacity=".72"') + rect(bx + 0.045 * W, 0.2 * H, 0.05 * W, 0.1 * H, 1, '#ffffff', 'opacity=".72"');
    }
    g += circle(0.5 * W, 0.8 * H, Math.max(1.2, 0.055 * W), dark, `stroke="${light}" stroke-width=".4"`);
    g += rect(0.2 * W, 0.9 * H, 0.6 * W, 0.03 * H + 0.2, 0.6, ink, 'opacity=".4"');
  } else {
    g += rect(0.06 * W, 0.66 * H, 0.88 * W, 0.34 * H, 3, body, `stroke="${edge}" stroke-width=".4"`);
    g += circle(0.5 * W, 0.83 * H, 0.1 * W, dark, `stroke="${light}" stroke-width=".4"`);
    g += rect(0.485 * W, 0.73 * H, 0.03 * W, 0.07 * H, 0.4, ink);
    g += rect(0.16 * W, 0.12 * H, 0.66 * W, 0.55 * H, 3, clearFill, 'fill-opacity=".55" stroke="#9fb7c4" stroke-width=".5"');
    g += rect(0.19 * W, 0.46 * H, 0.6 * W, 0.2 * H, 2, '#f3b27a', 'opacity=".85"');
    g += rect(0.12 * W, 0.04 * H, 0.74 * W, 0.1 * H, 2, mix(hex, '#000000', 0.15), `stroke="${edge}" stroke-width=".3"`);
    g += circle(0.49 * W, 0.04 * H, 0.05 * W, dark);
    g += `<path d="M${f(0.82 * W)} ${f(0.24 * H)} Q${f(1.04 * W)} ${f(0.24 * H)} ${f(0.98 * W)} ${f(0.42 * H)} Q${f(0.96 * W)} ${f(0.56 * H)} ${f(0.82 * W)} ${f(0.56 * H)}" fill="none" stroke="${dark}" stroke-width="${f(Math.max(1.2, 0.05 * W))}"/>`;
  }

  const gradient = `<defs><linearGradient id="${id}b" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="${light}"/><stop offset=".45" stop-color="${hex}"/><stop offset="1" stop-color="${dark}"/></linearGradient></defs>`;
  const shadow = `<ellipse cx="50" cy="96" rx="${f(Math.min(46, W * 0.6))}" ry="1.6" fill="#000" opacity=".35"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" aria-hidden="true">${gradient}${shadow}<g transform="translate(${f(x0)} ${f(y0)})">${g}</g></svg>`;
}
