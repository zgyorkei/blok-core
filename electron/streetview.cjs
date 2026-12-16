/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Google Street View panoramas, for the scenery around the flat.
 *
 * Everything that touches Google runs here, so the key never reaches the
 * page. Two calls are made:
 *
 * - The Street View Static metadata lookup turns an address into the nearest
 *   outdoor panorama. It is free and does not count against any quota.
 * - The Map Tiles API then delivers that panorama as 512 px tiles. Each tile
 *   is one billable request; a 4096 × 2048 panorama is 32 of them.
 *
 * Google's terms do not allow the imagery to be cached, so the tiles are
 * returned to the page and never written to disk. The renderer keeps them in
 * memory for the session only.
 *
 * Requests go through Electron's network stack rather than Node's, so they
 * follow the system proxy and certificate store like the browser does. They
 * use a session of their own that lives in memory only: the app's default
 * session keeps an HTTP cache on disk, which would hold both the tiles and
 * the request URLs, and with them the key.
 */

'use strict';

const {session: electronSession} = require('electron');

// No "persist:" prefix, so Electron keeps this session's cache in memory.
const PARTITION = 'streetview';

const METADATA_URL = 'https://maps.googleapis.com/maps/api/streetview/metadata';
const TILES_URL = 'https://tile.googleapis.com/v1';
const TILE_SIZE = 512;
// 32 tiles: sharp enough for a backdrop, and a twentieth of what the full
// 16384 px panorama would cost.
const DEFAULT_ZOOM = 3;
const MAX_ZOOM = 4;
const CONCURRENCY = 6;
const TIMEOUT_MS = 30_000;
// Sessions last about two weeks; renew well before that.
const SESSION_LIFETIME_MS = 24 * 60 * 60 * 1000;

let session = null;
// Billable tile requests made since the app started, so the picker can show
// what a session has cost.
let tileRequests = 0;

async function request(url, init = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await electronSession
      .fromPartition(PARTITION, {cache: false})
      .fetch(url, {...init, cache: 'no-store', signal: controller.signal});
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('Google did not answer within 30 seconds.', {cause: error});
    throw new Error(`Could not reach Google: ${error.message}`, {cause: error});
  } finally {
    clearTimeout(timer);
  }
}

/** Turns an error response into a sentence, without echoing the URL (it carries the key). */
async function failure(response, what) {
  let detail = '';
  try {
    const body = await response.json();
    detail = body?.error?.message || body?.error_message || '';
  } catch {
    /* not JSON */
  }
  if (response.status === 403) {
    return new Error(
      `Google refused the ${what} (403). Check that the key allows the Map Tiles API and the ` +
        `Street View Static API${detail ? `: ${detail}` : '.'}`,
    );
  }
  if (response.status === 429) return new Error(`Google's quota for the ${what} is used up for now (429).`);
  return new Error(`The ${what} failed (${response.status})${detail ? `: ${detail}` : '.'}`);
}

/**
 * Finds the outdoor panorama nearest an address. Free: the metadata endpoint
 * is not billed.
 */
async function lookup(key, address) {
  const location = String(address ?? '').trim();
  if (!location) throw new Error('Enter an address first.');
  if (location.length > 300) throw new Error('That address is too long.');

  const url =
    `${METADATA_URL}?location=${encodeURIComponent(location)}` +
    `&source=outdoor&radius=100&key=${encodeURIComponent(key)}`;
  const response = await request(url);
  if (!response.ok) throw await failure(response, 'address lookup');

  const body = await response.json();
  switch (body.status) {
    case 'OK':
      return {
        found: true,
        panoId: body.pano_id,
        lat: body.location?.lat ?? null,
        lng: body.location?.lng ?? null,
        date: body.date ?? null,
        copyright: body.copyright ?? null,
      };
    case 'ZERO_RESULTS':
    case 'NOT_FOUND':
      return {found: false, reason: 'No Street View imagery within 100 m of that address.'};
    case 'REQUEST_DENIED':
      throw new Error(
        `Google refused the lookup${body.error_message ? `: ${body.error_message}` : '.'} ` +
          'Check that the key allows the Street View Static API.',
      );
    case 'OVER_QUERY_LIMIT':
      throw new Error("Google's lookup quota is used up for now.");
    default:
      throw new Error(`The address lookup failed (${body.status}).`);
  }
}

async function sessionToken(key) {
  if (session && session.key === key && Date.now() < session.renewAt) return session.token;

  const response = await request(`${TILES_URL}/createSession?key=${encodeURIComponent(key)}`, {
    method: 'POST',
    headers: {'content-type': 'application/json'},
    body: JSON.stringify({mapType: 'streetview', language: 'en-US', region: 'HU'}),
  });
  if (!response.ok) throw await failure(response, 'Street View session');

  const body = await response.json();
  const expiresAt = Number(body.expiry) * 1000;
  session = {
    key,
    token: body.session,
    renewAt: Math.min(Date.now() + SESSION_LIFETIME_MS, Number.isFinite(expiresAt) ? expiresAt - 60_000 : Infinity),
  };
  return session.token;
}

/** Runs `task` over `items`, at most `limit` at a time. */
async function inParallel(items, limit, task) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await task(items[index]);
    }
  };
  await Promise.all(Array.from({length: Math.min(limit, items.length)}, worker));
  return results;
}

/**
 * Which way the street runs, as a compass bearing. The camera car's heading
 * is close, but the car is not always square to the kerb; the links to the
 * next panoramas along the street are exact. The link nearest the car's
 * heading is taken, in the car's own direction. Without links, the heading.
 */
function streetHeading(heading, links) {
  let best = null;
  let bestOff = Infinity;
  for (const link of Array.isArray(links) ? links : []) {
    const bearing = Number(link?.heading);
    if (!Number.isFinite(bearing)) continue;
    // Either way along the street will do; compare as a line, not a direction.
    for (const candidate of [bearing, bearing + 180]) {
      const off = Math.abs(((candidate - heading + 540) % 360) - 180);
      if (off < bestOff) {
        bestOff = off;
        best = ((candidate % 360) + 360) % 360;
      }
    }
  }
  // A link far off the car's heading is a side street, not this one.
  return best !== null && bestOff <= 30 ? best : heading;
}

/**
 * Downloads a panorama as tiles. Returns the tile images and what the page
 * needs to place and credit them; nothing is kept here afterwards.
 */
async function panorama(key, panoId, zoom = DEFAULT_ZOOM) {
  const id = String(panoId ?? '');
  if (!/^[\w-]{1,200}$/.test(id)) throw new Error('That is not a Street View panorama id.');
  const z = Math.max(0, Math.min(MAX_ZOOM, Math.round(Number(zoom) || DEFAULT_ZOOM)));

  const token = await sessionToken(key);
  const query = `session=${encodeURIComponent(token)}&key=${encodeURIComponent(key)}&panoId=${encodeURIComponent(id)}`;

  const metaResponse = await request(`${TILES_URL}/streetview/metadata?${query}`);
  if (!metaResponse.ok) throw await failure(metaResponse, 'panorama details');
  const meta = await metaResponse.json();

  // The full image is imageWidth wide at the top zoom level (5); every level
  // below halves it.
  const fullWidth = Number(meta.imageWidth) || 16384;
  const fullHeight = Number(meta.imageHeight) || 8192;
  const scale = 2 ** (5 - z);
  const width = Math.round(fullWidth / scale);
  const height = Math.round(fullHeight / scale);
  const cols = Math.ceil(width / TILE_SIZE);
  const rows = Math.ceil(height / TILE_SIZE);

  const positions = [];
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) positions.push({x, y});

  const tiles = await inParallel(positions, CONCURRENCY, async ({x, y}) => {
    tileRequests++;
    const response = await request(`${TILES_URL}/streetview/tiles/${z}/${x}/${y}?${query}`);
    if (!response.ok) throw await failure(response, 'panorama download');
    return {
      x,
      y,
      mimeType: response.headers.get('content-type') || 'image/jpeg',
      data: new Uint8Array(await response.arrayBuffer()),
    };
  });

  const heading = Number(meta.heading) || 0;
  return {
    panoId: id,
    width,
    height,
    tileSize: TILE_SIZE,
    // Compass bearing of the panorama's centre column.
    heading,
    streetHeading: streetHeading(heading, meta.links),
    date: meta.date ?? null,
    copyright: meta.copyright ?? null,
    tiles,
  };
}

function usage() {
  return {tileRequests};
}

module.exports = {lookup, panorama, usage};
