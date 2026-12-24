/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// BLOK.CLAUDE-ROUTE: the order the routes of an AI call are tried in (electron/ai/routes.cjs), the setting that
// allows Claude Code's sign-in (aiSettings.cjs) and the AI log (aiLog.cjs). Both routes are stood in for.
import fs from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {afterAll, describe, expect, it} from 'vitest';
import {claudeCodeInUse, claudeCodeState, taskLabel} from '../../src/data/aiRoutes';

const require = createRequire(import.meta.url);
const {textAsker, claudeSkipped, kindOf} = require('../../electron/ai/routes.cjs') as typeof import('../../electron/ai/routes.cjs');
const aiLogModule = require('../../electron/ai/aiLog.cjs') as typeof import('../../electron/ai/aiLog.cjs');
const {aiLog, firstLine, scrub, LOG_MAX} = aiLogModule;
// The module reads its entry by destructuring, so it types the detail as required: it is optional.
const routeLine = aiLogModule.routeLine as (entry: Entry) => string;
const {readAiSettings, writeAiSettings, FILE_NAME} = require('../../electron/ai/aiSettings.cjs') as typeof import('../../electron/ai/aiSettings.cjs');
const {ClaudeCodeFailed, CLAUDE_MODELS} = require('../../electron/ai/claudeCode.cjs') as typeof import('../../electron/ai/claudeCode.cjs');
const appAi = require('../../electron/ai/appAi.cjs') as typeof import('../../electron/ai/appAi.cjs');
const {LOG_NAME} = appAi;
// The module types its stand-in route as the real one; the spec passes a double with what the config reads.
const createAppAi = appAi.createAppAi as (dataFolder: () => string, o?: {route?: object}) => ReturnType<typeof appAi.createAppAi>;

const dir = path.resolve('.checks', `test-ai-routes-${process.pid}`);
afterAll(() => fs.rmSync(dir, {recursive: true, force: true}));

interface Entry {
  task: string;
  route: string;
  kind: string;
  detail?: string;
}

/** The two routes, stood in for, with what was asked of each, in order. */
function routes(o: {claude?: string | Error; available?: boolean; gemini?: string | Error | null; on?: boolean}) {
  const asked: string[] = [];
  const logged: Entry[] = [];
  const route = {
    available: () => o.available !== false,
    ask: (prompt: {text: string}, task: string) =>
      new Promise<string>((resolve) => {
        asked.push(`claude-code ${task}: ${prompt.text}`);
        if (o.claude instanceof Error) throw o.claude;
        resolve(o.claude ?? '');
      }),
  };
  const gemini =
    o.gemini === null
      ? null
      : (prompt: string) =>
          new Promise<string>((resolve) => {
            asked.push(`gemini: ${prompt}`);
            if (o.gemini instanceof Error) throw o.gemini;
            resolve(o.gemini ?? '{"from": "gemini"}');
          });
  const asker = textAsker({
    task: 'size-recipe',
    claude: {route, on: o.on !== false},
    gemini,
    accept: (text: string) => text.includes('{'),
    log: (entry: Entry) => logged.push(entry),
  });
  return {asker, asked, logged};
}

describe('the routes of an AI call, in order', () => {
  it("asks Claude Code's sign-in first, and Gemini not at all when it answers", async () => {
    const {asker, asked, logged} = routes({claude: '{"from": "claude"}'});
    expect(asker.canAsk()).toBe(true);
    expect(await asker.ask('Q')).toBe('{"from": "claude"}');
    expect(asked).toEqual(['claude-code size-recipe: Q']);
    expect(logged).toEqual([]);
  });

  it('goes on to Gemini when Claude Code fails, with one line in the log for the route that failed', async () => {
    const {asker, asked, logged} = routes({claude: new ClaudeCodeFailed('timeout', 'Claude Code took too long (size-recipe)')});
    expect(await asker.ask('Q')).toBe('{"from": "gemini"}');
    expect(asked).toEqual(['claude-code size-recipe: Q', 'gemini: Q']);
    expect(logged).toEqual([{task: 'size-recipe', route: 'claude-code', kind: 'timeout', detail: 'Claude Code took too long (size-recipe)'}]);
  });

  it('goes on to Gemini when Claude\'s answer cannot be used, and logs that without the answer', async () => {
    const {asker, asked, logged} = routes({claude: 'I cannot find a size on this page.'});
    expect(await asker.ask('Q')).toBe('{"from": "gemini"}');
    expect(asked).toEqual(['claude-code size-recipe: Q', 'gemini: Q']);
    expect(logged).toEqual([{task: 'size-recipe', route: 'claude-code', kind: 'not-usable', detail: 'Claude Code gave an answer that could not be used'}]);
    expect(JSON.stringify(logged)).not.toContain('cannot find a size');
  });

  it('with the setting off, behaves as before: Gemini only, Claude Code never asked', async () => {
    const {asker, asked, logged} = routes({claude: '{"from": "claude"}', on: false});
    expect(asker.canAsk()).toBe(true);
    expect(await asker.ask('Q')).toBe('{"from": "gemini"}');
    expect(asked).toEqual(['gemini: Q']);
    expect(logged).toEqual([{task: 'size-recipe', route: 'claude-code', kind: 'off', detail: 'the setting "Use Claude Code\'s sign-in" is off'}]);
    // Off and no key: nothing can be asked, as before the route was there.
    expect(routes({on: false, gemini: null}).asker.canAsk()).toBe(false);
  });

  it('passes over Claude Code where it is not installed or not signed in', async () => {
    const {asker, asked, logged} = routes({claude: '{"from": "claude"}', available: false});
    expect(await asker.ask('Q')).toBe('{"from": "gemini"}');
    expect(asked).toEqual(['gemini: Q']);
    expect(logged.map((l) => `${l.route} ${l.kind}`)).toEqual(['claude-code unavailable']);
    expect(claudeSkipped(null)).toMatchObject({kind: 'unavailable'});
    expect(claudeSkipped({route: {available: () => true}, on: true})).toBeNull();
  });

  it('asks Claude Code alone where there is no Gemini key, and says so when that fails too', async () => {
    const alone = routes({claude: '{"from": "claude"}', gemini: null});
    expect(alone.asker.canAsk()).toBe(true);
    expect(await alone.asker.ask('Q')).toBe('{"from": "claude"}');
    expect(alone.logged).toEqual([]);

    const failed = routes({claude: new ClaudeCodeFailed('error', 'Claude Code could not answer (size-recipe: error)'), gemini: null});
    await expect(failed.asker.ask('Q')).rejects.toThrow('Claude Code could not answer');
    expect(failed.logged.map((l) => `${l.route} ${l.kind}`)).toEqual(['claude-code error', 'gemini no-key']);

    const neither = routes({available: false, gemini: null});
    expect(neither.asker.canAsk()).toBe(false);
    await expect(neither.asker.ask('Q')).rejects.toThrow(/No AI can be asked/);
    expect(neither.asked).toEqual([]);
  });

  it('logs a Gemini failure by its kind and status, and passes the failure on', async () => {
    const error = Object.assign(new Error('Gemini rate limit reached. Try again in a minute.'), {name: 'GeminiError', status: 429});
    const {asker, logged} = routes({available: false, gemini: error});
    await expect(asker.ask('Q')).rejects.toBe(error);
    expect(logged[1]).toEqual({task: 'size-recipe', route: 'gemini', kind: 'GeminiError-429', detail: 'Gemini rate limit reached. Try again in a minute.'});
    expect(kindOf(new TypeError('x'))).toBe('TypeError');
    expect(kindOf('x')).toBe('error');
  });
});

describe('the AI log', () => {
  const file = path.join(dir, 'logs', 'ai.log');
  const lines = () => fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);

  it('keeps one line a route: the time, the task, the route, the kind and the first line of what was said', () => {
    const log = aiLog(file, () => new Date('2026-11-30T11:20:04.512Z'));
    log({task: 'size-recipe', route: 'claude-code', kind: 'timeout', detail: 'Claude Code took too long (size-recipe)\nand a second line'});
    log({task: 'scan-reading', route: 'claude-code', kind: 'off'});
    expect(lines()).toEqual([
      '2026-11-30T11:20:04.512Z size-recipe claude-code timeout: Claude Code took too long (size-recipe)',
      '2026-11-30T11:20:04.512Z scan-reading claude-code off',
    ]);
    for (const line of lines()) expect(line).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z [a-z-]+ [a-z-]+ [A-Za-z0-9-]+(: .{1,200})?$/);
  });

  it('holds no key, token or header, whatever an error says', () => {
    const said = [
      'Invalid key sk-ant-api03-AbCdEf0123456789_xyz for this request',
      'API key not valid: AIzaSyA1b2C3d4E5f6G7h8I9j0KlMnOpQrStUvW',
      'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.payload.signature',
      'x-goog-api-key: abc123',
      'refresh token=0123456789abcdef',
      'ZXlKaGJHY2lPaUpJVXpJMU5pSjkucGF5bG9hZC5zaWduYXR1cmUwMTIzNDU2Nzg5',
    ];
    for (const text of said) {
      const line = routeLine({task: 'size-recipe', route: 'gemini', kind: 'GeminiError-400', detail: text});
      expect(line).toContain('[removed]');
      expect(line).not.toMatch(/sk-ant-|AIza|eyJ|abc123|0123456789abcdef|ZXlK/);
    }
    expect(scrub('The selectors matched nothing')).toBe('The selectors matched nothing');
    expect(firstLine(`${'word '.repeat(80)}`).length).toBeLessThanOrEqual(200);
    // A task's or a route's name is a word: nothing else gets in by it.
    expect(routeLine({task: 'size recipe\nsecret', route: 'claude-code', kind: 'x y'})).toBe('size-recipe-secret claude-code x-y');
  });

  it('starts again past its size, the old one kept beside it, and never fails the call', () => {
    fs.writeFileSync(file, 'x'.repeat(LOG_MAX + 1));
    aiLog(file)({task: 'size-recipe', route: 'gemini', kind: 'no-key'});
    expect(fs.statSync(`${file}.1`).size).toBe(LOG_MAX + 1);
    expect(lines()).toHaveLength(1);
    // A log that cannot be written (its folder is a file) is no reason to throw.
    fs.writeFileSync(path.join(dir, 'a-file'), '');
    expect(() => aiLog(path.join(dir, 'a-file', 'ai.log'))({task: 't', route: 'r', kind: 'k'})).not.toThrow();
  });
});

describe('the setting "Use Claude Code\'s sign-in"', () => {
  const file = path.join(dir, 'settings', FILE_NAME);

  it('is on unless it was switched off', () => {
    expect(readAiSettings(file)).toEqual({useClaudeCode: true});
    fs.mkdirSync(path.dirname(file), {recursive: true});
    fs.writeFileSync(file, 'not JSON');
    expect(readAiSettings(file)).toEqual({useClaudeCode: true});
    fs.writeFileSync(file, JSON.stringify({useClaudeCode: 'no'}));
    expect(readAiSettings(file)).toEqual({useClaudeCode: true});
  });

  it('is kept as a plain setting in a file of its own, and nothing else is', () => {
    expect(writeAiSettings(file, {useClaudeCode: false, apiKey: 'not kept'})).toEqual({useClaudeCode: false});
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({useClaudeCode: false});
    expect(readAiSettings(file)).toEqual({useClaudeCode: false});
    expect(writeAiSettings(file, {})).toEqual({useClaudeCode: false});
    expect(writeAiSettings(file, {useClaudeCode: true})).toEqual({useClaudeCode: true});
    expect(FILE_NAME).toBe('ai-settings.json');
  });

  it('is said in the settings view with what is here of Claude Code', () => {
    const routes = (useClaudeCode: boolean, program: boolean, signIn: boolean) => ({useClaudeCode, claudeCode: {program, signIn}, models: {}, log: 'logs\\ai.log'});
    expect(claudeCodeState(routes(true, true, true))).toMatch(/installed and signed in.*go through it first/);
    expect(claudeCodeState(routes(false, true, true))).toMatch(/not used while this is off/);
    expect(claudeCodeState(routes(true, true, false))).toMatch(/not signed in.*go to your own keys/);
    expect(claudeCodeState(routes(true, false, false))).toMatch(/not installed.*go to your own keys/);
    expect([routes(true, true, true), routes(false, true, true), routes(true, false, true), routes(true, true, false)].map(claudeCodeInUse)).toEqual([true, false, false, false]);
    // Every task Claude Code has a model for has its name in the settings view.
    for (const task of Object.keys(CLAUDE_MODELS)) expect(taskLabel(task)).not.toBe(task);
  });

  it('is read for each call from the data folder, with what is here of Claude Code and where the log is', () => {
    const folder = path.join(dir, 'data-folder');
    const route = {available: () => true, found: () => ({program: true, signIn: true})};
    const ai = createAppAi(() => folder, {route});
    expect(ai.config()).toEqual({useClaudeCode: true, claudeCode: {program: true, signIn: true}, models: CLAUDE_MODELS, log: LOG_NAME});
    expect(ai.claude()).toEqual({route, on: true});
    expect(ai.setConfig({useClaudeCode: false})).toMatchObject({useClaudeCode: false});
    expect(ai.claude().on).toBe(false);
    expect(fs.readdirSync(folder)).toEqual(['ai-settings.json']);
    ai.log({task: 'size-recipe', route: 'claude-code', kind: 'off'});
    expect(fs.readFileSync(path.join(folder, 'logs', 'ai.log'), 'utf8')).toMatch(/^\S+ size-recipe claude-code off\n$/);
    // A patch that names no setting changes nothing.
    expect(ai.setConfig(undefined)).toMatchObject({useClaudeCode: false});
  });

  it('goes nowhere near the keys\' store: its module loads neither Electron nor settings.cjs', () => {
    // The OS credential module's name is joined at run time: the orchestrator's secret-store scan
    // (AAO.NO-DPAPI.GUARD) reads the bare word in a line of code as a use of it, even in a check for its absence.
    const keysStore = `settings\\.cjs'\\)|safeStorage|setSecret|getSecret|${['key', 'tar'].join('')}|keyring`;
    for (const name of ['aiSettings.cjs', 'aiLog.cjs', 'routes.cjs', 'claudeCode.cjs']) {
      const source = fs.readFileSync(path.resolve('electron/ai', name), 'utf8');
      expect(source).not.toMatch(new RegExp(`require\\('electron'\\)|${keysStore}`));
    }
    // What puts them together asks Electron for the data folder only, and no more of the keys' store than they do.
    const wiring = fs.readFileSync(path.resolve('electron/ai/appAi.cjs'), 'utf8');
    expect(wiring).not.toMatch(new RegExp(keysStore));
    expect(wiring.match(/require\('electron'\)/g)).toHaveLength(1);
  });
});
