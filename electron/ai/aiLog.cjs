/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * BLOK.CLAUDE-ROUTE: the AI log (logs\ai.log in the data folder), so that an
 * AI call that went another way than expected can be explained later. One line
 * per route that failed or was skipped, as SmakMal's aiLog keeps:
 *
 *   <time> <task> <route> <kind>: <first line>
 *   2026-11-30T11:20:04.512Z size-recipe claude-code timeout: Claude Code took too long (size-recipe)
 *
 * What it holds is the task's name, the route's, an error's kind and its first
 * line. Never a token, a key, a header, a request or an answer's body: the
 * callers pass none, and what looks like a secret is struck out all the same.
 * Kept small: past LOG_MAX it moves to ai.log.1 and starts again.
 */

'use strict';

const {appendFileSync, mkdirSync, renameSync, statSync} = require('node:fs');
const path = require('node:path');

const LOG_MAX = 256 * 1024;
const MAX_LINE = 200;

/** What looks like a key or a token, struck out: no caller passes one, and none is to get in by an error's text either. */
const SECRETS = [
  /sk-ant-[A-Za-z0-9_-]+/g,
  /AIza[A-Za-z0-9_-]{16,}/g,
  // OpenAI's, OpenRouter's and Groq's keys, GitHub's tokens (AICP.AI-KEYS: the own keys' routes).
  /\b(sk|gsk|ghp|gho|ghs|github_pat)[-_][A-Za-z0-9_-]{8,}/g,
  /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi,
  /\b(x-goog-api-key|x-api-key|authorization|api[_-]?key|token|secret|password)\b\s*[:=]\s*\S+/gi,
  /[A-Za-z0-9_+/=-]{40,}/g,
];

function scrub(text) {
  let out = String(text ?? '');
  for (const pattern of SECRETS) out = out.replace(pattern, '[removed]');
  return out;
}

/** The first line of a text, short, on one line, with nothing that looks like a secret. */
function firstLine(text, most = MAX_LINE) {
  const line = (String(text ?? '').split(/\r?\n/).find((l) => l.trim()) ?? '').trim();
  const clean = scrub(line);
  return clean.length > most ? `${clean.slice(0, most - 3)}...` : clean;
}

const word = (value) => String(value ?? '').replace(/[^A-Za-z0-9._-]+/g, '-').slice(0, 40) || '-';

/** One entry as its line, without the time: the task, the route, the kind, and the first line of what was said. */
function routeLine({task, route, kind, detail}) {
  const said = firstLine(detail);
  return `${word(task)} ${word(route)} ${word(kind)}${said ? `: ${said}` : ''}`;
}

/**
 * The log in a file. Never throws: a log that cannot be written is no reason for the call to fail.
 *
 * @param {string} file
 * @param {() => Date} [now]
 * @returns {(entry: {task: string, route: string, kind: string, detail?: string}) => void}
 */
function aiLog(file, now = () => new Date()) {
  return (entry) => {
    const line = routeLine(entry);
    console.warn(`AI route: ${line}`);
    try {
      mkdirSync(path.dirname(file), {recursive: true});
      try {
        if (statSync(file).size > LOG_MAX) renameSync(file, `${file}.1`);
      } catch {
        /* no log yet */
      }
      appendFileSync(file, `${now().toISOString()} ${line}\n`);
    } catch {
      /* not written */
    }
  };
}

module.exports = {aiLog, routeLine, firstLine, scrub, LOG_MAX};
