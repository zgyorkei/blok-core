/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Sends a room prompt plus the 3D blockout to an image model and returns the
 * picture that comes back.
 *
 * Talks to the Google Generative Language REST endpoint directly rather than
 * through the SDK: the base URL and model are then plain configuration, which
 * makes the call testable against a local stub and lets the model be changed
 * without shipping a new build when the provider renames one.
 *
 * Responses are parsed defensively — any part carrying inline image data will
 * do — and provider errors are passed through verbatim, because "404 model not
 * found" is far more useful to the user than "generation failed".
 */

'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');

const DEFAULT_BASE_URL = 'https://generativelanguage.googleapis.com';
const DEFAULT_MODEL = 'gemini-2.5-flash-image';
const TIMEOUT_MS = 120_000;

/**
 * Product pictures sent with a render, at most: each is a few hundred tokens,
 * and past a handful the model attends to them less, not more.
 */
const MAX_REFERENCES = 8;
const MAX_REFERENCE_BYTES = 8 * 1024 * 1024;
const REFERENCE_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,100}\.(png|jpe?g|webp)$/i;
const REFERENCE_MIME = {'.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp'};

/**
 * The pictures a render asks for, read from the media folder: each a label
 * and a file name. A name that could reach outside the folder, a file that is
 * missing or too large, is left out rather than failing the render.
 *
 * @param {unknown} raw [{label, file}]
 * @param {string} mediaDir
 * @returns {Promise<{label: string, mimeType: string, data: string}[]>}
 */
async function readReferences(raw, mediaDir) {
  const found = [];
  for (const entry of Array.isArray(raw) ? raw.slice(0, MAX_REFERENCES) : []) {
    const file = typeof entry?.file === 'string' ? entry.file : '';
    if (!REFERENCE_NAME.test(file)) continue;
    try {
      const bytes = await fs.readFile(path.join(mediaDir, file));
      if (bytes.length === 0 || bytes.length > MAX_REFERENCE_BYTES) continue;
      found.push({
        label: String(entry.label ?? '').slice(0, 200),
        mimeType: REFERENCE_MIME[path.extname(file).toLowerCase()],
        data: bytes.toString('base64'),
      });
    } catch {
      // Missing: the render goes ahead without it.
    }
  }
  return found;
}

/** Pulls the first inline image out of a generateContent response. */
function findImagePart(payload) {
  const candidates = payload?.candidates;
  if (!Array.isArray(candidates)) return null;

  for (const candidate of candidates) {
    const parts = candidate?.content?.parts;
    if (!Array.isArray(parts)) continue;
    for (const part of parts) {
      const inline = part?.inlineData || part?.inline_data;
      if (inline?.data) {
        return {data: inline.data, mimeType: inline.mimeType || inline.mime_type || 'image/png'};
      }
    }
  }
  return null;
}

/**
 * What the call was billed as: the token counts the response reports, split
 * by kind (text, image) where the provider says. Null when it reports none.
 */
function summarizeUsage(meta) {
  if (!meta || typeof meta !== 'object') return null;
  const byKind = (details) =>
    Object.fromEntries(
      (Array.isArray(details) ? details : [])
        .filter((entry) => entry && typeof entry.modality === 'string')
        .map((entry) => [entry.modality.toLowerCase(), Number(entry.tokenCount) || 0]),
    );
  return {
    input: Number(meta.promptTokenCount) || 0,
    output: Number(meta.candidatesTokenCount) || 0,
    thinking: Number(meta.thoughtsTokenCount) || 0,
    inputByKind: byKind(meta.promptTokensDetails),
    outputByKind: byKind(meta.candidatesTokensDetails),
  };
}

/** Any text the model returned instead of a picture, for the error message. */
function findTextPart(payload) {
  const parts = payload?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return null;
  return parts.map((part) => part?.text).filter(Boolean).join(' ').trim() || null;
}

function describeHttpError(status, body) {
  const message =
    body?.error?.message ||
    (typeof body === 'string' ? body.slice(0, 300) : null) ||
    `HTTP ${status}`;

  if (status === 400 && /API key/i.test(message)) return `The API key was rejected: ${message}`;
  if (status === 403) return `Access denied: ${message}`;
  if (status === 404) {
    return `Model not found: ${message}. Set a different model name in the image settings.`;
  }
  if (status === 429) return `Rate limited or out of quota: ${message}`;
  return `Image provider returned ${status}: ${message}`;
}

/**
 * @param {object} options
 * @param {string} options.apiKey
 * @param {string} options.prompt
 * @param {string|null} [options.referencePng] base64 PNG, no data: prefix
 * @param {{label: string, mimeType: string, data: string}[]} [options.references] product pictures, from readReferences
 * @param {'blockout'|'blender'} [options.base] what referencePng is: the live 3D view's blockout, or a Blender still
 * @param {string|null} [options.sheetPng] base64 PNG of a Blender still's reference sheet, sent after the base
 * @param {string} [options.aspectRatio] the picture's shape, the blockout's, e.g. "16:9"
 * @param {string} [options.model]
 * @param {string} [options.baseUrl]
 * @returns {Promise<{data: string, mimeType: string, model: string, usage: object|null}>} base64 image,
 *   the model that made it, and the tokens the response says it was billed
 */
async function generateImage({apiKey, prompt, referencePng, references = [], base = 'blockout', sheetPng = null, aspectRatio, model, baseUrl}) {
  if (!apiKey) throw new Error('No image-generation API key is set.');
  if (!prompt || !prompt.trim()) throw new Error('The prompt is empty.');

  const resolvedModel = model || DEFAULT_MODEL;
  const resolvedBase = (baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, '');
  const endpoint = `${resolvedBase}/v1beta/models/${encodeURIComponent(resolvedModel)}:generateContent`;

  const parts = [{text: prompt}];
  if (referencePng && base === 'blender') {
    // A Blender still: the real geometry, and already the pieces' materials and the daylight.
    parts.push({
      text:
        'The next image is a 3D render of this exact view, made in Blender from the plan and the actual pieces: the same ' +
        'viewpoint, lens and frame as the photograph to make. Keep its framing and perspective exactly, every wall, window ' +
        'and door where it is, and every object at its place, size and shape. Make it photographic: real textures and light, ' +
        'the simplified pieces made real. Do not add, move, resize or leave out anything.',
    });
    parts.push({inlineData: {mimeType: 'image/png', data: referencePng}});
  } else if (referencePng) {
    // The blockout carries the real geometry; say what it is for, or the
    // model treats it as style inspiration and drifts off the layout.
    parts.push({
      text:
        'The next image is a dimensionally accurate 3D blockout of this exact view: the same viewpoint, lens ' +
        'and frame as the photograph to make. Keep its framing and perspective exactly, every wall, window and ' +
        'door where it is, and every object at its place and size. Replace the plain blocks and simplified models ' +
        'with the real objects they stand for, in realistic materials. Do not add, move, resize or leave out anything.',
    });
    parts.push({inlineData: {mimeType: 'image/png', data: referencePng}});
  }
  if (sheetPng) {
    parts.push({
      text:
        'The next image is the reference sheet the prompt describes: the render again across its top, and under it each piece ' +
        'cut out of it and numbered, with the product photograph beside each one drawn simplified. It is a reference only.',
    });
    parts.push({inlineData: {mimeType: 'image/png', data: sheetPng}});
  }
  if (references.length > 0) {
    // Each picture after its label, so the model can tell which block it is.
    parts.push({
      text:
        `The next ${references.length === 1 ? 'image is a photograph' : `${references.length} images are photographs`} ` +
        'of the actual products in the scene, each cut out of its background. Make each object match its ' +
        "photograph's shape, colour and material, at the place and size the blockout gives it.",
    });
    references.forEach((reference, index) => {
      parts.push({text: `Product photograph ${index + 1}: ${reference.label}.`});
      parts.push({inlineData: {mimeType: reference.mimeType, data: reference.data}});
    });
  }

  const send = async (generationConfig) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    let response;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: {'content-type': 'application/json', 'x-goog-api-key': apiKey},
        body: JSON.stringify({contents: [{role: 'user', parts}], generationConfig}),
        signal: controller.signal,
      });
    } catch (error) {
      clearTimeout(timer);
      if (error.name === 'AbortError') throw new Error('The image request timed out after two minutes.', {cause: error});
      throw new Error(`Could not reach the image provider: ${error.message}`, {cause: error});
    }
    clearTimeout(timer);
    const text = await response.text();
    try {
      return {response, payload: JSON.parse(text)};
    } catch {
      return {response, payload: text};
    }
  };

  // The blockout's shape asked for, so the picture is not reframed; a model
  // that does not take the setting is asked again without it.
  const plain = {responseModalities: ['IMAGE', 'TEXT']};
  let {response, payload} = await send(aspectRatio ? {...plain, imageConfig: {aspectRatio}} : plain);
  if (aspectRatio && response.status === 400 && /image_?config|aspect/i.test(JSON.stringify(payload))) {
    ({response, payload} = await send(plain));
  }

  if (!response.ok) throw new Error(describeHttpError(response.status, payload));

  const image = findImagePart(payload);
  if (!image) {
    const said = findTextPart(payload);
    throw new Error(
      said
        ? `The model replied with text instead of an image: ${said.slice(0, 300)}`
        : 'The model returned no image. It may not support image output — try a different model.',
    );
  }

  return {...image, model: resolvedModel, usage: summarizeUsage(payload?.usageMetadata)};
}

module.exports = {
  generateImage,
  readReferences,
  findImagePart,
  findTextPart,
  describeHttpError,
  summarizeUsage,
  DEFAULT_MODEL,
  DEFAULT_BASE_URL,
};
