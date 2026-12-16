/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * BLOK.CLAUDE-ROUTE: the AI calls that Claude can answer go first to Claude
 * Code's own sign-in, by starting the installed `claude -p` and letting Claude
 * Code read its own stored login, as SmakMal does (its lib/ai/claudeCode.ts,
 * which this is ported from). They then run on the user's Claude plan.
 *
 * This app never opens, reads, copies or logs Claude Code's sign-in file:
 * "available" is an existence test of `claude` on PATH and of that file, and
 * the first call is the proof. The child runs without ANTHROPIC_API_KEY and
 * ANTHROPIC_AUTH_TOKEN (either would outrank the sign-in), with none of the
 * user's settings, hooks, CLAUDE.md, MCP servers or skills, with no tool at
 * all, in a new empty folder made for that one call (never a fixed, reused one,
 * whose .claude/settings.json `--setting-sources project` would load) and
 * removed when the call ends. The request goes on its stdin, never on its
 * command line.
 */

'use strict';

const {spawn} = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {appIdentity, hasAppIdentity} = require('../identity.cjs');

/** Claude Code's own names for the newest light and middle models, so a renamed model needs no new build. */
const HAIKU = 'haiku';
const SONNET = 'sonnet';

/**
 * The model each task is asked of: light ones, to spare the 5-hour window of
 * the Claude plan, which the user's agents share. A new task adds its entry.
 */
const CLAUDE_MODELS = {
  // A recipe of CSS selectors from one product page: a short, checked answer.
  'size-recipe': HAIKU,
  // A scanned plan's room labels and scale, read off its picture.
  'scan-reading': SONNET,
  // BLOK.ITEM-DESIGNER: a piece's parts description (designer/ask.cjs), which takes more than the size recipe's Haiku.
  design: SONNET,
};

/** How long each task may take; one not listed here gets LIGHT_MS. */
const LIGHT_MS = 2 * 60_000;
const TIMEOUTS = {'scan-reading': 4 * 60_000, design: 4 * 60_000};

/** The call was made through Claude Code but gave no usable answer; `kind` says which way, for the log. */
class ClaudeCodeFailed extends Error {
  constructor(kind, message) {
    super(message);
    this.name = 'ClaudeCodeFailed';
    this.kind = kind;
  }
}

/** An environment variable by name, as Windows reads it (any case). */
function envGet(env, name) {
  const key = Object.keys(env).find((k) => k.toUpperCase() === name);
  return key ? env[key] : undefined;
}

/** Claude Code's stored sign-in, where it keeps it. Its path only: the file is never opened here. */
function claudeCodeSignInFile(env = process.env) {
  const home = envGet(env, 'USERPROFILE') || envGet(env, 'HOME');
  return home ? path.join(home, '.claude', '.credentials.json') : null;
}

/**
 * The `claude` program on PATH, as a file that can be started without a shell:
 * claude.exe; or, behind the npm shim (claude.cmd, which a process cannot start
 * without cmd.exe), the claude.exe the shim runs; elsewhere `claude`.
 */
function findClaude(env = process.env, platform = process.platform, exists = fs.existsSync) {
  const p = platform === 'win32' ? path.win32 : path.posix;
  const dirs = (envGet(env, 'PATH') ?? '')
    .split(platform === 'win32' ? ';' : ':')
    .map((d) => d.trim().replace(/^"(.*)"$/, '$1'))
    .filter(Boolean);
  for (const dir of dirs) {
    if (platform !== 'win32') {
      if (exists(p.join(dir, 'claude'))) return p.join(dir, 'claude');
      continue;
    }
    if (exists(p.join(dir, 'claude.exe'))) return p.join(dir, 'claude.exe');
    const shimmed = p.join(dir, 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
    if (exists(p.join(dir, 'claude.cmd')) && exists(shimmed)) return shimmed;
  }
  return null;
}

/** What is here of the route: the program, and the sign-in file. Existence tests only. */
function claudeCodeFound(env = process.env, platform = process.platform, exists = fs.existsSync) {
  const file = claudeCodeSignInFile(env);
  return {program: Boolean(findClaude(env, platform, exists)), signIn: Boolean(file && exists(file))};
}

/** Whether the route can run: `claude` on PATH and its sign-in file present. */
function claudeCodeAvailable(env = process.env, platform = process.platform, exists = fs.existsSync) {
  const found = claudeCodeFound(env, platform, exists);
  return found.program && found.signIn;
}

/**
 * The child's environment: this process's, without the two variables that
 * would outrank Claude Code's sign-in, and without CLAUDECODE, the marker a
 * run started from inside a Claude Code session carries (Claude Code refuses
 * to start nested under it).
 */
const STRIPPED_ENV = ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDECODE'];
function claudeCodeEnv(env = process.env) {
  const out = {};
  for (const [k, v] of Object.entries(env)) {
    if (v !== undefined && !STRIPPED_ENV.includes(k.toUpperCase())) out[k] = v;
  }
  return out;
}

/** The app Claude answers, by its identity's title; plainly an app where none is registered (a test). */
const appName = () => (hasAppIdentity() ? `the ${appIdentity().title} app` : 'an app');

/** Instead of Claude Code's own coding-agent prompt: one request, answered in the form it asks for. */
const systemPrompt = () => `You answer one request from ${appName()}, a building planner. Reply with exactly what the request asks for, in the form it asks for, and nothing else.`;

/** The start of the name of a call's own empty folder: the app's data folder name, else the library's. */
const workDirPrefix = () => `${hasAppIdentity() ? appIdentity().dataFolder : 'blok-core'}-claude-code-`;

/**
 * The arguments for one task: its model, no tool, nothing of the user's setup.
 * A request with a picture goes on stdin as one stream-json message (the
 * picture never touches a file of Claude Code's), which it answers as a stream
 * (stream-json in print mode needs --verbose).
 *
 * @param {{text: string, image?: {mediaType: string, data: string} | null}} prompt
 * @param {string} task a key of CLAUDE_MODELS
 */
function claudeCodeArgs(prompt, task) {
  const model = CLAUDE_MODELS[task];
  if (!model) throw new Error(`Claude Code has no model for ${task}.`);
  const format = prompt.image ? ['--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose'] : ['--output-format', 'json'];
  return [
    '-p',
    ...format,
    '--model',
    model,
    '--system-prompt',
    systemPrompt(),
    '--tools',
    '',
    '--permission-mode',
    'dontAsk',
    // The settings of the empty working folder only: none of the user's hooks, CLAUDE.md or permissions.
    '--setting-sources',
    'project',
    '--strict-mcp-config',
    '--disable-slash-commands',
    '--no-session-persistence',
  ];
}

/** What goes on the child's stdin: the request's text, or one stream-json user message holding the picture and the text. */
function claudeCodeInput(prompt) {
  if (!prompt.image) return prompt.text;
  const content = [
    {type: 'image', source: {type: 'base64', media_type: prompt.image.mediaType, data: prompt.image.data}},
    {type: 'text', text: prompt.text},
  ];
  return `${JSON.stringify({type: 'user', message: {role: 'user', content}})}\n`;
}

const MAX_OUTPUT = 4 * 1024 * 1024;

/**
 * Starts the program without a shell, the request on its stdin, and collects what it says.
 *
 * @returns {Promise<{code: number | null, stdout: string, stderr: string, timedOut: boolean}>}
 */
function runChild(cmd, args, o) {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const child = spawn(cmd, args, {env: o.env, cwd: o.cwd, windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'pipe']});
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, o.timeoutMs);
    child.stdout.setEncoding('utf8').on('data', (d) => {
      if (stdout.length < MAX_OUTPUT) stdout += d;
    });
    child.stderr.setEncoding('utf8').on('data', (d) => {
      if (stderr.length < 64 * 1024) stderr += d;
    });
    child.on('error', (e) => {
      clearTimeout(timer);
      resolve({code: null, stdout, stderr: stderr || e.message, timedOut});
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({code, stdout, stderr, timedOut});
    });
    child.stdin.on('error', () => undefined);
    child.stdin.end(o.input);
  });
}

function firstLine(s, n = 160) {
  const t = (String(s ?? '').split(/\r?\n/).find((l) => l.trim()) ?? '').trim();
  return t.length > n ? `${t.slice(0, n - 3)}...` : t;
}

function objectOf(s) {
  try {
    const v = JSON.parse(s);
    return v && typeof v === 'object' ? v : null;
  } catch {
    return null;
  }
}

/** The result: the whole output (--output-format json), else the stream's last result line (stream-json, a picture's call). */
function resultOf(stdout) {
  const whole = objectOf(stdout.trim());
  if (whole && !Array.isArray(whole)) return whole;
  const lines = stdout.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = objectOf(lines[i].trim());
    if (line?.type === 'result') return line;
  }
  return null;
}

/**
 * The answer's text from `claude -p`, or why there is none: a ClaudeCodeFailed
 * with its kind (timeout, no-answer, error, no-text) and, of what Claude Code
 * said, its error's first line only.
 */
function readClaudeCode(r, task) {
  if (r.timedOut) throw new ClaudeCodeFailed('timeout', `Claude Code took too long (${task})`);
  const out = resultOf(r.stdout);
  if (!out) {
    // Its own complaint on stderr; what it wrote on stdout could be part of an answer, so it is left out.
    const said = firstLine(r.stderr);
    throw new ClaudeCodeFailed('no-answer', `Claude Code gave no answer (${task}, exit ${r.code ?? 'none'}${said ? `: ${said}` : ''})`);
  }
  const result = typeof out.result === 'string' ? out.result.trim() : '';
  if (out.is_error === true || out.subtype !== 'success') {
    const subtype = typeof out.subtype === 'string' ? out.subtype : 'error';
    throw new ClaudeCodeFailed('error', `Claude Code could not answer (${task}: ${subtype}${result ? `: ${firstLine(result)}` : ''})`);
  }
  if (!result) throw new ClaudeCodeFailed('no-text', `Claude Code gave no text (${task})`);
  return result;
}

/** Removes the folder a call ran in. One that cannot be removed is left for the system's temporary-folder cleaning: it never fails the call. */
function removeQuietly(dir) {
  try {
    fs.rmSync(dir, {recursive: true, force: true});
  } catch {
    // Left where it is; it is empty.
  }
}

/**
 * The route as the app uses it: whether it can run now, what is here of it, and the call.
 *
 * @param {{env?: Record<string, string | undefined>, platform?: string, exists?: (p: string) => boolean,
 *   run?: typeof runChild, workDir?: string}} [o] stand-ins, for tests
 */
function claudeCodeRoute(o = {}) {
  const env = o.env ?? process.env;
  const platform = o.platform ?? process.platform;
  const exists = o.exists ?? fs.existsSync;
  const run = o.run ?? runChild;
  return {
    available: () => claudeCodeAvailable(env, platform, exists),
    found: () => claudeCodeFound(env, platform, exists),
    modelFor: (task) => CLAUDE_MODELS[task] ?? null,
    /**
     * @param {{text: string, image?: {mediaType: string, data: string} | null}} prompt
     * @param {string} task a key of CLAUDE_MODELS
     * @returns {Promise<string>} the answer's text
     */
    async ask(prompt, task) {
      const cmd = findClaude(env, platform, exists);
      if (!cmd) throw new ClaudeCodeFailed('unavailable', 'Claude Code is not on PATH');
      const args = claudeCodeArgs(prompt, task);
      // A new folder for this call, empty by construction (mkdtemp makes it, under a name nobody could have
      // prepared, mode 0700 where the system has modes), so there is no .claude/settings.json in it for Claude
      // Code to load. It is removed when the call ends. A folder the caller gives (a test's stand-in) is used
      // as it is: not made here, not removed here.
      const own = o.workDir ? null : fs.mkdtempSync(path.join(os.tmpdir(), workDirPrefix()));
      const cwd = o.workDir ?? own;
      try {
        const r = await run(cmd, args, {env: claudeCodeEnv(env), cwd, input: claudeCodeInput(prompt), timeoutMs: TIMEOUTS[task] ?? LIGHT_MS});
        return readClaudeCode(r, task);
      } finally {
        if (own) removeQuietly(own);
      }
    },
  };
}

module.exports = {
  CLAUDE_MODELS,
  HAIKU,
  SONNET,
  LIGHT_MS,
  TIMEOUTS,
  STRIPPED_ENV,
  systemPrompt,
  workDirPrefix,
  ClaudeCodeFailed,
  claudeCodeSignInFile,
  findClaude,
  claudeCodeFound,
  claudeCodeAvailable,
  claudeCodeEnv,
  claudeCodeArgs,
  claudeCodeInput,
  runChild,
  readClaudeCode,
  claudeCodeRoute,
};
