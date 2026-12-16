/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * BLOK.CLAUDE-ROUTE: the app's own AI routes, put together in the main
 * process: Claude Code's sign-in (claudeCode.cjs), the setting that allows it
 * (aiSettings.cjs, ai-settings.json in the data folder) and the AI log
 * (aiLog.cjs, logs\ai.log there). The parts know nothing of Electron; this
 * says where the data folder is. It loads nothing of the keys' store.
 */

'use strict';

const path = require('node:path');
const {claudeCodeRoute, CLAUDE_MODELS} = require('./claudeCode.cjs');
const {aiLog} = require('./aiLog.cjs');
const {readAiSettings, writeAiSettings, FILE_NAME} = require('./aiSettings.cjs');

const LOG_NAME = path.join('logs', 'ai.log');

/**
 * The routes over one data folder.
 *
 * @param {() => string} dataFolder
 * @param {{route?: ReturnType<typeof claudeCodeRoute>}} [o] a stand-in for Claude Code's route, for tests
 */
function createAppAi(dataFolder, o = {}) {
  const settingsFile = () => path.join(dataFolder(), FILE_NAME);
  let route = o.route ?? null;
  const claudeRoute = () => (route ??= claudeCodeRoute());

  /** One line in the AI log: a route that failed or was skipped. */
  const log = (entry) => aiLog(path.join(dataFolder(), LOG_NAME))(entry);

  /** For one call: Claude Code's route, and whether the setting allows it now. */
  const claude = () => ({route: claudeRoute(), on: readAiSettings(settingsFile()).useClaudeCode});

  /** What the settings view shows: the setting, what is here of Claude Code (never anything of its sign-in), the tasks' models, the log. */
  const config = () => ({...readAiSettings(settingsFile()), claudeCode: claudeRoute().found(), models: {...CLAUDE_MODELS}, log: LOG_NAME});

  const setConfig = (patch) => {
    writeAiSettings(settingsFile(), {useClaudeCode: patch?.useClaudeCode});
    return config();
  };

  return {claude, log, config, setConfig};
}

// The app's own, over its data folder; Electron is asked for that only when a call is made.
let own = null;
const ownAi = () => (own ??= createAppAi(() => require('electron').app.getPath('userData')));

module.exports = {
  createAppAi,
  LOG_NAME,
  claude: () => ownAi().claude(),
  log: (entry) => ownAi().log(entry),
  config: () => ownAi().config(),
  setConfig: (patch) => ownAi().setConfig(patch),
};
