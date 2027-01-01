/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Reads the product photos of a project's items, in the background, one at a
 * time: whether each is a clean product shot, its main colours, and its
 * cut-out, saved beside the photo in the media folder. What is read goes on
 * every item showing that photo, and is read again when the photo changes or
 * the reading improves (APPEARANCE_VERSION).
 *
 * Where the items bridge has saveMedia: the desktop app, and a browser whose
 * web bridge passes it on (BLOK.CORE.WEB-ITEMS-PASS). The page can read the
 * photos' pixels because they are served from the same origin: the desktop
 * app's media folder, or the collector service's media route that also serves
 * the page. A page on another origin than its service (the hosted page and
 * desktop-kit's local service) asks for the photo with CORS (crossOriginFor),
 * which the service answers; where it does not, the canvas is tainted: the
 * read fails, is skipped for the session, and the views keep the name's
 * colour, as without a bridge.
 */

import {useEffect, useMemo, useRef} from 'react';
import {analysePhoto, APPEARANCE_VERSION, PhotoAnalysis} from '../../data/productImage';
import {Item, ItemAppearance} from '../../types/items';
import {UseItemsResult} from './useItems';
import {itemsBridge} from '../../app/itemsBridge';
import {crossOriginFor} from '../crossOriginFor';

/** Photos are read at most this big on their longer side: plenty for a mask and the colours. */
const MAX_SIDE = 800;
/** Room left round a cut-out, as a share of its size, so its edge is not clipped. */
const MARGIN = 0.02;

/** The photos that need reading: not yet read, read from another photo, or by an older reading. */
export function photosToRead(items: Item[]): string[] {
  const files = new Set<string>();
  for (const item of items) {
    if (!item.imageFile) continue;
    const appearance = item.appearance;
    if (!appearance || appearance.source !== item.imageFile || appearance.version < APPEARANCE_VERSION) {
      files.add(item.imageFile);
    }
  }
  return [...files].sort();
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    // Its pixels are read back: a service on another origin (the hosted page and the local service) must allow it by CORS, or the canvas is tainted. Set before src; never assigned undefined, which would make it 'undefined', read as anonymous.
    const crossOrigin = crossOriginFor(url);
    if (crossOrigin) image.crossOrigin = crossOrigin;
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('The photo could not be loaded.'));
    image.src = url;
  });
}

/**
 * The cut-out as a PNG: the product's box, a little margin round it, and the
 * product's own pixels with everything else transparent. Pixels on the
 * outline are half see-through, which keeps the edge from looking cut with
 * scissors.
 */
async function cutoutPng(pixels: ImageData, found: PhotoAnalysis): Promise<Uint8Array> {
  const {mask, box} = found;
  if (!mask || !box) throw new Error('Nothing to cut out.');
  const {width} = pixels;
  const margin = Math.round(Math.max(box.width, box.height) * MARGIN);
  const x0 = Math.max(0, box.x - margin);
  const y0 = Math.max(0, box.y - margin);
  const x1 = Math.min(width, box.x + box.width + margin);
  const y1 = Math.min(pixels.height, box.y + box.height + margin);
  const out = new ImageData(x1 - x0, y1 - y0);
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const p = y * width + x;
      if (!mask[p]) continue;
      const edge =
        (x > 0 && !mask[p - 1]) || (x < width - 1 && !mask[p + 1]) || (y > 0 && !mask[p - width]) || (y < pixels.height - 1 && !mask[p + width]);
      const from = p * 4;
      const to = ((y - y0) * out.width + (x - x0)) * 4;
      out.data[to] = pixels.data[from];
      out.data[to + 1] = pixels.data[from + 1];
      out.data[to + 2] = pixels.data[from + 2];
      // A photo already cut out keeps its own soft edge.
      out.data[to + 3] = Math.min(pixels.data[from + 3], edge ? 160 : 255);
    }
  }
  const canvas = document.createElement('canvas');
  canvas.width = out.width;
  canvas.height = out.height;
  canvas.getContext('2d')!.putImageData(out, 0, 0);
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((made) => (made ? resolve(made) : reject(new Error('The cut-out could not be made.'))), 'image/png'),
  );
  return new Uint8Array(await blob.arrayBuffer());
}

/** Reads one photo from the media folder and saves its cut-out beside it. */
export async function readPhoto(
  file: string,
  bridge: {mediaUrl: (file: string) => string; saveMedia: (file: string, data: Uint8Array) => Promise<{file: string}>},
): Promise<ItemAppearance> {
  const image = await loadImage(bridge.mediaUrl(file));
  const scale = Math.min(1, MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
  const width = Math.max(1, Math.round(image.naturalWidth * scale));
  const height = Math.max(1, Math.round(image.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', {willReadFrequently: true})!;
  context.drawImage(image, 0, 0, width, height);
  const pixels = context.getImageData(0, 0, width, height);

  const found = analysePhoto({width, height, data: pixels.data});
  let cutoutFile: string | null = null;
  if (found.kind === 'cutout') {
    const name = `${file.replace(/\.[^.]+$/, '')}-cutout.png`;
    cutoutFile = (await bridge.saveMedia(name, await cutoutPng(pixels, found))).file;
  }
  return {
    source: file,
    version: APPEARANCE_VERSION,
    kind: found.kind,
    cutoutFile,
    aspect: found.box ? Number((found.box.width / found.box.height).toFixed(3)) : null,
    colours: found.colours,
  };
}

/** Lets the page breathe between photos. */
const breathe = () => new Promise((resolve) => setTimeout(resolve, 50));

export function useProductAppearance(items: Item[], applyToPhoto: UseItemsResult['applyToPhoto']): void {
  const pending = useMemo(() => photosToRead(items), [items]);
  const key = pending.join('|');
  // Photos that failed this session: one that will not load is not tried on every render.
  const failed = useRef(new Set<string>());
  const apply = useRef(applyToPhoto);
  apply.current = applyToPhoto;

  useEffect(() => {
    // A cut-out is kept in the media folder: by a bridge that has saveMedia (the desktop app's, or a web bridge that passes it on).
    const bridge = itemsBridge();
    const saveMedia = bridge?.saveMedia;
    if (!bridge || !saveMedia) return undefined;
    const files = key ? key.split('|').filter((file) => !failed.current.has(file)) : [];
    if (files.length === 0) return undefined;

    // Each reading applied changes the list, which starts this again with
    // the rest; a run cut short leaves its photo to the next.
    let cancelled = false;
    void (async () => {
      for (const file of files) {
        if (cancelled) return;
        try {
          const appearance = await readPhoto(file, {mediaUrl: bridge.mediaUrl, saveMedia});
          if (cancelled) return;
          apply.current(file, {appearance});
        } catch {
          // Left unread: the views fall back to the name's colour, as before.
          failed.current.add(file);
        }
        await breathe();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [key]);
}
