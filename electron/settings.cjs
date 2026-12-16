/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Small settings store in the app's userData directory: the image model, a custom endpoint, and where the Google
 * Drive client file the viewer is published with lies (viewer/google.cjs).
 *
 * No key is kept here. The Gemini key comes from the GEMINI_API_KEY environment variable and the Google Maps
 * Platform key for Street View from GOOGLE_MAPS_API_KEY, both set in the user's environment before the app starts.
 * Nothing is encrypted or decrypted, and no OS credential store is asked.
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

function fromEnvironment(variable) {
  const value = process.env[variable];
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/** The Gemini key: for the shops' recipes, the item designer, and the images. */
const getApiKey = () => fromEnvironment(GEMINI_KEY_VARIABLE);

/** The key images are made with: the same Gemini key. */
const getImageKey = getApiKey;

/** The Google Maps Platform key, for Street View. */
const getStreetViewKey = () => fromEnvironment(STREET_VIEW_KEY_VARIABLE);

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
