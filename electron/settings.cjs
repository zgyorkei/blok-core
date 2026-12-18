/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Small settings store in the app's userData directory: the image model, a custom endpoint, and where the Google
 * Drive client file the viewer is published with lies (viewer/google.cjs).
 *
 * No key is kept here. The Gemini key comes from the GEMINI_API_KEY environment variable and the Google Maps
 * Platform key for Street View from GOOGLE_MAPS_API_KEY, both set in the user's environment before the app starts,
 * or (AICP.AI-KEYS) from the app's own variables and its locked keys' file once it is unlocked (ai/keys.cjs, through
 * ai/appAi.cjs): a variable still wins. This file encrypts and decrypts nothing, and no OS credential store is asked.
 *
 * Keys and sign-ins an earlier version saved in this file, encrypted or in the clear, are never read: they are
 * dropped from it the next time it is saved.
 */

'use strict';

const {app} = require('electron');
const {readFileSync, writeFileSync, mkdirSync} = require('node:fs');
const path = require('node:path');

const FILE = () => path.join(app.getPath('userData'), 'settings.json');

/** The environment variables the keys come from; the screens name them. */
const GEMINI_KEY_VARIABLE = 'GEMINI_API_KEY';
const STREET_VIEW_KEY_VARIABLE = 'GOOGLE_MAPS_API_KEY';

/** What earlier versions kept keys and sign-ins under, each with an Encrypted or a Plain suffix. */
const OLD_SECRETS = ['apiKey', 'streetViewKey', 'googleDriveClient', 'googleDriveRefresh'];
const isOldSecret = (field) => OLD_SECRETS.some((name) => field === `${name}Encrypted` || field === `${name}Plain`);

function readRaw() {
  try {
    return JSON.parse(readFileSync(FILE(), 'utf8'));
  } catch {
    return {};
  }
}

/** Saves the settings, leaving out any key an earlier version kept in the file. */
function writeRaw(data) {
  const kept = Object.fromEntries(Object.entries(data).filter(([field]) => !isOldSecret(field)));
  mkdirSync(path.dirname(FILE()), {recursive: true});
  writeFileSync(FILE(), JSON.stringify(kept, null, 2), {mode: 0o600});
}

/** The own keys (ai/keys.cjs): the variables first, then the locked file while it is open. Loaded when first asked. */
const ownKeys = () => require('./ai/appAi.cjs').keys();

/** The Gemini key: for the shops' recipes, the item designer, and the images. Null while it is only in the locked file, locked. */
const getApiKey = () => ownKeys().valueNow('gemini', 'apiKey');

/** The key images are made with: the same Gemini key. */
const getImageKey = getApiKey;

/** The Google Maps Platform key, for Street View. Null while it is only in the locked file, locked. */
const getStreetViewKey = () => ownKeys().valueNow('street-view', 'apiKey');

function getStreetViewConfig() {
  return {hasKey: Boolean(getStreetViewKey()), keyVariable: STREET_VIEW_KEY_VARIABLE};
}

function getConfig() {
  const data = readRaw();
  return {
    hasKey: Boolean(getApiKey()),
    keyVariable: GEMINI_KEY_VARIABLE,
    model: data.model || null,
    baseUrl: data.baseUrl || null,
  };
}

function setConfig({model, baseUrl}) {
  const data = readRaw();
  if (model !== undefined) {
    if (model) data.model = model;
    else delete data.model;
  }
  if (baseUrl !== undefined) {
    if (baseUrl) data.baseUrl = baseUrl;
    else delete data.baseUrl;
  }
  writeRaw(data);
}

/** The Google Drive desktop client file the user chose: only where it lies, read again when it is needed. */
function getDriveClientFile() {
  const file = readRaw().googleDriveClientFile;
  return typeof file === 'string' && file ? file : null;
}

function setDriveClientFile(file) {
  const data = readRaw();
  if (file) data.googleDriveClientFile = file;
  else delete data.googleDriveClientFile;
  writeRaw(data);
}

module.exports = {
  GEMINI_KEY_VARIABLE,
  STREET_VIEW_KEY_VARIABLE,
  getApiKey,
  getImageKey,
  getConfig,
  setConfig,
  getStreetViewKey,
  getStreetViewConfig,
  getDriveClientFile,
  setDriveClientFile,
};
