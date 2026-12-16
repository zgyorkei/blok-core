/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * BLOK.CLAUDE-ROUTE: the order an AI call's routes are tried in. Claude Code's
 * own sign-in first (claudeCode.cjs), where the setting "Use Claude Code's
 * sign-in" is on and it is here; then the route the call had before, Gemini
 * with its key. A route that is skipped or fails leaves one line in the AI log
 * (aiLog.cjs) and the next is tried.
 *
 * Nothing here knows a key: the Gemini route comes in as a function that has
 * its key already, or as null where there is none.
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
 * A text question's routes, in order.
 *
 * @param {object} o
 * @param {string} o.task the task's name: a key of claudeCode.cjs's CLAUDE_MODELS
 * @param {{route: {available(): boolean, ask(prompt: {text: string}, task: string): Promise<string>} | null, on: boolean} | null} [o.claude]
 *   Claude Code's route and whether the setting allows it
 * @param {((prompt: string) => Promise<string>) | null} [o.gemini] the Gemini call, its key in it; null without a key
 * @param {(text: string) => boolean} [o.accept] an answer that fails it is as good as none: the next route is tried
 * @param {(entry: {task: string, route: string, kind: string, detail?: string}) => void} [o.log]
 * @returns {{canAsk(): boolean, ask(prompt: string): Promise<string>}}
 */
function textAsker({task, claude = null, gemini = null, accept = (text) => text.length > 0, log = () => {}}) {
  return {
    /** Whether any route can be asked now. */
    canAsk: () => !claudeSkipped(claude) || Boolean(gemini),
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
      if (!gemini) {
        log({task, route: GEMINI, kind: 'no-key', detail: 'no Gemini key for Google\'s own endpoint'});
        throw last ?? new Error('No AI can be asked: Claude Code is not signed in here, and no Gemini key is set.');
      }
      try {
        return await gemini(prompt);
      } catch (error) {
        log({task, route: GEMINI, kind: kindOf(error), detail: messageOf(error)});
        throw error;
      }
    },
  };
}

module.exports = {textAsker, claudeSkipped, kindOf, CLAUDE_CODE, GEMINI};
