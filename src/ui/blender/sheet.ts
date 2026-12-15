/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * A reference sheet for a render (and to copy or save with its prompt): the
 * whole view as Blender rendered it, and under it every piece in it, cut out
 * of that same picture as the camera sees it, each numbered as the prompt
 * numbers it. Blender's index picture says which pixels are which piece
 * (render.py, its objects' pass index as a grey level). A piece whose model was
 * made from its photo, a simplified one, has the photo beside its cut-out, for
 * its look; one hidden behind others, too little of it showing, is left off.
 */

export interface SheetPiece {
  number: number;
  /** What it is, as the prompt says it, shortened under its tile. */
  label: string;
  /** Its product photo, where its model is one made from that photo. */
  photoUrl?: string | null;
}

/** Fewer pixels than this of a piece showing, and it is left off the sheet. */
const LEAST = 120;
const TILE = 224;
const GAP = 8;
const PADDING = 16;

function load(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`The picture ${url.split('/').pop()} could not be loaded.`));
    image.src = url;
  });
}

function pixels(image: HTMLImageElement): ImageData {
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext('2d', {willReadFrequently: true})!;
  context.drawImage(image, 0, 0);
  return context.getImageData(0, 0, canvas.width, canvas.height);
}

/** Each piece's pixels in the index picture: its bounding box and mask, by number. */
export function piecesIn(index: ImageData, numbers: number[]): Map<number, {x0: number; y0: number; x1: number; y1: number; count: number; mask: Uint8Array}> {
  const wanted = new Set(numbers);
  const found = new Map<number, {x0: number; y0: number; x1: number; y1: number; count: number; mask: Uint8Array}>();
  const {width, height, data} = index;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const n = data[(y * width + x) * 4];
      if (!n || !wanted.has(n)) continue;
      let piece = found.get(n);
      if (!piece) {
        piece = {x0: x, y0: y, x1: x, y1: y, count: 0, mask: new Uint8Array(width * height)};
        found.set(n, piece);
      }
      piece.mask[y * width + x] = 1;
      piece.count += 1;
      if (x < piece.x0) piece.x0 = x;
      if (x > piece.x1) piece.x1 = x;
      if (y < piece.y0) piece.y0 = y;
      if (y > piece.y1) piece.y1 = y;
    }
  }
  return found;
}

/** The sheet, as a PNG data URL: the view across the top, the numbered pieces in rows under it. */
export async function referenceSheet(fullUrl: string, indexUrl: string, pieces: SheetPiece[]): Promise<string> {
  const [full, index] = await Promise.all([load(fullUrl), load(indexUrl)]);
  const view = pixels(full);
  const found = piecesIn(pixels(index), pieces.map((piece) => piece.number));
  const shown = pieces.filter((piece) => (found.get(piece.number)?.count ?? 0) >= LEAST);
  const photos = new Map<number, HTMLImageElement>();
  await Promise.all(
    shown.filter((piece) => piece.photoUrl).map(async (piece) => {
      try {
        photos.set(piece.number, await load(piece.photoUrl!));
      } catch {
        // No photo, only the cut-out.
      }
    }),
  );

  const width = full.naturalWidth;
  const perRow = Math.max(1, Math.floor((width - 2 * PADDING + GAP) / (TILE + GAP)));
  const rows = Math.ceil(shown.length / perRow);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = full.naturalHeight + (rows ? PADDING + rows * (TILE + 34 + GAP) + PADDING : 0);
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#f4f4f2';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(full, 0, 0);

  shown.forEach((piece, i) => {
    const area = found.get(piece.number)!;
    const x = PADDING + (i % perRow) * (TILE + GAP);
    const y = full.naturalHeight + PADDING + Math.floor(i / perRow) * (TILE + 34 + GAP);
    context.fillStyle = '#ffffff';
    context.fillRect(x, y, TILE, TILE);
    // The piece alone: its own pixels of the view, the rest left clear.
    const w = area.x1 - area.x0 + 1;
    const h = area.y1 - area.y0 + 1;
    const cut = new ImageData(w, h);
    for (let row = 0; row < h; row++) {
      for (let col = 0; col < w; col++) {
        const at = (area.y0 + row) * view.width + area.x0 + col;
        if (!area.mask[at]) continue;
        const to = (row * w + col) * 4;
        cut.data.set(view.data.subarray(at * 4, at * 4 + 4), to);
      }
    }
    const piece_ = document.createElement('canvas');
    piece_.width = w;
    piece_.height = h;
    piece_.getContext('2d')!.putImageData(cut, 0, 0);
    const photo = photos.get(piece.number);
    const room = photo ? TILE * 0.68 : TILE - 12;
    const scale = Math.min(room / w, (TILE - 12) / h);
    context.drawImage(piece_, x + 6 + (room - w * scale) / 2, y + 6 + (TILE - 12 - h * scale) / 2, w * scale, h * scale);
    if (photo) {
      const side = TILE * 0.3;
      const s = Math.min(side / photo.naturalWidth, side / photo.naturalHeight);
      context.drawImage(photo, x + TILE - side - 4 + (side - photo.naturalWidth * s) / 2, y + 4, photo.naturalWidth * s, photo.naturalHeight * s);
    }
    context.fillStyle = '#7c3aed';
    context.fillRect(x, y, 34, 26);
    context.fillStyle = '#ffffff';
    context.font = 'bold 17px Segoe UI, Arial, sans-serif';
    context.fillText(String(piece.number), x + 8, y + 19);
    context.fillStyle = '#222222';
    context.font = '13px Segoe UI, Arial, sans-serif';
    const label = piece.label.length > 34 ? `${piece.label.slice(0, 33)}…` : piece.label;
    context.fillText(label, x + 2, y + TILE + 18);
  });
  return canvas.toDataURL('image/png');
}
