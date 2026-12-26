/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Street View panoramas for the 3D views, held in memory for the session.
 *
 * Google's terms do not allow the imagery to be stored, so nothing here goes
 * to disk or to the project: a panorama is downloaded when a view first needs
 * it and forgotten when the app closes. Every view asking for the same
 * address shares one download, which matters because each costs 32 billable
 * tile requests.
 */

import {StreetViewLookup} from '../../types/items';
import {streetViewBridge} from '../../app/streetViewBridge';

/** What a view is told where there is no Street View bridge: not the desktop app's, nor a browser's web bridge. */
const NO_BRIDGE = 'Street View is only available in the desktop app, or in the browser app with its local service running.';

export interface StreetViewPanorama {
  panoId: string;
  /** The equirectangular panorama, assembled from its tiles. */
  canvas: HTMLCanvasElement;
  /** Compass bearing of the panorama's centre column. */
  heading: number;
  /** Compass bearing the street runs along. */
  streetHeading: number;
  date: string | null;
  copyright: string | null;
}

const lookups = new Map<string, Promise<StreetViewLookup>>();
const panoramas = new Map<string, Promise<StreetViewPanorama>>();

/** The same address however it was typed. */
const addressKey = (address: string) => address.trim().replace(/\s+/g, ' ').toLowerCase();

/** A failure is not remembered, so the next attempt tries again. */
function remember<T>(cache: Map<string, Promise<T>>, key: string, make: () => Promise<T>): Promise<T> {
  const known = cache.get(key);
  if (known) return known;
  const pending = make();
  cache.set(key, pending);
  pending.catch(() => {
    if (cache.get(key) === pending) cache.delete(key);
  });
  return pending;
}

/** Finds the panorama nearest an address. Free, but still only asked once. */
export function lookUpAddress(address: string): Promise<StreetViewLookup> {
  const bridge = streetViewBridge();
  if (!bridge) return Promise.reject(new Error(NO_BRIDGE));
  return remember(lookups, addressKey(address), () => bridge.lookup(address.trim()));
}

async function assemble(panoId: string): Promise<StreetViewPanorama> {
  const bridge = streetViewBridge();
  if (!bridge) throw new Error(NO_BRIDGE);

  const result = await bridge.panorama(panoId);
  const canvas = document.createElement('canvas');
  canvas.width = result.width;
  canvas.height = result.height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not draw the panorama.');

  await Promise.all(
    result.tiles.map(async (tile) => {
      const bitmap = await createImageBitmap(new Blob([tile.data], {type: tile.mimeType}));
      // Edge tiles may run past the image; the canvas clips them.
      context.drawImage(bitmap, tile.x * result.tileSize, tile.y * result.tileSize);
      bitmap.close();
    }),
  );

  return {
    panoId: result.panoId,
    canvas,
    heading: result.heading,
    streetHeading: Number.isFinite(result.streetHeading) ? result.streetHeading : result.heading,
    date: result.date,
    copyright: result.copyright,
  };
}

/** Downloads a panorama, once per session. */
export function loadPanorama(panoId: string): Promise<StreetViewPanorama> {
  return remember(panoramas, panoId, () => assemble(panoId));
}

/**
 * "Google Maps · Photo by: Google · September 2025": the credit the terms ask
 * for, with the panorama's own copyright line as Google words it.
 */
export function streetViewCredit(panorama: Pick<StreetViewPanorama, 'copyright' | 'date'>): string {
  const parts = ['Google Maps'];
  if (panorama.copyright) parts.push(panorama.copyright);
  if (panorama.date) parts.push(captureDate(panorama.date));
  return parts.join(' · ');
}

/** "2025-09" as "September 2025". */
export function captureDate(date: string): string {
  const match = /^(\d{4})-(\d{2})/.exec(date);
  if (!match) return date;
  const month = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1));
  return month.toLocaleDateString('en-GB', {month: 'long', year: 'numeric', timeZone: 'UTC'});
}
