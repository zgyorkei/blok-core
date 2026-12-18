/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * BLOK.CLAUDE-ROUTE: the setting "Use Claude Code's sign-in", on unless it was
 * switched off. A plain setting in a plain file of its own (ai-settings.json in
 * the data folder): it is no secret, so it goes nowhere near settings.cjs.
 *
 * AICP.AI-KEYS: the same file keeps what of the own keys' routes is no secret:
 * the order they are asked in after Claude Code's sign-in, and each entry's
 * plain fields (an endpoint, a deployment's name, a preset, a model, Ollama's
 * URL). The keys themselves are in the locked file (keyStore.cjs), never here.
 */

'use strict';

const {mkdirSync, readFileSync, writeFileSync} = require('node:fs');
const path = require('node:path');

const FILE_NAME = 'ai-settings.json';
const DEFAULTS = {useClaudeCode: true};

function readRaw(file) {
  try {
    const data = JSON.parse(readFileSync(file, 'utf8'));
    return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  } catch {
    return {};
  }
}

function writeRaw(file, data) {
  mkdirSync(path.dirname(file), {recursive: true});
  writeFileSync(file, JSON.stringify(data, null, 2));
}

/** The settings in a file: the defaults where it is missing, unreadable, or says nothing of one. */
function readAiSettings(file) {
  const data = readRaw(file);
  return {useClaudeCode: typeof data.useClaudeCode === 'boolean' ? data.useClaudeCode : DEFAULTS.useClaudeCode};
}

/** Changes what the patch names, and nothing else; what is not a setting is left out, the keys' part kept. */
function writeAiSettings(file, patch) {
  const raw = readRaw(file);
  const next = readAiSettings(file);
  if (patch && typeof patch.useClaudeCode === 'boolean') next.useClaudeCode = patch.useClaudeCode;
  writeRaw(file, {...next, ...(raw.keys ? {keys: readKeySettings(file)} : {})});
  return next;
}

const isText = (value) => typeof value === 'string';

/** The own keys' plain part: the order (route ids, as saved) and each entry's plain fields, text only. */
function readKeySettings(file) {
  const keys = readRaw(file).keys;
  const order = Array.isArray(keys?.order) ? keys.order.filter(isText) : null;
  const fields = {};
  if (keys && keys.fields && typeof keys.fields === 'object') {
    for (const [id, values] of Object.entries(keys.fields)) {
      if (!values || typeof values !== 'object' || Array.isArray(values)) continue;
      const kept = Object.fromEntries(Object.entries(values).filter(([, value]) => isText(value) && value));
      if (Object.keys(kept).length) fields[id] = kept;
    }
  }
  return {order, fields};
}

/**
 * Changes the own keys' plain part: `order` replaces the order; `fields` sets an entry's fields, an empty
 * value removing one; `drop` removes an entry's fields altogether.
 *
 * @param {string} file
 * @param {{order?: string[], fields?: {id: string, values: Record<string, string>}, drop?: string}} patch
 */
function writeKeySettings(file, patch) {
  const raw = readRaw(file);
  const keys = readKeySettings(file);
  if (Array.isArray(patch?.order)) keys.order = patch.order.filter(isText);
  if (patch?.fields && isText(patch.fields.id)) {
    const next = {...(keys.fields[patch.fields.id] ?? {})};
    for (const [name, value] of Object.entries(patch.fields.values ?? {})) {
      if (!isText(value)) continue;
      if (value.trim()) next[name] = value.trim();
      else delete next[name];
    }
    if (Object.keys(next).length) keys.fields[patch.fields.id] = next;
    else delete keys.fields[patch.fields.id];
  }
  if (isText(patch?.drop)) delete keys.fields[patch.drop];
  writeRaw(file, {...readAiSettings(file), ...(raw.keys || keys.order || Object.keys(keys.fields).length ? {keys} : {})});
  return keys;
}

module.exports = {readAiSettings, writeAiSettings, readKeySettings, writeKeySettings, FILE_NAME, DEFAULTS};
