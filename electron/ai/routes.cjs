/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * BLOK.CLAUDE-ROUTE: the order an AI call's routes are tried in. Claude Code's
 * own sign-in first (claudeCode.cjs), where the setting "Use Claude Code's
 * sign-in" is on and it is here; then (AICP.AI-KEYS) the own keys' routes in
 * the order Settings lists them (keys.cjs), or, for a caller that passes none,
 * the route it had before, Gemini with its key. A route that is skipped or
 * fails leaves one line in the AI log (aiLog.cjs) and the next is tried.
 *
 * Nothing here knows a key: each route comes in as a function that has its key
 * already, or as the reason it cannot be asked.
 */

'use strict';

const CLAUDE_CODE = 'claude-code';
const GEMINI = 'gemini';

/** An error's kind for the log: its own, or its name with the status the service answered with. Never its body. */
function kindOf(error) {
  if (error && typeof error.kind === 'string') return error.kind;
  const name = error && typeof error.name === 'string' ? error.name : 'error';
  return error && Number.isFinite(error.status) ? `${name}-${error.status}` : name;
}

/** What a call that found no route at all is told. */
const NO_ROUTE = 'No AI can be asked: Claude Code is not signed in here, and no key is set for another route (Settings, or a variable).';

const messageOf = (error) => (error instanceof Error ? error.message : String(error ?? ''));

/**
 * Why Claude Code's sign-in is not asked now, or null when it can be.
 *
 * @param {{route: {available(): boolean} | null, on: boolean} | null | undefined} claude
 */
function claudeSkipped(claude) {
  if (!claude || !claude.route) return {kind: 'unavailable', detail: 'Claude Code is not set up in this build'};
  if (!claude.on) return {kind: 'off', detail: 'the setting "Use Claude Code\'s sign-in" is off'};
  if (!claude.route.available()) return {kind: 'unavailable', detail: 'claude is not on PATH or is not signed in'};
  return null;
}

/**
 * A text question's routes, in order: Claude Code's sign-in, then the own keys' routes (keys.cjs's routes(task),
 * in the order Settings lists them), each skipped or failed one leaving a line in the log. A caller that passes
 * no `routes` has the one route it had before, Gemini, as `gemini`.
 *
 * @param {object} o
 * @param {string} o.task the task's name: a key of claudeCode.cjs's CLAUDE_MODELS
 * @param {{route: {available(): boolean, ask(prompt: {text: string}, task: string): Promise<string>} | null, on: boolean} | null} [o.claude]
 *   Claude Code's route and whether the setting allows it
 * @param {Array<{route: string, ask?: (prompt: string) => Promise<string>, skipped?: {kind: string, detail: string}}> | null} [o.routes]
 *   the own keys' routes after it (AICP.AI-KEYS)
 * @param {((prompt: string) => Promise<string>) | null} [o.gemini] without `routes`: the Gemini call, its key in it; null without a key
 * @param {(text: string) => boolean} [o.accept] an answer that fails it is as good as none: the next route is tried
 * @param {(entry: {task: string, route: string, kind: string, detail?: string}) => void} [o.log]
 * @returns {{canAsk(): boolean, ask(prompt: string): Promise<string>}}
 */
function textAsker({task, claude = null, routes = null, gemini = null, accept = (text) => text.length > 0, log = () => {}}) {
  const own = () =>
    Array.isArray(routes)
      ? routes
      : [gemini ? {route: GEMINI, ask: gemini} : {route: GEMINI, skipped: {kind: 'no-key', detail: 'no Gemini key for Google\'s own endpoint'}}];
  return {
    /** Whether any route can be asked now. */
    canAsk: () => !claudeSkipped(claude) || own().some((route) => typeof route.ask === 'function'),
    async ask(prompt) {
      const skipped = claudeSkipped(claude);
      let last = null;
      if (skipped) {
        log({task, route: CLAUDE_CODE, ...skipped});
      } else {
        try {
          const text = await claude.route.ask({text: prompt}, task);
          if (accept(text)) return text;
          last = new Error('Claude Code gave an answer that could not be used');
          log({task, route: CLAUDE_CODE, kind: 'not-usable', detail: last.message});
        } catch (error) {
          last = error;
          log({task, route: CLAUDE_CODE, kind: kindOf(error), detail: messageOf(error)});
        }
      }
      const rest = own();
      if (rest.length === 0) log({task, route: 'own-keys', kind: 'no-key', detail: 'no own key is set'});
      for (const [at, route] of rest.entries()) {
        if (typeof route.ask !== 'function') {
          log({task, route: route.route, kind: route.skipped?.kind ?? 'skipped', detail: route.skipped?.detail});
          continue;
        }
        try {
          const text = await route.ask(prompt);
          // Without own routes, Gemini's answer is the caller's to judge, as it always was.
          if (accept(text) || (at === rest.length - 1 && !Array.isArray(routes))) return text;
          last = new Error(`${route.route} gave an answer that could not be used`);
          log({task, route: route.route, kind: 'not-usable', detail: last.message});
        } catch (error) {
          last = error;
          log({task, route: route.route, kind: kindOf(error), detail: messageOf(error)});
        }
      }
      throw last ?? new Error(Array.isArray(routes) ? NO_ROUTE : 'No AI can be asked: Claude Code is not signed in here, and no Gemini key is set.');
    },
  };
}

module.exports = {textAsker, claudeSkipped, kindOf, CLAUDE_CODE, GEMINI, NO_ROUTE};
