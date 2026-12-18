/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// AICP.AI-KEYS: the own keys typed into Settings. The locked file (electron/ai/keyStore.cjs: scrypt and AES-256-GCM,
// Node's own crypto), the services a key is set for (providers.cjs, asked through a stand-in fetch: no spec reaches a
// service), the keys put together (keys.cjs: a variable under the app's prefix wins, the order Settings lists, the
// passphrase asked once), the routes after Claude Code's sign-in (routes.cjs) and the app's prefix (identity.cjs,
// appAi.cjs). Every key here is a made-up string, never a real one; scrypt is made cheap so the specs stay quick.
import fs from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {afterAll, beforeEach, describe, expect, it} from 'vitest';

const require = createRequire(import.meta.url);

type Values = Record<string, string | null | undefined>;

interface StoreApi {
  path(): string;
  exists(): boolean;
  unlocked(): boolean;
  ids(): string[];
  unlock(passphrase: string): Promise<void>;
  lock(): void;
  get(id: string, field: string): string | null;
  save(id: string, fields: Record<string, string>): void;
  remove(id: string): void;
  removeAll(): void;
}

interface ProviderEntry {
  id: string;
  label: string;
  route: boolean;
  keyNote: string;
  dataNote: string;
  fields: Array<{name: string; secret: boolean; required: boolean; variables(prefix: string): string[]}>;
}

interface Call {
  url: string;
  init: {method?: string; headers?: Record<string, string>; body?: string};
}

type FakeFetch = (url: string, init?: Call['init']) => Promise<{ok: boolean; status: number; statusText: string; text(): Promise<string>}>;

interface ProvidersApi {
  PROVIDERS: ProviderEntry[];
  PRESETS: Array<{id: string; baseUrl: string | null; model: string | null}>;
  DEFAULT_ORDER: string[];
  provider(id: string): ProviderEntry | null;
  missing(id: string, values: Values): string | null;
  ask(id: string, values: Values, prompt: string, o?: {task?: string; fetch?: FakeFetch; timeout?: number}): Promise<string>;
  test(id: string, values: Values, o?: {fetch?: FakeFetch; timeout?: number}): Promise<{ok: boolean; message: string}>;
  ProviderError: new (kind: string, message: string, status?: number) => Error & {kind: string; status?: number};
}

interface KeyField {
  name: string;
  secret: boolean;
  source: string | null;
  set: boolean;
  value: string | null;
  ends: string | null;
  variable: string | null;
  variables: string[];
}

interface KeyEntry {
  id: string;
  label: string;
  state: string;
  lacking: string | null;
  keyNote: string;
  dataNote: string;
  fields: KeyField[];
}

interface KeysState {
  envPrefix: string;
  file: {exists: boolean; unlocked: boolean};
  notNow: boolean;
  order: string[];
  entries: KeyEntry[];
}

interface Route {
  route: string;
  ask?: (prompt: string) => Promise<string>;
  skipped?: {kind: string; detail: string};
}

interface Wanted {
  task: string;
  route: string;
  label: string;
}

interface AiKeys {
  envPrefix: string;
  state(): KeysState;
  order(): string[];
  routes(task: string, overrides?: Record<string, (prompt: string, values: Values) => Promise<string>>): Route[];
  valueNow(id: string, name: string): string | null;
  secret(id: string, task: string): Promise<string | null>;
  saved(id: string): boolean;
  unlock(passphrase: string): Promise<KeysState>;
  lock(): KeysState;
  save(id: string, input: Record<string, string>): KeysState;
  remove(id: string): KeysState;
  removeAll(): KeysState;
  setOrder(ids: string[]): KeysState;
  test(id: string): Promise<{ok: boolean; message: string}>;
  notNow(): KeysState;
  onWanted(listener: ((request: Wanted) => void) | null): void;
}

interface Entry {
  task: string;
  route: string;
  kind: string;
  detail?: string;
}

interface Asker {
  canAsk(): boolean;
  ask(prompt: string): Promise<string>;
}

const {createKeyStore, FILE_NAME, FORMAT, SCRYPT, MIN_PASSPHRASE} = require('../../electron/ai/keyStore.cjs') as {
  createKeyStore: (file: string | (() => string), o?: {scrypt?: object}) => StoreApi;
  FILE_NAME: string;
  FORMAT: string;
  SCRYPT: object;
  MIN_PASSPHRASE: number;
};
const providers = require('../../electron/ai/providers.cjs') as ProvidersApi;
const {PROVIDERS, PRESETS, DEFAULT_ORDER, provider, missing, ask, test, ProviderError} = providers;
const {createAiKeys} = require('../../electron/ai/keys.cjs') as {createAiKeys: (o: object) => AiKeys};
const {textAsker, NO_ROUTE} = require('../../electron/ai/routes.cjs') as {
  textAsker: (o: {task: string; claude?: object | null; routes?: Route[] | null; log?: (entry: Entry) => void}) => Asker;
  NO_ROUTE: string;
};
const aiSettings = require('../../electron/ai/aiSettings.cjs') as {
  readAiSettings(file: string): {useClaudeCode: boolean};
  writeAiSettings(file: string, patch: object): object;
  readKeySettings(file: string): {order: string[] | null; fields: Record<string, Record<string, string>>};
  writeKeySettings(file: string, patch: object): object;
};
const IDENTITY = require.resolve('../../electron/identity.cjs');
const appAi = require('../../electron/ai/appAi.cjs') as {
  appEnvPrefix(): string;
  createAppAi(dataFolder: () => string, o?: object): {keys(): AiKeys; keyRoutes(task: string): Route[]};
  LOCKED_FILE: string;
};

const CHEAP = {N: 1024, r: 8, p: 1};
const PASSPHRASE = 'a made-up passphrase';
const GEMINI_KEY = 'madeup-gemini-key-0001';
const ANTHROPIC_KEY = 'madeup-anthropic-key-0002';
const AZURE_KEY = 'madeup-azure-key-0003';
const GITHUB_TOKEN = 'madeup-github-token-0004';
const COMPATIBLE_KEY = 'madeup-compatible-key-0005';
const MAPS_KEY = 'madeup-maps-key-0006';
const KEYS = [GEMINI_KEY, ANTHROPIC_KEY, AZURE_KEY, GITHUB_TOKEN, COMPATIBLE_KEY, MAPS_KEY];

const dir = path.resolve('.checks', `test-ai-keys-${process.pid}`);
afterAll(() => fs.rmSync(dir, {recursive: true, force: true}));
let cases = 0;
/** A folder of its own for each case. */
const fresh = () => path.join(dir, `case-${++cases}`);

/** A stand-in for fetch: each call's URL and init, in order, answered by `answer`. */
function fakeFetch(answer: (url: string) => {status?: number; body?: unknown} | Error) {
  const calls: Call[] = [];
  const fetch: FakeFetch = async (url, init = {}) => {
    calls.push({url, init});
    const said = answer(url);
    if (said instanceof Error) throw said;
    const status = said.status ?? 200;
    const text = typeof said.body === 'string' ? said.body : JSON.stringify(said.body ?? {});
    return {ok: status >= 200 && status < 300, status, statusText: '', text: async () => text};
  };
  return {fetch, calls};
}

/** The own keys over a fresh folder. */
function keysIn(o: {env?: Record<string, string>; fetch?: FakeFetch; envPrefix?: string; unlockWait?: number} = {}) {
  const folder = fresh();
  const keys = createAiKeys({
    envPrefix: o.envPrefix ?? 'ZZTEST',
    settingsFile: path.join(folder, 'ai-settings.json'),
    lockedFile: path.join(folder, FILE_NAME),
    env: o.env ?? {},
    fetch: o.fetch,
    scrypt: CHEAP,
    unlockWait: o.unlockWait,
  });
  return {keys, folder};
}

const entryOf = (state: KeysState, id: string) => state.entries.find((entry) => entry.id === id)!;
const fieldOf = (state: KeysState, id: string, name: string) => entryOf(state, id).fields.find((field) => field.name === name)!;

/** Own keys with the Anthropic key saved in a locked file. */
async function lockedAnthropic(o: Parameters<typeof keysIn>[0] = {}) {
  const made = keysIn(o);
  await made.keys.unlock(PASSPHRASE);
  made.keys.save('anthropic', {apiKey: ANTHROPIC_KEY});
  made.keys.lock();
  return made;
}

describe('the locked keys file (electron/ai/keyStore.cjs)', () => {
  it('costs scrypt 2^15 rounds of 8 blocks by default, and wants a passphrase of 8 characters for a new file', () => {
    expect(SCRYPT).toEqual({N: 2 ** 15, r: 8, p: 1});
    expect(MIN_PASSPHRASE).toBe(8);
    expect(FILE_NAME).toBe('keys.locked');
  });

  it('makes the file with a first passphrase, holds a saved key only encrypted, and opens again with that passphrase', async () => {
    const file = path.join(fresh(), FILE_NAME);
    const store = createKeyStore(file, {scrypt: CHEAP});
    expect(store.exists()).toBe(false);
    await store.unlock(PASSPHRASE);
    expect(store.exists()).toBe(true);
    store.save('gemini', {apiKey: GEMINI_KEY});
    expect(store.get('gemini', 'apiKey')).toBe(GEMINI_KEY);

    const text = fs.readFileSync(file, 'utf8');
    expect(text).not.toContain(GEMINI_KEY);
    expect(text).not.toContain(PASSPHRASE);
    expect(JSON.parse(text)).toMatchObject({format: FORMAT, version: 1, ids: ['gemini'], kdf: {name: 'scrypt', ...CHEAP}, cipher: {name: 'aes-256-gcm'}});

    const again = createKeyStore(file, {scrypt: CHEAP});
    expect(again.unlocked()).toBe(false);
    expect(again.ids()).toEqual(['gemini']);
    expect(again.get('gemini', 'apiKey')).toBeNull();
    await again.unlock(PASSPHRASE);
    expect(again.get('gemini', 'apiKey')).toBe(GEMINI_KEY);
  });

  it('stays locked on a wrong passphrase, and makes no file with a short first one or none', async () => {
    const file = path.join(fresh(), FILE_NAME);
    const store = createKeyStore(file, {scrypt: CHEAP});
    await expect(store.unlock('')).rejects.toMatchObject({kind: 'no-passphrase'});
    await expect(store.unlock('short')).rejects.toMatchObject({kind: 'short-passphrase'});
    expect(store.exists()).toBe(false);
    await store.unlock(PASSPHRASE);
    store.save('anthropic', {apiKey: ANTHROPIC_KEY});

    const other = createKeyStore(file, {scrypt: CHEAP});
    await expect(other.unlock('not the passphrase')).rejects.toMatchObject({kind: 'wrong-passphrase', message: 'That passphrase does not open the keys\' file.'});
    expect(other.unlocked()).toBe(false);
    expect(() => other.save('anthropic', {apiKey: 'madeup-other-0007'})).toThrow('Unlock the keys first.');
    expect(() => other.remove('anthropic')).toThrow('Unlock the keys first.');
  });

  it('does not open a file whose plain header was changed, and says one it cannot read is unreadable', async () => {
    const file = path.join(fresh(), FILE_NAME);
    const store = createKeyStore(file, {scrypt: CHEAP});
    await store.unlock(PASSPHRASE);
    store.save('gemini', {apiKey: GEMINI_KEY});
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    fs.writeFileSync(file, JSON.stringify({...data, ids: ['gemini', 'street-view']}));
    await expect(createKeyStore(file, {scrypt: CHEAP}).unlock(PASSPHRASE)).rejects.toMatchObject({kind: 'wrong-passphrase'});

    fs.writeFileSync(file, 'not the keys');
    const broken = createKeyStore(file, {scrypt: CHEAP});
    await expect(broken.unlock(PASSPHRASE)).rejects.toMatchObject({kind: 'unreadable'});
    expect(broken.ids()).toEqual([]);
  });

  it('drops a field saved empty and an entry left without one; lock forgets, removeAll deletes the file', async () => {
    const store = createKeyStore(path.join(fresh(), FILE_NAME), {scrypt: CHEAP});
    await store.unlock(PASSPHRASE);
    store.save('azure-openai', {apiKey: AZURE_KEY});
    store.save('gemini', {apiKey: GEMINI_KEY});
    expect(store.ids()).toEqual(['azure-openai', 'gemini']);
    store.save('gemini', {apiKey: ''});
    expect(store.ids()).toEqual(['azure-openai']);
    store.remove('azure-openai');
    expect(store.ids()).toEqual([]);

    store.save('gemini', {apiKey: GEMINI_KEY});
    store.lock();
    expect(store.unlocked()).toBe(false);
    expect(store.get('gemini', 'apiKey')).toBeNull();
    expect(store.ids()).toEqual(['gemini']);
    store.removeAll();
    expect(store.exists()).toBe(false);
    expect(store.ids()).toEqual([]);
  });

  it('asks nothing but Node\'s own crypto and files: no OS key store, no other program\'s secrets', () => {
    const requires = (file: string) => [...fs.readFileSync(path.resolve(file), 'utf8').matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)].map((found) => found[1]);
    expect(requires('electron/ai/keyStore.cjs').sort()).toEqual(['node:crypto', 'node:fs', 'node:path']);
    for (const file of ['electron/ai/keys.cjs', 'electron/ai/providers.cjs']) expect(requires(file).every((name) => name.startsWith('./'))).toBe(true);
  });
});

describe('the services an own key is set for (electron/ai/providers.cjs)', () => {
  it('offers the entries of AICP.AI-KEYS Q2 in their order, Street View last and no route, each with its two notes', () => {
    expect(PROVIDERS.map((entry) => entry.id)).toEqual(['gemini', 'anthropic', 'azure-openai', 'github-models', 'openai-compatible', 'ollama', 'street-view']);
    expect(DEFAULT_ORDER).toEqual(['gemini', 'anthropic', 'azure-openai', 'github-models', 'openai-compatible', 'ollama']);
    expect(PRESETS.map((entry) => entry.id)).toEqual(['openai', 'openrouter', 'mistral', 'groq', 'other']);
    for (const entry of PROVIDERS) {
      expect(entry.keyNote.length).toBeGreaterThan(10);
      expect(entry.dataNote.length).toBeGreaterThan(10);
    }
  });

  it('names each field\'s variables under the app\'s prefix, Gemini and Street View keeping today\'s after it', () => {
    const variables = (id: string, name: string) => provider(id)!.fields.find((field) => field.name === name)!.variables('AICP');
    expect(variables('gemini', 'apiKey')).toEqual(['AICP_GEMINI_API_KEY', 'GEMINI_API_KEY']);
    expect(variables('street-view', 'apiKey')).toEqual(['AICP_GOOGLE_MAPS_API_KEY', 'GOOGLE_MAPS_API_KEY']);
    expect(variables('anthropic', 'apiKey')).toEqual(['AICP_ANTHROPIC_API_KEY']);
    expect(variables('azure-openai', 'endpoint')).toEqual(['AICP_AZURE_OPENAI_ENDPOINT']);
    expect(variables('github-models', 'token')).toEqual(['AICP_GITHUB_MODELS_TOKEN']);
    expect(variables('openai-compatible', 'apiKey')).toEqual(['AICP_AI_API_KEY']);
    expect(variables('ollama', 'model')).toEqual(['AICP_OLLAMA_MODEL']);
  });

  it('says what an entry still lacks', () => {
    expect(missing('gemini', {apiKey: GEMINI_KEY})).toBeNull();
    expect(missing('azure-openai', {apiKey: AZURE_KEY})).toBe('endpoint and deployment');
    expect(missing('openai-compatible', {apiKey: COMPATIBLE_KEY})).toBeNull();
    expect(missing('openai-compatible', {preset: 'groq'})).toBe('the key');
    expect(missing('openai-compatible', {preset: 'other', apiKey: COMPATIBLE_KEY})).toBe('the base URL');
    expect(missing('openai-compatible', {preset: 'other', apiKey: COMPATIBLE_KEY, baseUrl: 'https://llm.example/v1'})).toBe('the model');
    expect(missing('ollama', {})).toBe('model');
  });

  it('asks each service over HTTP, its key in a header only', async () => {
    const {fetch, calls} = fakeFetch((url) => {
      if (url.includes('generativelanguage')) return {body: {candidates: [{content: {parts: [{text: 'from '}, {text: 'gemini'}]}}]}};
      if (url.includes('anthropic')) return {body: {content: [{type: 'text', text: 'from anthropic'}]}};
      if (url.endsWith('/api/chat')) return {body: {message: {content: 'from ollama'}}};
      return {body: {choices: [{message: {content: 'from a chat'}}]}};
    });
    expect(await ask('gemini', {apiKey: GEMINI_KEY, model: null}, 'Q', {fetch})).toBe('from gemini');
    expect(await ask('anthropic', {apiKey: ANTHROPIC_KEY}, 'Q', {task: 'size-recipe', fetch})).toBe('from anthropic');
    expect(await ask('azure-openai', {endpoint: 'https://res.openai.azure.com/', deployment: 'dep one', apiKey: AZURE_KEY}, 'Q', {fetch})).toBe('from a chat');
    expect(await ask('github-models', {token: GITHUB_TOKEN}, 'Q', {fetch})).toBe('from a chat');
    expect(await ask('openai-compatible', {preset: 'openrouter', apiKey: COMPATIBLE_KEY}, 'Q', {fetch})).toBe('from a chat');
    expect(await ask('ollama', {model: 'llama3.2'}, 'Q', {fetch})).toBe('from ollama');

    expect(calls.map((call) => call.url)).toEqual([
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
      'https://api.anthropic.com/v1/messages',
      'https://res.openai.azure.com/openai/deployments/dep%20one/chat/completions?api-version=2024-10-21',
      'https://models.github.ai/inference/chat/completions',
      'https://openrouter.ai/api/v1/chat/completions',
      'http://localhost:11434/api/chat',
    ]);
    expect(calls[0].init.headers?.['x-goog-api-key']).toBe(GEMINI_KEY);
    expect(calls[1].init.headers?.['x-api-key']).toBe(ANTHROPIC_KEY);
    expect(JSON.parse(calls[1].init.body!).model).toBe('claude-haiku-4-5');
    expect(calls[2].init.headers?.['api-key']).toBe(AZURE_KEY);
    expect(calls[3].init.headers?.authorization).toBe(`Bearer ${GITHUB_TOKEN}`);
    expect(JSON.parse(calls[4].init.body!).model).toBe('openai/gpt-4.1-mini');
    expect(calls[5].init.headers).not.toHaveProperty('authorization');
    expect(JSON.parse(calls[5].init.body!)).toMatchObject({model: 'llama3.2', stream: false});
    for (const call of calls) for (const key of KEYS) expect(call.url).not.toContain(key);
  });

  it('never puts a key into an error, even where the service repeats it', async () => {
    const refused = fakeFetch(() => ({status: 401, body: {error: {message: `Invalid key ${ANTHROPIC_KEY} given`}}}));
    const error = await ask('anthropic', {apiKey: ANTHROPIC_KEY}, 'Q', {fetch: refused.fetch}).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ProviderError);
    expect(error).toMatchObject({kind: 'refused', status: 401});
    expect((error as Error).message).toContain('[key]');
    expect((error as Error).message).not.toContain(ANTHROPIC_KEY);

    const down = fakeFetch(() => new Error(`connect failed for ${GEMINI_KEY}`));
    const unreachable = await ask('gemini', {apiKey: GEMINI_KEY}, 'Q', {fetch: down.fetch}).catch((caught: unknown) => caught);
    expect(unreachable).toMatchObject({kind: 'unreachable'});
    expect((unreachable as Error).message).not.toContain(GEMINI_KEY);

    const slow = fakeFetch(() => Object.assign(new Error('aborted'), {name: 'TimeoutError'}));
    await expect(ask('github-models', {token: GITHUB_TOKEN}, 'Q', {fetch: slow.fetch})).rejects.toMatchObject({kind: 'timeout'});
    const limited = fakeFetch(() => ({status: 429, body: 'slow down'}));
    await expect(ask('gemini', {apiKey: GEMINI_KEY}, 'Q', {fetch: limited.fetch})).rejects.toMatchObject({kind: 'rate-limit', status: 429});
    await expect(ask('street-view', {apiKey: MAPS_KEY}, 'Q', {fetch: limited.fetch})).rejects.toMatchObject({kind: 'not-a-route'});
    await expect(ask('azure-openai', {apiKey: AZURE_KEY}, 'Q', {fetch: limited.fetch})).rejects.toMatchObject({kind: 'incomplete'});
  });

  it('tests an entry with one small call and says how it went, never the key', async () => {
    const {fetch, calls} = fakeFetch((url) => {
      if (url.includes('streetview')) return {body: {status: 'REQUEST_DENIED', error_message: `The key ${MAPS_KEY} is not allowed this API.`}};
      if (url.endsWith('/models')) return {body: {data: [{id: 'gpt-4.1-mini'}]}};
      if (url.endsWith('/api/tags')) return {body: {models: [{name: 'llama3.2:latest'}]}};
      return {body: {}};
    });
    expect(await test('gemini', {apiKey: GEMINI_KEY}, {fetch})).toEqual({ok: true, message: 'The key works, and gemini-2.5-flash answers to it.'});
    expect(calls[0].url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash');
    expect(await test('openai-compatible', {preset: 'openai', apiKey: COMPATIBLE_KEY}, {fetch})).toEqual({ok: true, message: 'The key works, and gpt-4.1-mini is offered.'});
    expect((await test('openai-compatible', {preset: 'openai', apiKey: COMPATIBLE_KEY, model: 'gpt-made-up'}, {fetch})).message).toMatch(/not among the models/);
    expect(await test('ollama', {model: 'llama3.2'}, {fetch})).toEqual({ok: true, message: 'Ollama answers, and has llama3.2.'});
    expect(await test('ollama', {model: 'qwen3'}, {fetch})).toEqual({ok: false, message: 'Ollama answers but does not have qwen3: ollama pull qwen3.'});
    expect(await test('anthropic', {}, {fetch})).toEqual({ok: false, message: 'Not set yet: api key.'});

    const street = await test('street-view', {apiKey: MAPS_KEY}, {fetch});
    expect(street.ok).toBe(false);
    expect(street.message).toMatch(/^Google answered REQUEST_DENIED/);
    expect(street.message).not.toContain(MAPS_KEY);
    expect(calls.find((call) => call.url.includes('streetview'))?.url).toContain('/maps/api/streetview/metadata?');

    const refused = fakeFetch(() => ({status: 403, body: {error: {message: `bad token ${GITHUB_TOKEN}`}}}));
    const result = await test('github-models', {token: GITHUB_TOKEN}, {fetch: refused.fetch});
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/403/);
    expect(result.message).not.toContain(GITHUB_TOKEN);
  });
});

describe('the own keys put together (electron/ai/keys.cjs)', () => {
  it('reads the variables under the prefix the app passes, and refuses one not in capitals', () => {
    const env = {ZZTEST_ANTHROPIC_API_KEY: ANTHROPIC_KEY, OTHER_ANTHROPIC_API_KEY: 'madeup-other-0008'};
    const {keys} = keysIn({env, envPrefix: 'ZZTEST_'});
    expect(keys.envPrefix).toBe('ZZTEST');
    expect(keys.valueNow('anthropic', 'apiKey')).toBe(ANTHROPIC_KEY);
    expect(keysIn({env, envPrefix: 'OTHER'}).keys.valueNow('anthropic', 'apiKey')).toBe('madeup-other-0008');
    expect(keysIn({env, envPrefix: 'NONE'}).keys.valueNow('anthropic', 'apiKey')).toBeNull();
    for (const bad of ['', 'aicp', '1AICP', 'AI-CP']) expect(() => keysIn({envPrefix: bad})).toThrow(TypeError);
  });

  it('still reads GEMINI_API_KEY and GOOGLE_MAPS_API_KEY, the prefixed name first, and says where a key came from', () => {
    const {keys} = keysIn({env: {GEMINI_API_KEY: GEMINI_KEY, GOOGLE_MAPS_API_KEY: MAPS_KEY}});
    expect(keys.valueNow('gemini', 'apiKey')).toBe(GEMINI_KEY);
    expect(keys.valueNow('street-view', 'apiKey')).toBe(MAPS_KEY);
    expect(fieldOf(keys.state(), 'gemini', 'apiKey')).toMatchObject({source: 'variable', variable: 'GEMINI_API_KEY', set: true, value: null, ends: null});
    expect(JSON.stringify(keys.state())).not.toContain(GEMINI_KEY);
    const both = keysIn({env: {GEMINI_API_KEY: GEMINI_KEY, ZZTEST_GEMINI_API_KEY: 'madeup-prefixed-0009'}}).keys;
    expect(both.valueNow('gemini', 'apiKey')).toBe('madeup-prefixed-0009');
  });

  it('saves a key into the locked file only once it is open, write-only, and never shows it back', async () => {
    const {keys, folder} = keysIn();
    expect(() => keys.save('gemini', {apiKey: GEMINI_KEY})).toThrow('Choose a passphrase for the keys\' file first.');
    await keys.unlock(PASSPHRASE);
    let state = keys.save('gemini', {apiKey: ` ${GEMINI_KEY} `, model: 'gemini-2.5-pro'});
    expect(entryOf(state, 'gemini').state).toBe('ready');
    expect(fieldOf(state, 'gemini', 'apiKey')).toMatchObject({source: 'file', set: true, value: null, ends: GEMINI_KEY.slice(-4)});
    expect(fieldOf(state, 'gemini', 'model')).toMatchObject({source: 'settings', value: 'gemini-2.5-pro'});
    expect(JSON.stringify(state)).not.toContain(GEMINI_KEY);

    // An empty key field leaves the saved key as it is: the fields are write-only.
    keys.save('gemini', {apiKey: '', model: 'gemini-2.5-pro'});
    expect(keys.valueNow('gemini', 'apiKey')).toBe(GEMINI_KEY);
    expect(() => keys.save('gemini', {apiKey: 'madeup with spaces'})).toThrow(/space or a line break/);
    const settings = fs.readFileSync(path.join(folder, 'ai-settings.json'), 'utf8');
    expect(settings).toContain('gemini-2.5-pro');
    expect(settings).not.toContain(GEMINI_KEY);
    expect(fs.readFileSync(path.join(folder, FILE_NAME), 'utf8')).not.toContain(GEMINI_KEY);

    state = keys.lock();
    expect(entryOf(state, 'gemini').state).toBe('locked');
    expect(fieldOf(state, 'gemini', 'apiKey')).toMatchObject({source: 'file', set: true, ends: null});
    expect(keys.valueNow('gemini', 'apiKey')).toBeNull();
    expect(keys.saved('gemini')).toBe(true);
    expect(() => keys.save('gemini', {apiKey: 'madeup-new-0010'})).toThrow('Unlock the keys first.');
    // A plain field needs no passphrase.
    state = keys.save('azure-openai', {endpoint: 'https://res.openai.azure.com', deployment: 'gpt-4o'});
    expect(entryOf(state, 'azure-openai')).toMatchObject({state: 'incomplete', lacking: 'key'});
  });

  it('lets a variable win over a saved key', async () => {
    const env: Record<string, string> = {};
    const {keys} = keysIn({env});
    await keys.unlock(PASSPHRASE);
    keys.save('anthropic', {apiKey: ANTHROPIC_KEY});
    env.ZZTEST_ANTHROPIC_API_KEY = 'madeup-variable-0011';
    expect(keys.valueNow('anthropic', 'apiKey')).toBe('madeup-variable-0011');
    expect(fieldOf(keys.state(), 'anthropic', 'apiKey')).toMatchObject({source: 'variable', variable: 'ZZTEST_ANTHROPIC_API_KEY', ends: null});
  });

  it('gives the routes in the order Settings lists them, which can be changed', () => {
    const {keys} = keysIn({env: {GEMINI_API_KEY: GEMINI_KEY, ZZTEST_OLLAMA_MODEL: 'llama3.2', ZZTEST_GITHUB_MODELS_TOKEN: GITHUB_TOKEN}});
    expect(keys.order()).toEqual(DEFAULT_ORDER);
    expect(keys.routes('size-recipe').map((route) => route.route)).toEqual(['gemini', 'github-models', 'ollama']);
    const state = keys.setOrder(['ollama', 'made-up', 'gemini', 'ollama']);
    expect(state.order).toEqual(['ollama', 'gemini', 'anthropic', 'azure-openai', 'github-models', 'openai-compatible']);
    expect(keys.routes('size-recipe').map((route) => route.route)).toEqual(['ollama', 'gemini', 'github-models']);
  });

  it('passes over a route that is not set, and says why one that is set cannot be asked', async () => {
    const {keys} = await lockedAnthropic({env: {ZZTEST_AZURE_OPENAI_API_KEY: AZURE_KEY}});
    const routes = keys.routes('size-recipe');
    expect(routes.map(({route, skipped}) => [route, skipped?.kind])).toEqual([
      ['anthropic', 'locked'],
      ['azure-openai', 'incomplete'],
    ]);
    expect(routes[1].skipped?.detail).toBe('Azure OpenAI lacks endpoint and deployment');
  });

  it('asks the window for the passphrase once when a locked key is wanted, and goes on once it is typed', async () => {
    const {fetch, calls} = fakeFetch(() => ({body: {content: [{type: 'text', text: 'from anthropic'}]}}));
    const {keys} = await lockedAnthropic({fetch});
    const wanted: Wanted[] = [];
    keys.onWanted((request) => void wanted.push(request));
    const [route] = keys.routes('size-recipe');
    expect(route.route).toBe('anthropic');
    const answer = route.ask!('Q');
    const key = keys.secret('anthropic', 'room-image');
    expect(wanted).toEqual([{task: 'size-recipe', route: 'anthropic', label: 'Anthropic API'}]);
    await keys.unlock(PASSPHRASE);
    expect(await answer).toBe('from anthropic');
    expect(await key).toBe(ANTHROPIC_KEY);
    expect(calls[0].init.headers?.['x-api-key']).toBe(ANTHROPIC_KEY);
  });

  it('goes on without the file after "Not now", until the keys are unlocked', async () => {
    const {keys} = await lockedAnthropic();
    keys.onWanted(() => {});
    const [route] = keys.routes('size-recipe');
    const answer = route.ask!('Q');
    const key = keys.secret('anthropic', 'room-image');
    keys.notNow();
    await expect(answer).rejects.toMatchObject({kind: 'locked'});
    expect(await key).toBeNull();
    expect(keys.state().notNow).toBe(true);
    expect(keys.routes('size-recipe')[0]).toMatchObject({route: 'anthropic', skipped: {kind: 'locked'}});
    expect(await keys.secret('anthropic', 'room-image')).toBeNull();
    await keys.unlock(PASSPHRASE);
    expect(keys.state().notNow).toBe(false);
    expect(await keys.secret('anthropic', 'room-image')).toBe(ANTHROPIC_KEY);
  });

  it('asks nothing without a window, and stops waiting for the passphrase after a while', async () => {
    const {keys} = await lockedAnthropic({unlockWait: 20});
    expect(await keys.secret('anthropic', 'room-image')).toBeNull();
    keys.onWanted(() => {});
    expect(await keys.secret('anthropic', 'room-image')).toBeNull();
    keys.onWanted(() => {
      throw new Error('no window');
    });
    expect(await keys.secret('anthropic', 'room-image')).toBeNull();
  });

  it('deletes an entry, and every saved key with the file, the plain fields staying', async () => {
    const {keys, folder} = keysIn();
    await keys.unlock(PASSPHRASE);
    keys.save('azure-openai', {endpoint: 'https://res.openai.azure.com', deployment: 'gpt-4o', apiKey: AZURE_KEY});
    keys.save('gemini', {apiKey: GEMINI_KEY, model: 'gemini-2.5-pro'});
    expect(entryOf(keys.state(), 'azure-openai').state).toBe('ready');
    keys.lock();
    expect(() => keys.remove('azure-openai')).toThrow('Unlock the keys first.');
    await keys.unlock(PASSPHRASE);
    let state = keys.remove('azure-openai');
    expect(entryOf(state, 'azure-openai').state).toBe('not-set');
    expect(keys.saved('azure-openai')).toBe(false);
    expect(keys.saved('gemini')).toBe(true);

    state = keys.removeAll();
    expect(state.file).toEqual({exists: false, unlocked: false});
    expect(fs.existsSync(path.join(folder, FILE_NAME))).toBe(false);
    expect(fieldOf(state, 'gemini', 'model').value).toBe('gemini-2.5-pro');
    expect(entryOf(state, 'gemini')).toMatchObject({state: 'incomplete', lacking: 'api key'});
    expect(() => keys.remove('made-up')).toThrow(TypeError);
  });

  it('tests an entry with what it has, and asks for the keys to be unlocked where its key is locked', async () => {
    const {fetch} = fakeFetch(() => ({body: {}}));
    const {keys} = keysIn({fetch});
    await keys.unlock(PASSPHRASE);
    keys.save('gemini', {apiKey: GEMINI_KEY});
    expect(await keys.test('gemini')).toEqual({ok: true, message: 'The key works, and gemini-2.5-flash answers to it.'});
    keys.lock();
    expect(await keys.test('gemini')).toEqual({ok: false, message: 'Unlock the keys first.'});
  });

  it('asks a route the caller\'s own way where it passes one, with the entry\'s fields', async () => {
    const {keys} = keysIn({env: {GEMINI_API_KEY: GEMINI_KEY}});
    const seen: Values[] = [];
    const [route] = keys.routes('size-recipe', {gemini: async (prompt, values) => (seen.push(values), `teacher: ${prompt}`)});
    expect(await route.ask!('Q')).toBe('teacher: Q');
    expect(seen).toEqual([{apiKey: GEMINI_KEY, model: null}]);
  });
});

describe('the own keys\' routes after Claude Code\'s sign-in (electron/ai/routes.cjs)', () => {
  const offline = {route: null, on: true};

  it('tries the routes in order, logging each passed over, failed or not usable', async () => {
    const logged: Entry[] = [];
    const asker = textAsker({
      task: 'size-recipe',
      claude: offline,
      routes: [
        {route: 'anthropic', skipped: {kind: 'locked', detail: 'the keys\' file is locked'}},
        {
          route: 'gemini',
          ask: async () => {
            throw new ProviderError('rate-limit', 'Gemini answered 429: slow down', 429);
          },
        },
        {route: 'github-models', ask: async () => ''},
        {route: 'ollama', ask: async (prompt) => `ollama: ${prompt}`},
      ],
      log: (entry) => logged.push(entry),
    });
    expect(asker.canAsk()).toBe(true);
    expect(await asker.ask('Q')).toBe('ollama: Q');
    expect(logged.map(({route, kind}) => `${route} ${kind}`)).toEqual(['claude-code unavailable', 'anthropic locked', 'gemini rate-limit', 'github-models not-usable']);
  });

  it('tells a call with no route at all so, and throws the last error where every route failed', async () => {
    const logged: Entry[] = [];
    const none = textAsker({task: 'size-recipe', claude: offline, routes: [], log: (entry) => logged.push(entry)});
    expect(none.canAsk()).toBe(false);
    await expect(none.ask('Q')).rejects.toThrow(NO_ROUTE);
    expect(logged.map(({route, kind}) => `${route} ${kind}`)).toEqual(['claude-code unavailable', 'own-keys no-key']);

    const failing = textAsker({
      task: 'size-recipe',
      claude: offline,
      routes: [{route: 'ollama', ask: async () => Promise.reject(new ProviderError('unreachable', 'Ollama could not be reached: ECONNREFUSED'))}],
    });
    await expect(failing.ask('Q')).rejects.toThrow('Ollama could not be reached: ECONNREFUSED');
  });
});

describe('the own keys\' plain part of ai-settings.json (electron/ai/aiSettings.cjs)', () => {
  it('keeps the order and the plain fields when the sign-in setting changes, and drops an entry\'s fields', () => {
    const file = path.join(fresh(), 'ai-settings.json');
    aiSettings.writeKeySettings(file, {order: ['ollama', 'gemini']});
    aiSettings.writeKeySettings(file, {fields: {id: 'azure-openai', values: {endpoint: ' https://res.openai.azure.com ', deployment: 'gpt-4o'}}});
    aiSettings.writeAiSettings(file, {useClaudeCode: false});
    expect(aiSettings.readAiSettings(file)).toEqual({useClaudeCode: false});
    expect(aiSettings.readKeySettings(file)).toEqual({order: ['ollama', 'gemini'], fields: {'azure-openai': {endpoint: 'https://res.openai.azure.com', deployment: 'gpt-4o'}}});
    aiSettings.writeKeySettings(file, {fields: {id: 'azure-openai', values: {deployment: ''}}});
    expect(aiSettings.readKeySettings(file).fields).toEqual({'azure-openai': {endpoint: 'https://res.openai.azure.com'}});
    aiSettings.writeKeySettings(file, {drop: 'azure-openai'});
    expect(aiSettings.readKeySettings(file)).toEqual({order: ['ollama', 'gemini'], fields: {}});
    expect(aiSettings.readAiSettings(file)).toEqual({useClaudeCode: false});
  });
});

describe('the app\'s prefix for the keys\' variables (identity.cjs aiEnvPrefix, appAi.cjs)', () => {
  const SHED = {name: 'SHED.IO', appId: 'io.shed.app', dataFolder: 'shed-io', title: 'SHED.IO', mcpName: 'shed-io', envPrefix: 'SHEDIO'};
  type Identity = {registerAppIdentity(app: object): {aiEnvPrefix?: string}};
  beforeEach(() => {
    delete require.cache[IDENTITY];
  });

  it('is the identity\'s aiEnvPrefix, else its envPrefix, else BLOKCORE without an identity', () => {
    const identity = require(IDENTITY) as Identity;
    expect(appAi.appEnvPrefix()).toBe('BLOKCORE');
    identity.registerAppIdentity(SHED);
    expect(appAi.appEnvPrefix()).toBe('SHEDIO');
    expect(identity.registerAppIdentity({...SHED, aiEnvPrefix: 'SHED'}).aiEnvPrefix).toBe('SHED');
    expect(appAi.appEnvPrefix()).toBe('SHED');
  });

  it('refuses an aiEnvPrefix that is not in capitals', () => {
    const identity = require(IDENTITY) as Identity;
    for (const bad of ['shed', 'SH-ED', '9SHED', 7]) expect(() => identity.registerAppIdentity({...SHED, aiEnvPrefix: bad})).toThrow(/aiEnvPrefix is in capitals/);
  });

  it('is passed to the keys by createAppAi, which keeps the locked file in the data folder', async () => {
    const folder = fresh();
    const made = appAi.createAppAi(() => folder, {envPrefix: 'ZZAPP', env: {ZZAPP_ANTHROPIC_API_KEY: ANTHROPIC_KEY}, scrypt: CHEAP});
    expect(made.keys().envPrefix).toBe('ZZAPP');
    expect(made.keyRoutes('size-recipe').map((route) => route.route)).toEqual(['anthropic']);
    await made.keys().unlock(PASSPHRASE);
    expect(fs.existsSync(path.join(folder, appAi.LOCKED_FILE))).toBe(true);
  });
});
