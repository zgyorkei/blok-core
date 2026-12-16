/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * BLOK.CLAUDE-ROUTE: the setting "Use Claude Code's sign-in", on unless it was
 * switched off. A plain setting in a plain file of its own (ai-settings.json in
 * the data folder): it is no secret, so it goes nowhere near settings.cjs,
 * which reads the keys from the environment, and reading it loads nothing of
 * that.
 */

'use strict';

const {mkdirSync, readFileSync, writeFileSync} = require('node:fs');
const path = require('node:path');

const FILE_NAME = 'ai-settings.json';
const DEFAULTS = {useClaudeCode: true};

/** The settings in a file: the defaults where it is missing, unreadable, or says nothing of one. */
function readAiSettings(file) {
  let data;
  try {
    data = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    data = null;
  }
  return {useClaudeCode: data && typeof data.useClaudeCode === 'boolean' ? data.useClaudeCode : DEFAULTS.useClaudeCode};
}

/** Changes what the patch names, and nothing else; what is not a setting is left out. */
function writeAiSettings(file, patch) {
  const next = readAiSettings(file);
  if (patch && typeof patch.useClaudeCode === 'boolean') next.useClaudeCode = patch.useClaudeCode;
  mkdirSync(path.dirname(file), {recursive: true});
  writeFileSync(file, JSON.stringify(next, null, 2));
  return next;
}

module.exports = {readAiSettings, writeAiSettings, FILE_NAME, DEFAULTS};
