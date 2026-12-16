/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// BLOK.CLAUDE-ROUTE: Claude Code's own sign-in as the first route of the AI calls (electron/ai/claudeCode.cjs).
// The child process and the file system are stood in for: no test starts the real `claude`, and none opens its sign-in.
import fs from 'node:fs';
import {createRequire} from 'node:module';
import os from 'node:os';
import path from 'node:path';
import {describe, expect, it, vi} from 'vitest';

const require = createRequire(import.meta.url);
const claudeCode = require('../../electron/ai/claudeCode.cjs') as typeof import('../../electron/ai/claudeCode.cjs');
const {
  CLAUDE_MODELS,
  LIGHT_MS,
  TIMEOUTS,
  STRIPPED_ENV,
  systemPrompt,
  ClaudeCodeFailed,
  claudeCodeSignInFile,
  findClaude,
  claudeCodeAvailable,
  claudeCodeEnv,
  claudeCodeArgs,
  claudeCodeInput,
  runChild,
  readClaudeCode,
  claudeCodeRoute,
} = claudeCode;

const HOME = 'C:\\Users\\someone';
const SIGN_IN = path.join(HOME, '.claude', '.credentials.json');
const BIN = 'C:\\Users\\someone\\.local\\bin';
const NPM = 'C:\\Users\\someone\\AppData\\Roaming\\npm';
const SHIMMED = `${NPM}\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe`;
const env = (more: Record<string, string> = {}) => ({Path: `C:\\Windows;"${BIN}";${NPM}`, USERPROFILE: HOME, ...more});
/** A file system that has these files and no others, and remembers what it was asked. */
const files = (...there: string[]) => {
  const asked: string[] = [];
  return {asked, exists: ((p: string) => (asked.push(p), there.includes(p))) as typeof fs.existsSync};
};
const ok = (result: string) => ({code: 0, stdout: JSON.stringify({type: 'result', subtype: 'success', is_error: false, result}), stderr: '', timedOut: false});
const failureOf = (act: () => unknown): {kind: string; message: string} => {
  try {
    act();
  } catch (error) {
    expect(error).toBeInstanceOf(ClaudeCodeFailed);
    return error as {kind: string; message: string};
  }
  throw new Error('It did not fail.');
};

describe("Claude Code's sign-in: whether it is here", () => {
  it('finds claude.exe on PATH, by any spelling of PATH, without a shell', () => {
    expect(findClaude(env(), 'win32', files(`${BIN}\\claude.exe`).exists)).toBe(`${BIN}\\claude.exe`);
    expect(findClaude({PATH: BIN}, 'win32', files(`${BIN}\\claude.exe`).exists)).toBe(`${BIN}\\claude.exe`);
  });

  it('finds the claude.exe behind the npm shim, which cannot be started without cmd.exe', () => {
    expect(findClaude(env(), 'win32', files(`${NPM}\\claude.cmd`, SHIMMED).exists)).toBe(SHIMMED);
    expect(findClaude(env(), 'win32', files(`${NPM}\\claude.cmd`).exists)).toBeNull();
  });

  it('finds claude elsewhere than Windows, and nothing where there is none', () => {
    expect(findClaude({PATH: '/usr/bin:/home/someone/.local/bin'}, 'linux', files('/home/someone/.local/bin/claude').exists)).toBe('/home/someone/.local/bin/claude');
    expect(findClaude(env(), 'win32', files().exists)).toBeNull();
    expect(findClaude({}, 'win32', files().exists)).toBeNull();
  });

  it('is available with claude on PATH and its sign-in file there, and not with either missing', () => {
    expect(claudeCodeSignInFile(env())).toBe(SIGN_IN);
    expect(claudeCodeSignInFile({})).toBeNull();
    expect(claudeCodeAvailable(env(), 'win32', files(`${BIN}\\claude.exe`, SIGN_IN).exists)).toBe(true);
    expect(claudeCodeAvailable(env(), 'win32', files(`${BIN}\\claude.exe`).exists)).toBe(false);
    expect(claudeCodeAvailable(env(), 'win32', files(SIGN_IN).exists)).toBe(false);
    expect(claudeCodeAvailable({Path: BIN}, 'win32', files(`${BIN}\\claude.exe`).exists)).toBe(false);
    const route = claudeCodeRoute({env: env(), platform: 'win32', exists: files(`${BIN}\\claude.exe`).exists});
    expect(route.available()).toBe(false);
    expect(route.found()).toEqual({program: true, signIn: false});
  });

  it('only ever asks whether the sign-in file exists: nothing in the module opens, reads or copies a file', () => {
    const fsys = files(`${BIN}\\claude.exe`, SIGN_IN);
    expect(claudeCodeAvailable(env(), 'win32', fsys.exists)).toBe(true);
    expect(fsys.asked).toContain(SIGN_IN);
    const source = fs.readFileSync(path.resolve('electron/ai/claudeCode.cjs'), 'utf8');
    expect(source).not.toMatch(/readFile|createReadStream|copyFile|openSync|fs\.open|fs\.promises|readSync/);
    // The path is made in one place and used in one: the existence test.
    expect(source.match(/claudeCodeSignInFile\(/g)).toHaveLength(2);
    expect(source.match(/\.credentials\.json/g)).toHaveLength(1);
  });
});

describe("Claude Code's sign-in: how it is started", () => {
  it('asks in print mode for a JSON answer, with the task\'s model, no tool and nothing of the user\'s setup', () => {
    expect(claudeCodeArgs({text: 'A question'}, 'size-recipe')).toEqual([
      '-p',
      '--output-format',
      'json',
      '--model',
      CLAUDE_MODELS['size-recipe'],
      '--system-prompt',
      systemPrompt(),
      '--tools',
      '',
      '--permission-mode',
      'dontAsk',
      '--setting-sources',
      'project',
      '--strict-mcp-config',
      '--disable-slash-commands',
      '--no-session-persistence',
    ]);
  });

  it('tells Claude whose request it answers: plainly an app where no app identity is set (as here)', () => {
    expect(systemPrompt()).toMatch(/^You answer one request from an app, a building planner\./);
  });

  it('keeps light models, one a task, in one map', () => {
    expect(CLAUDE_MODELS).toMatchObject({'size-recipe': 'haiku', 'scan-reading': 'sonnet'});
    expect(Object.values(CLAUDE_MODELS)).not.toContain('opus');
    expect(() => {
      claudeCodeArgs({text: 'A question'}, 'no-such-task');
    }).toThrow(/no model/);
  });

  it('sends a picture as one stream-json message on stdin, and asks for the answer as a stream', () => {
    const prompt = {text: 'Read it', image: {mediaType: 'image/png', data: 'QUJD'}};
    const args = claudeCodeArgs(prompt, 'scan-reading');
    expect(args.slice(0, 8)).toEqual(['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--model', CLAUDE_MODELS['scan-reading']]);
    expect(args).not.toContain('QUJD');
    const input = claudeCodeInput(prompt) as string;
    expect(input.endsWith('\n')).toBe(true);
    expect(JSON.parse(input)).toEqual({
      type: 'user',
      message: {
        role: 'user',
        content: [
          {type: 'image', source: {type: 'base64', media_type: 'image/png', data: 'QUJD'}},
          {type: 'text', text: 'Read it'},
        ],
      },
    });
    expect(claudeCodeInput({text: 'Only words'})).toBe('Only words');
  });

  it('gives the child no key that would outrank the sign-in, and no mark of a Claude Code session', () => {
    expect(STRIPPED_ENV).toEqual(['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDECODE']);
    const child = claudeCodeEnv({Path: BIN, USERPROFILE: HOME, ANTHROPIC_API_KEY: 'a-key', anthropic_auth_token: 'a-token', ClaudeCode: '1', GEMINI_MODEL: 'kept', GONE: undefined});
    expect(child).toEqual({Path: BIN, USERPROFILE: HOME, GEMINI_MODEL: 'kept'});
  });

  it('starts it without a shell in a folder of its own, the request on stdin and never on the command line', async () => {
    const calls: {cmd: string; args: string[]; o: {env: Record<string, string>; cwd: string; input: string; timeoutMs: number}}[] = [];
    const route = claudeCodeRoute({
      env: env({ANTHROPIC_API_KEY: 'a-key', ANTHROPIC_AUTH_TOKEN: 'a-token', CLAUDECODE: '1'}),
      platform: 'win32',
      exists: files(`${BIN}\\claude.exe`, SIGN_IN).exists,
      workDir: 'C:\\Temp\\empty',
      run: (cmd: string, args: string[], o: (typeof calls)[number]['o']) => {
        calls.push({cmd, args, o});
        return Promise.resolve(ok(' {"sizeSelector": ".dims"} \n'));
      },
    });
    expect(await route.ask({text: 'Where is the size? <html>…</html>'}, 'size-recipe')).toBe('{"sizeSelector": ".dims"}');
    expect(calls).toHaveLength(1);
    const [{cmd, args, o}] = calls;
    expect(cmd).toBe(`${BIN}\\claude.exe`);
    expect(args).toEqual(claudeCodeArgs({text: ''}, 'size-recipe'));
    expect(args.join(' ')).not.toContain('Where is the size');
    expect(o.input).toBe('Where is the size? <html>…</html>');
    expect(o.cwd).toBe('C:\\Temp\\empty');
    expect(o.timeoutMs).toBe(LIGHT_MS);
    expect(Object.keys(o.env).map((k) => k.toUpperCase())).not.toEqual(expect.arrayContaining(['ANTHROPIC_API_KEY']));
    expect(o.env).toEqual({Path: env().Path, USERPROFILE: HOME});
  });

  it('runs the child in a folder that did not exist before the call, is new for each call, and is gone afterwards', async () => {
    // The app's data folder names it; with no app identity set (as here) the library's own name does.
    const prefix: string = claudeCode.workDirPrefix();
    const kept = () => fs.readdirSync(os.tmpdir()).filter((name) => name.startsWith(prefix));
    const before = kept();
    const ran: {cwd: string; wasThere: boolean; contents: string[]}[] = [];
    const route = claudeCodeRoute({
      env: env(),
      platform: 'win32',
      exists: files(`${BIN}\\claude.exe`, SIGN_IN).exists,
      run: (_cmd: string, _args: string[], o: {cwd: string}) =>
        new Promise((resolve) => {
          ran.push({cwd: o.cwd, wasThere: fs.statSync(o.cwd).isDirectory(), contents: fs.readdirSync(o.cwd)});
          resolve(ok('x'));
        }),
    });
    await route.ask({text: 'One'}, 'size-recipe');
    await route.ask({text: 'Two'}, 'size-recipe');
    expect(ran).toHaveLength(2);
    for (const {cwd, wasThere, contents} of ran) {
      expect(path.dirname(cwd)).toBe(path.resolve(os.tmpdir()));
      expect(path.basename(cwd).startsWith(prefix)).toBe(true);
      // Made for the call (so it was not among what was there before it), a folder, and empty when the child started.
      expect(before).not.toContain(path.basename(cwd));
      expect(wasThere).toBe(true);
      expect(contents).toEqual([]);
      // And gone afterwards.
      expect(fs.existsSync(cwd)).toBe(false);
    }
    expect(ran[0].cwd).not.toBe(ran[1].cwd);
    expect(kept()).not.toContain(path.basename(ran[0].cwd));
    expect(kept()).not.toContain(path.basename(ran[1].cwd));
  });

  it('removes that folder when the answer is a failure too, and a folder that cannot be removed does not fail the call', async () => {
    let cwd = '';
    const failing = claudeCodeRoute({
      env: env(),
      platform: 'win32',
      exists: files(`${BIN}\\claude.exe`, SIGN_IN).exists,
      run: (_cmd: string, _args: string[], o: {cwd: string}) => {
        cwd = o.cwd;
        return Promise.resolve({code: 1, stdout: '', stderr: 'Not logged in', timedOut: false});
      },
    });
    await expect(failing.ask({text: 'A question'}, 'size-recipe')).rejects.toMatchObject({kind: 'no-answer'});
    expect(cwd).not.toBe('');
    expect(fs.existsSync(cwd)).toBe(false);

    const refusal = new Error('EBUSY: resource busy or locked');
    const remove = vi.spyOn(fs, 'rmSync').mockImplementation(() => {
      throw refusal;
    });
    try {
      const stuck = claudeCodeRoute({
        env: env(),
        platform: 'win32',
        exists: files(`${BIN}\\claude.exe`, SIGN_IN).exists,
        run: (_cmd: string, _args: string[], o: {cwd: string}) => Promise.resolve(((cwd = o.cwd), ok('The answer.'))),
      });
      await expect(stuck.ask({text: 'A question'}, 'size-recipe')).resolves.toBe('The answer.');
      expect(remove).toHaveBeenCalledWith(cwd, {recursive: true, force: true});
    } finally {
      remove.mockRestore();
      fs.rmSync(cwd, {recursive: true, force: true});
    }
  });

  it('gives a scan longer than a short answer, and fails without claude on PATH before anything is started', async () => {
    let timeout = 0;
    const route = claudeCodeRoute({
      env: env(),
      platform: 'win32',
      exists: files(`${BIN}\\claude.exe`, SIGN_IN).exists,
      workDir: 'C:\\Temp\\empty',
      run: (_cmd: string, _args: string[], o: {timeoutMs: number}) => {
        timeout = o.timeoutMs;
        return Promise.resolve(ok('{}'));
      },
    });
    await route.ask({text: 'Read it', image: {mediaType: 'image/png', data: 'QUJD'}}, 'scan-reading');
    expect(timeout).toBe(TIMEOUTS['scan-reading']);
    expect(timeout).toBeGreaterThan(LIGHT_MS);

    let started = false;
    const none = claudeCodeRoute({env: env(), platform: 'win32', exists: files().exists, workDir: 'C:\\Temp\\empty', run: () => Promise.resolve(((started = true), ok('x')))});
    await expect(none.ask({text: 'A question'}, 'size-recipe')).rejects.toMatchObject({kind: 'unavailable'});
    expect(started).toBe(false);
  });
});

describe("Claude Code's sign-in: its answer", () => {
  it('is the result\'s text, from the whole output or from a stream\'s last result line', () => {
    expect(readClaudeCode(ok('  The answer.  '), 'size-recipe')).toBe('The answer.');
    const stream = [
      JSON.stringify({type: 'system', subtype: 'init'}),
      JSON.stringify({type: 'assistant', message: {content: [{type: 'text', text: 'Part'}]}}),
      JSON.stringify({type: 'result', subtype: 'success', is_error: false, result: '{"rooms": []}'}),
      '',
    ].join('\n');
    expect(readClaudeCode({code: 0, stdout: stream, stderr: '', timedOut: false}, 'scan-reading')).toBe('{"rooms": []}');
  });

  it('is a failure of its kind where there is none: too long, nothing, an error, no text', () => {
    expect(failureOf(() => readClaudeCode({code: null, stdout: '', stderr: '', timedOut: true}, 'size-recipe'))).toMatchObject({
      kind: 'timeout',
      message: 'Claude Code took too long (size-recipe)',
    });
    const nothing = failureOf(() => readClaudeCode({code: 1, stdout: 'half an answer, not JSON', stderr: 'Not logged in\nRun /login\n', timedOut: false}, 'size-recipe'));
    expect(nothing).toMatchObject({kind: 'no-answer', message: 'Claude Code gave no answer (size-recipe, exit 1: Not logged in)'});
    expect(nothing.message).not.toContain('half an answer');
    const refused = {code: 1, stdout: JSON.stringify({type: 'result', subtype: 'error_during_execution', is_error: true, result: 'Usage limit reached\nmore'}), stderr: '', timedOut: false};
    expect(failureOf(() => readClaudeCode(refused, 'scan-reading'))).toMatchObject({
      kind: 'error',
      message: 'Claude Code could not answer (scan-reading: error_during_execution: Usage limit reached)',
    });
    expect(failureOf(() => readClaudeCode(ok('   '), 'size-recipe'))).toMatchObject({kind: 'no-text'});
  });

  it('cuts the first line of what Claude Code said to 160 characters', () => {
    const long = failureOf(() => readClaudeCode({code: 1, stdout: '', stderr: 'x'.repeat(400), timedOut: false}, 'size-recipe'));
    expect(long.message.length).toBeLessThan(230);
    expect(long.message).toContain('...');
  });
});

describe('the child process (another program stands in for claude)', () => {
  it('gets the request on its stdin and its output is collected', async () => {
    const r = await runChild(process.execPath, ['-e', 'process.stdin.pipe(process.stdout)'], {env: {...process.env} as Record<string, string>, cwd: process.cwd(), input: 'the request', timeoutMs: 20_000});
    expect(r).toMatchObject({code: 0, stdout: 'the request', timedOut: false});
  });

  it('is stopped when it takes too long, which is then a timeout', async () => {
    const started = Date.now();
    const r = await runChild(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], {env: {...process.env} as Record<string, string>, cwd: process.cwd(), input: '', timeoutMs: 300});
    expect(r.timedOut).toBe(true);
    expect(Date.now() - started).toBeLessThan(15_000);
    expect(failureOf(() => readClaudeCode(r, 'size-recipe')).kind).toBe('timeout');
  });

  it('that cannot be started is an answer of none, not a crash', async () => {
    const r = await runChild(path.join(process.cwd(), 'no-such-program.exe'), [], {env: {}, cwd: process.cwd(), input: '', timeoutMs: 5000});
    expect(r.code).toBeNull();
    expect(failureOf(() => readClaudeCode(r, 'size-recipe')).kind).toBe('no-answer');
  });
});
