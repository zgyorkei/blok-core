/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * 3D models a product page publishes of its product, in the main process.
 *
 * Some shops show a product in 3D on its page, and say so in the page's
 * structured data: a schema.org 3DModel, listing its files. IKEA's pages do,
 * for their 3D viewer, in several sizes. Such a model is the maker's own, so
 * it has what a reconstruction from one photo cannot: every cube of a shelf
 * unit, the doors of a sideboard's cabinets. The page is read through the
 * item collector's browser (scraper/browser.cjs), as when the piece was
 * added, and the model kept in the media folder beside the product photo, as
 * the photo is, for the piece's own 3D views.
 *
 * Of the files listed, a binary glTF (GLB) is taken: the finest within a
 * budget, judged by its size, as a maker lists the same model at several
 * levels of detail. One compressed with Draco is unpacked here, as the page
 * cannot run the decoder under its content security policy, so the views load
 * a plain GLB as they load any model.
 */

'use strict';

const {net} = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');

/** What the page may name as the photo a model is kept beside: a file the app put in the media folder. */
const PHOTO_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,100}\.(?:jpe?g|png|webp|avif|gif|img)$/i;
/**
 * How large a model is taken, uncompressed: a maker's finest is often more
 * than a room's views need. A Draco-compressed file counts DRACO_RATIO times
 * its size, about what it unpacks to.
 */
const BUDGET = 4 * 1024 * 1024;
const DRACO_RATIO = 3;
/** The largest file fetched, and the largest a model may be once unpacked, whatever its size was said to be. */
const MAX_DOWNLOAD = 4 * 1024 * 1024;
const MAX_UNPACKED = 8 * 1024 * 1024;
/** Files whose size is asked at once, and at most. */
const SIZE_CONCURRENCY = 4;
const MAX_CANDIDATES = 16;
const ATTEMPTS = 3;
const TIMEOUT_MS = 60_000;
const DRACO = 'KHR_draco_mesh_compression';
/** Extensions three.js only reads with a decoder the views do not load: a model needing one is passed over. */
const UNREADABLE = new Set(['EXT_meshopt_compression', 'KHR_texture_basisu']);

/** The 3D model files a page's structured data lists, in its order: GLBs only. */
function modelUrls(blocks) {
  const found = [];
  const add = (value, format) => {
    if (typeof value !== 'string') return;
    let url;
    try {
      url = new URL(value);
    } catch {
      return;
    }
    if (url.protocol !== 'https:') return;
    const binary = typeof format === 'string' ? /gltf-binary/i.test(format) : /\.glb$/i.test(url.pathname);
    if (binary && !found.includes(url.href)) found.push(url.href);
  };
  const visit = (node, depth) => {
    if (!node || typeof node !== 'object' || depth > 8) return;
    if (Array.isArray(node)) {
      for (const child of node) visit(child, depth + 1);
      return;
    }
    const types = [].concat(node['@type'] ?? []).map(String);
    if (types.some((type) => /3DModel$/i.test(type))) {
      for (const media of [].concat(node.encoding ?? [])) {
        if (media && typeof media === 'object') add(media.contentUrl ?? media.url, media.encodingFormat);
      }
      add(node.contentUrl, node.encodingFormat);
    }
    for (const value of Object.values(node)) {
      if (value && typeof value === 'object') visit(value, depth + 1);
    }
  };
  for (const block of blocks) {
    try {
      visit(JSON.parse(block), 0);
    } catch {
      // A block that is not JSON says nothing of models.
    }
  }
  return found;
}

/** A file's size as its server says, or null when it does not. */
async function sizeOf(url) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const response = await net.fetch(url, {method: 'HEAD'});
      if (!response.ok) return null;
      const size = Number(response.headers.get('content-length'));
      return size > 0 ? size : null;
    } catch {
      // Asked once more, then taken as unknown.
    }
  }
  return null;
}

/**
 * The files in the order to try them: those within the budget, the finest
 * first; then those whose size is not known, uncompressed first, as listed.
 */
async function ranked(urls) {
  const list = urls.slice(0, MAX_CANDIDATES).map((url) => ({url, draco: /draco/i.test(url), size: null}));
  for (let start = 0; start < list.length; start += SIZE_CONCURRENCY) {
    await Promise.all(list.slice(start, start + SIZE_CONCURRENCY).map(async (entry) => (entry.size = await sizeOf(entry.url))));
  }
  const worth = (entry) => entry.size * (entry.draco ? DRACO_RATIO : 1);
  const fits = list.filter((entry) => entry.size !== null && worth(entry) <= BUDGET).sort((a, b) => worth(b) - worth(a));
  const unknown = list.filter((entry) => entry.size === null).sort((a, b) => a.draco - b.draco);
  return [...fits, ...unknown].map((entry) => entry.url);
}

class TooBig extends Error {}

/** A file's bytes, given up on past MAX_DOWNLOAD. */
async function download(url) {
  let failure;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
    try {
      const response = await net.fetch(url, {signal: abort.signal});
      if (!response.ok) throw Object.assign(new Error(`the server answered ${response.status}`), {final: response.status < 500});
      const declared = Number(response.headers.get('content-length'));
      if (declared > MAX_DOWNLOAD) {
        abort.abort();
        throw new TooBig();
      }
      const chunks = [];
      let size = 0;
      const reader = response.body.getReader();
      for (;;) {
        const {done, value} = await reader.read();
        if (done) break;
        size += value.length;
        if (size > MAX_DOWNLOAD) {
          abort.abort();
          throw new TooBig();
        }
        chunks.push(value);
      }
      return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)));
    } catch (error) {
      if (error instanceof TooBig || error.final) throw error;
      failure = error;
    } finally {
      clearTimeout(timer);
    }
  }
  throw failure;
}

/** A GLB's JSON chunk, or null when the bytes are not a GLB. */
function glbJson(bytes) {
  if (bytes.length < 20 || bytes.readUInt32LE(0) !== 0x46546c67 || bytes.readUInt32LE(4) !== 2) return null;
  const length = bytes.readUInt32LE(12);
  if (bytes.readUInt32LE(16) !== 0x4e4f534a || 20 + length > bytes.length) return null;
  try {
    return JSON.parse(bytes.subarray(20, 20 + length).toString('utf8'));
  } catch {
    return null;
  }
}

let io = null;
/** glTF-Transform with every extension it knows and Draco's decoder, made once. Its packages are ES modules. */
async function gltfIo() {
  if (!io) {
    const {NodeIO} = await import('@gltf-transform/core');
    const {ALL_EXTENSIONS} = await import('@gltf-transform/extensions');
    // The decoder alone: the package's own entry loads its encoder too, which the app does not ship.
    const createDecoderModule = require('draco3dgltf/draco_decoder_gltf_nodejs.js');
    io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'draco3d.decoder': await createDecoderModule()});
  }
  return io;
}

/** The GLB as the views can load it: unpacked if Draco-compressed; null if it needs a decoder they lack. */
async function readable(bytes) {
  let json = glbJson(bytes);
  if (!json) throw new Error('the file is not a GLB');
  if ((json.extensionsUsed ?? []).includes(DRACO)) {
    const gltf = await gltfIo();
    const document = await gltf.readBinary(bytes);
    for (const extension of document.getRoot().listExtensionsUsed()) {
      if (extension.extensionName === DRACO) extension.dispose();
    }
    bytes = Buffer.from(await gltf.writeBinary(document));
    json = glbJson(bytes);
  }
  if ((json?.extensionsRequired ?? []).some((name) => UNREADABLE.has(name))) return null;
  if (bytes.length > MAX_UNPACKED) throw new TooBig();
  return bytes;
}

/** Who published it, as people name a shop: its host, without the www. */
function publisherOf(pageUrl) {
  return new URL(pageUrl).hostname.replace(/^www\./, '').slice(0, 40);
}

/**
 * The model the product page at `url` publishes, kept in the media folder
 * beside `photo` as "<photo>-product-<time>.glb". Resolves with {found: false}
 * when the page lists none the views can show; rejects when the page or every
 * file listed could not be fetched.
 */
async function fromProductPage({url, photo, mediaDir, userDataDir}) {
  const page = new URL(String(url ?? ''));
  if (page.protocol !== 'https:' && page.protocol !== 'http:') throw new Error('The piece has no product page to look at.');
  const name = String(photo ?? '');
  if (!PHOTO_NAME.test(name)) throw new Error('That is not a photo the app keeps.');

  const {withPage} = require('./scraper/browser.cjs');
  const blocks = await withPage(
    page.href,
    (tab) => tab.$$eval('script[type="application/ld+json"]', (scripts) => scripts.map((script) => script.textContent ?? '')),
    {userDataDir},
  );
  const listed = modelUrls(blocks);
  if (!listed.length) return {found: false};
  const candidates = await ranked(listed);

  let failure = null;
  for (const candidate of candidates) {
    try {
      const bytes = await readable(await download(candidate));
      if (!bytes) continue;
      // A name of its own each time, as a made model has: the old file stays for other projects.
      const file = `${name.replace(/\.[^.]+$/, '')}-product-${Date.now().toString(36)}.glb`;
      await fs.mkdir(mediaDir, {recursive: true});
      const temporary = path.join(mediaDir, `${file}.tmp`);
      await fs.writeFile(temporary, bytes);
      await fs.rename(temporary, path.join(mediaDir, file));
      return {found: true, file, publisher: publisherOf(page.href), url: candidate, bytes: bytes.length};
    } catch (error) {
      if (!(error instanceof TooBig)) failure = error;
    }
  }
  if (failure) throw new Error(`The product page's 3D model could not be fetched: ${failure.message}`);
  return {found: false};
}

module.exports = {fromProductPage, modelUrls};
