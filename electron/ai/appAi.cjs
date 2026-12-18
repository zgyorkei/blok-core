/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * BLOK.CLAUDE-ROUTE: the app's own AI routes, put together in the main
 * process: Claude Code's sign-in (claudeCode.cjs), the setting that allows it
 * (aiSettings.cjs, ai-settings.json in the data folder) and the AI log
 * (aiLog.cjs, logs\ai.log there). AICP.AI-KEYS: and the own keys (keys.cjs:
 * the variables, the locked file keys.locked there, and the order Settings
 * lists them in). The parts know nothing of Electron; this says where the data
 * folder is, and which prefix the keys' variables take.
 */

'use strict';

const path = require('node:path');
const {claudeCodeRoute, CLAUDE_MODELS} = require('./claudeCode.cjs');
const {aiLog} = require('./aiLog.cjs');
const {readAiSettings, writeAiSettings, FILE_NAME} = require('./aiSettings.cjs');
const {createAiKeys} = require('./keys.cjs');
const {FILE_NAME: LOCKED_FILE} = require('./keyStore.cjs');

const LOG_NAME = path.join('logs', 'ai.log');
/** The keys' variables' prefix where the app names none and has no identity (the specs). */
const FALLBACK_PREFIX = 'BLOKCORE';

/**
 * The prefix the app's keys' variables take (AICP.AI-KEYS Q3): its identity's aiEnvPrefix, else its own
 * envPrefix (electron/identity.cjs). Each app passes its own; AICP's is AICP.
 */
function appEnvPrefix() {
  const identity = require('../identity.cjs');
  if (!identity.hasAppIdentity()) return FALLBACK_PREFIX;
  return identity.appIdentity().aiEnvPrefix || identity.envPrefixes()[0];
}

/**
 * The routes over one data folder.
 *
 * @param {() => string} dataFolder
 * @param {{route?: ReturnType<typeof claudeCodeRoute>, envPrefix?: string, env?: Record<string, string | undefined>,
 *   fetch?: typeof fetch, scrypt?: {N: number, r: number, p: number}}} [o] the keys' variables' prefix (the app's by
 *   default); a stand-in for Claude Code's route, the environment, fetch and a cheaper scrypt, for tests
 */
function createAppAi(dataFolder, o = {}) {
  const settingsFile = () => path.join(dataFolder(), FILE_NAME);
  let route = o.route ?? null;
  const claudeRoute = () => (route ??= claudeCodeRoute());
  let keys = null;
  const ownKeys = () =>
    (keys ??= createAiKeys({
      envPrefix: o.envPrefix ?? appEnvPrefix(),
      settingsFile,
      lockedFile: () => path.join(dataFolder(), LOCKED_FILE),
      env: o.env,
      fetch: o.fetch,
      scrypt: o.scrypt,
    }));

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

  /**
   * For one call: the own keys' routes after Claude Code's sign-in, in Settings' order (routes.cjs's textAsker
   * takes them as `routes`).
   *
   * @param {string} task
   * @param {Record<string, (prompt: string, values: Record<string, string | null>) => Promise<string>>} [overrides]
   */
  const keyRoutes = (task, overrides) => ownKeys().routes(task, overrides);

  return {claude, log, config, setConfig, keys: ownKeys, keyRoutes};
}

// The app's own, over its data folder; Electron is asked for that only when a call is made.
let own = null;
const ownAi = () => (own ??= createAppAi(() => require('electron').app.getPath('userData')));

module.exports = {
  createAppAi,
  appEnvPrefix,
  LOG_NAME,
  LOCKED_FILE,
  claude: () => ownAi().claude(),
  log: (entry) => ownAi().log(entry),
  config: () => ownAi().config(),
  setConfig: (patch) => ownAi().setConfig(patch),
  keys: () => ownAi().keys(),
  keyRoutes: (task, overrides) => ownAi().keyRoutes(task, overrides),
};
