/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * AICP.AI-KEYS: the services an own key can be set for in Settings, and how
 * each is asked a text question or tested. Plain HTTP through fetch (passed in,
 * so the specs never reach a service); no SDK, nothing of Electron.
 *
 * Each entry says what it needs (its fields: the secret ones go to the locked
 * file, keyStore.cjs, the plain ones to ai-settings.json), which environment
 * variables stand in for a field (keys.cjs reads them, and a variable wins over
 * the file), and two notes for the screen: what the key should be, and what
 * the service does with what is sent (no guard: the person decides).
 *
 * A key goes into a request's header (or, for Street View, its query, as
 * Google takes it) and nowhere else: an error's message has every value it was
 * given struck out, and what still looks like a secret too (aiLog.cjs's scrub).
 */

'use strict';

const {scrub} = require('./aiLog.cjs');

const GEMINI = 'gemini';
const ANTHROPIC = 'anthropic';
const AZURE_OPENAI = 'azure-openai';
const GITHUB_MODELS = 'github-models';
const OPENAI_COMPATIBLE = 'openai-compatible';
const OLLAMA = 'ollama';
const STREET_VIEW = 'street-view';

/** How long a question may take, and a test. */
const ASK_TIMEOUT = 120_000;
const TEST_TIMEOUT = 20_000;
/** The tasks a small, fast model answers well enough. */
const LIGHT_TASKS = new Set(['size-recipe']);
const AZURE_API_VERSION = '2024-10-21';
const OLLAMA_URL = 'http://localhost:11434';
const ANTHROPIC_VERSION = '2023-06-01';

/** The OpenAI-compatible endpoint's presets: where each answers, the model asked when none is set, and its notes. */
const PRESETS = [
  {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4.1-mini',
    keyNote: 'A project key with a monthly spend limit (platform.openai.com).',
    dataNote: 'OpenAI does not train on API data by default and keeps it up to 30 days for abuse checks.',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'openai/gpt-4.1-mini',
    keyNote: 'A key with a credit limit (openrouter.ai/keys).',
    dataNote:
      'Passes each call on to the model\'s own provider, whose terms then apply; some keep or train on prompts unless that is switched off in OpenRouter\'s privacy settings.',
  },
  {
    id: 'mistral',
    label: 'Mistral',
    baseUrl: 'https://api.mistral.ai/v1',
    model: 'mistral-small-latest',
    keyNote: 'A key from La Plateforme (console.mistral.ai).',
    dataNote: 'On the free plan what is sent may be used for training; check the plan the key belongs to.',
  },
  {
    id: 'groq',
    label: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    model: 'llama-3.3-70b-versatile',
    keyNote: 'A key from console.groq.com.',
    dataNote: 'Groq says it does not train on what is sent; read its terms for how long it keeps it.',
  },
  {
    id: 'other',
    label: 'Other',
    baseUrl: null,
    model: null,
    keyNote: 'Any service that answers OpenAI\'s chat completions: its base URL (ending in /v1 as a rule), a model and a key.',
    dataNote: 'Its own terms apply: read them before client data goes through it.',
  },
];

/**
 * The entries Settings offers after Claude Code's sign-in, in the order it lists them by default (AICP.AI-KEYS
 * Q2), Street View last: it is no AI route, only a key. A field's `variables` are read in turn, the first set wins.
 */
const PROVIDERS = [
  {
    id: GEMINI,
    label: 'Gemini',
    route: true,
    fields: [
      {name: 'apiKey', label: 'API key', secret: true, required: true, variables: (p) => [`${p}_GEMINI_API_KEY`, 'GEMINI_API_KEY'], placeholder: 'paste a Gemini API key'},
      {name: 'model', label: 'Model', secret: false, required: false, variables: () => [], placeholder: 'gemini-2.5-flash'},
    ],
    keyNote: 'A key from Google AI Studio, restricted to the Generative Language API. It also makes the room images, which only Gemini makes.',
    dataNote:
      'On Google\'s free tier what is sent may be used to improve Google\'s products and read by people; on a billed project it is not. Check which the key belongs to.',
  },
  {
    id: ANTHROPIC,
    label: 'Anthropic API',
    route: true,
    fields: [
      {name: 'apiKey', label: 'API key', secret: true, required: true, variables: (p) => [`${p}_ANTHROPIC_API_KEY`], placeholder: 'paste a Console key'},
      {name: 'model', label: 'Model', secret: false, required: false, variables: () => [], placeholder: 'claude-haiku-4-5 for size recipes, claude-sonnet-4-5 otherwise'},
    ],
    keyNote:
      'A Console key (console.anthropic.com), billed to that account, not to your Claude plan. As a variable never the plain ANTHROPIC_API_KEY: Claude Code would bill that key instead of your plan.',
    dataNote: 'Anthropic does not train on what is sent through its API by default, and keeps it for a limited time.',
  },
  {
    id: AZURE_OPENAI,
    label: 'Azure OpenAI',
    route: true,
    fields: [
      {name: 'endpoint', label: 'Endpoint', secret: false, required: true, variables: (p) => [`${p}_AZURE_OPENAI_ENDPOINT`], placeholder: 'https://<resource>.openai.azure.com'},
      {name: 'deployment', label: 'Deployment', secret: false, required: true, variables: (p) => [`${p}_AZURE_OPENAI_DEPLOYMENT`], placeholder: 'the model deployment\'s name'},
      {name: 'apiKey', label: 'Key', secret: true, required: true, variables: (p) => [`${p}_AZURE_OPENAI_API_KEY`], placeholder: 'paste one of the resource\'s keys'},
    ],
    keyNote: 'The resource\'s endpoint, a model deployment\'s name and one of the resource\'s two keys.',
    dataNote: 'Runs in the Azure tenant the resource is in, and Microsoft does not train on it: often the route a client\'s rules allow, in the right tenant.',
  },
  {
    id: GITHUB_MODELS,
    label: 'GitHub Models',
    route: true,
    fields: [
      {name: 'token', label: 'Token', secret: true, required: true, variables: (p) => [`${p}_GITHUB_MODELS_TOKEN`], placeholder: 'paste a token (models: read only)'},
      {name: 'model', label: 'Model', secret: false, required: false, variables: () => [], placeholder: 'openai/gpt-4.1-mini'},
    ],
    keyNote: 'A fine-grained personal access token with the Models permission (read) and nothing else.',
    dataNote: 'GitHub says prompts are not used to train models. Meant for trying models: the free limits are low, and the token\'s account sets the terms.',
  },
  {
    id: OPENAI_COMPATIBLE,
    label: 'OpenAI-compatible',
    route: true,
    fields: [
      {name: 'preset', label: 'Preset', secret: false, required: false, variables: () => [], choices: PRESETS.map(({id, label}) => ({id, label}))},
      {name: 'baseUrl', label: 'Base URL', secret: false, required: false, variables: (p) => [`${p}_AI_BASE_URL`], placeholder: 'the preset\'s, or https://.../v1'},
      {name: 'model', label: 'Model', secret: false, required: false, variables: (p) => [`${p}_AI_MODEL`], placeholder: 'the preset\'s'},
      {name: 'apiKey', label: 'API key', secret: true, required: true, variables: (p) => [`${p}_AI_API_KEY`], placeholder: 'paste a key'},
    ],
    keyNote: 'Pick a preset, or Other with its base URL and a model; then the key.',
    dataNote: 'The preset\'s terms apply.',
  },
  {
    id: OLLAMA,
    label: 'Local Ollama',
    route: true,
    fields: [
      {name: 'url', label: 'URL', secret: false, required: false, variables: (p) => [`${p}_OLLAMA_URL`], placeholder: OLLAMA_URL},
      {name: 'model', label: 'Model', secret: false, required: true, variables: (p) => [`${p}_OLLAMA_MODEL`], placeholder: 'a model pulled with ollama pull'},
    ],
    keyNote: 'No key: the URL Ollama serves on and a model it has. It is asked only once a model is set.',
    dataNote: 'Runs on this computer: nothing leaves it, unless the URL points elsewhere.',
  },
  {
    id: STREET_VIEW,
    label: 'Street View (Google Maps Platform)',
    route: false,
    fields: [
      {name: 'apiKey', label: 'Key', secret: true, required: true, variables: (p) => [`${p}_GOOGLE_MAPS_API_KEY`, 'GOOGLE_MAPS_API_KEY'], placeholder: 'paste a Google Maps Platform key'},
    ],
    keyNote: 'A Google Maps Platform key restricted to the Street View Static API. A panorama is 32 billable tile requests; finding one is free.',
    dataNote: 'Google learns the addresses looked up.',
  },
];

const provider = (id) => PROVIDERS.find((entry) => entry.id === id) ?? null;
const preset = (id) => PRESETS.find((entry) => entry.id === id) ?? PRESETS[0];

/** The route ids in Settings' default order. */
const DEFAULT_ORDER = PROVIDERS.filter((entry) => entry.route).map((entry) => entry.id);

/** A service's error, with what the log may say of it: a kind, the HTTP status, a message with nothing of a key. */
class ProviderError extends Error {
  constructor(kind, message, status) {
    super(message);
    this.name = 'ProviderError';
    this.kind = kind;
    if (Number.isFinite(status)) this.status = status;
  }
}

/** An entry's secret values, to strike out of what a service says. */
const secretsOf = (id, values) =>
  (provider(id)?.fields ?? []).filter((field) => field.secret).map((field) => values?.[field.name]).filter((value) => typeof value === 'string' && value);

const trimSlash = (url) => String(url ?? '').trim().replace(/\/+$/, '');

/** A text with every value given struck out, and what looks like a secret, short. */
function clean(text, secrets) {
  let out = String(text ?? '');
  for (const secret of secrets) if (secret && secret.length >= 4) out = out.split(secret).join('[key]');
  out = scrub(out).replace(/\s+/g, ' ').trim();
  return out.length > 300 ? `${out.slice(0, 297)}...` : out;
}

/** Where the OpenAI-compatible endpoint answers, and the model it is asked, from its fields. */
function compatibleTarget(values) {
  const chosen = preset(values.preset);
  return {preset: chosen, baseUrl: trimSlash(values.baseUrl || chosen.baseUrl || ''), model: values.model || chosen.model || ''};
}

/**
 * What an entry still lacks to be asked, as words for the screen, or null when it has all. `values` are its
 * fields as keys.cjs found them (variable, file or settings).
 */
function missing(id, values) {
  const entry = provider(id);
  if (!entry) return 'not a service this app knows';
  if (id === OPENAI_COMPATIBLE) {
    const target = compatibleTarget(values);
    if (!values.apiKey) return 'the key';
    if (!target.baseUrl) return 'the base URL';
    if (!target.model) return 'the model';
    return null;
  }
  const lacking = entry.fields.filter((field) => field.required && !values[field.name]).map((field) => field.label.toLowerCase());
  return lacking.length ? lacking.join(' and ') : null;
}

/** One HTTP call; what it answers, parsed, or a ProviderError that holds none of the secrets. */
async function call(fetchFn, url, init, {secrets, timeout, what}) {
  let response;
  try {
    response = await fetchFn(url, {...init, signal: AbortSignal.timeout(timeout)});
  } catch (error) {
    const timedOut = error && (error.name === 'TimeoutError' || error.name === 'AbortError');
    throw new ProviderError(timedOut ? 'timeout' : 'unreachable', timedOut ? `${what} took too long` : `${what} could not be reached: ${clean(error?.cause?.code ?? error?.message, secrets)}`);
  }
  const text = await response.text().catch(() => '');
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  if (!response.ok) {
    const said = body?.error?.message ?? (typeof body?.error === 'string' ? body.error : null) ?? body?.message ?? text.slice(0, 200);
    const kind = response.status === 401 || response.status === 403 ? 'refused' : response.status === 404 ? 'not-found' : response.status === 429 ? 'rate-limit' : 'http';
    throw new ProviderError(kind, `${what} answered ${response.status}: ${clean(said, secrets) || response.statusText || 'no reason given'}`, response.status);
  }
  return body;
}

const openAiText = (body) => {
  const content = body?.choices?.[0]?.message?.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((part) => (typeof part?.text === 'string' ? part.text : '')).join('');
  return '';
};

/**
 * Asks an entry a text question; the answer's text. `values` hold its fields, the secret ones with them.
 *
 * @param {string} id
 * @param {Record<string, string | null>} values
 * @param {string} prompt
 * @param {{task?: string, fetch?: typeof fetch, timeout?: number}} [o]
 */
async function ask(id, values, prompt, o = {}) {
  const fetchFn = o.fetch ?? globalThis.fetch;
  const timeout = o.timeout ?? ASK_TIMEOUT;
  const lacking = missing(id, values);
  if (lacking) throw new ProviderError('incomplete', `${provider(id)?.label ?? id} lacks ${lacking}`);
  const secrets = secretsOf(id, values);
  const light = LIGHT_TASKS.has(o.task);
  const json = (body) => JSON.stringify(body);
  const chat = (model) => json({...(model ? {model} : {}), messages: [{role: 'user', content: prompt}]});

  if (id === GEMINI) {
    const model = values.model || 'gemini-2.5-flash';
    const body = await call(
      fetchFn,
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {method: 'POST', headers: {'content-type': 'application/json', 'x-goog-api-key': values.apiKey}, body: json({contents: [{role: 'user', parts: [{text: prompt}]}]})},
      {secrets, timeout, what: 'Gemini'},
    );
    return (body?.candidates?.[0]?.content?.parts ?? []).map((part) => (typeof part?.text === 'string' ? part.text : '')).join('');
  }
  if (id === ANTHROPIC) {
    const model = values.model || (light ? 'claude-haiku-4-5' : 'claude-sonnet-4-5');
    const body = await call(
      fetchFn,
      'https://api.anthropic.com/v1/messages',
      {
        method: 'POST',
        headers: {'content-type': 'application/json', 'x-api-key': values.apiKey, 'anthropic-version': ANTHROPIC_VERSION},
        body: json({model, max_tokens: 8192, messages: [{role: 'user', content: prompt}]}),
      },
      {secrets, timeout, what: 'The Anthropic API'},
    );
    return (body?.content ?? []).map((block) => (block?.type === 'text' && typeof block.text === 'string' ? block.text : '')).join('');
  }
  if (id === AZURE_OPENAI) {
    const url = `${trimSlash(values.endpoint)}/openai/deployments/${encodeURIComponent(values.deployment)}/chat/completions?api-version=${encodeURIComponent(values.apiVersion || AZURE_API_VERSION)}`;
    const body = await call(fetchFn, url, {method: 'POST', headers: {'content-type': 'application/json', 'api-key': values.apiKey}, body: chat(null)}, {secrets, timeout, what: 'Azure OpenAI'});
    return openAiText(body);
  }
  if (id === GITHUB_MODELS) {
    const body = await call(
      fetchFn,
      'https://models.github.ai/inference/chat/completions',
      {method: 'POST', headers: {'content-type': 'application/json', authorization: `Bearer ${values.token}`}, body: chat(values.model || 'openai/gpt-4.1-mini')},
      {secrets, timeout, what: 'GitHub Models'},
    );
    return openAiText(body);
  }
  if (id === OPENAI_COMPATIBLE) {
    const target = compatibleTarget(values);
    const body = await call(
      fetchFn,
      `${target.baseUrl}/chat/completions`,
      {method: 'POST', headers: {'content-type': 'application/json', authorization: `Bearer ${values.apiKey}`}, body: chat(target.model)},
      {secrets, timeout, what: target.preset.id === 'other' ? 'The OpenAI-compatible endpoint' : target.preset.label},
    );
    return openAiText(body);
  }
  if (id === OLLAMA) {
    const body = await call(
      fetchFn,
      `${trimSlash(values.url || OLLAMA_URL)}/api/chat`,
      {method: 'POST', headers: {'content-type': 'application/json'}, body: json({model: values.model, messages: [{role: 'user', content: prompt}], stream: false})},
      {secrets, timeout, what: 'Ollama'},
    );
    return typeof body?.message?.content === 'string' ? body.message.content : '';
  }
  throw new ProviderError('not-a-route', `${provider(id)?.label ?? id} answers no questions`);
}

const ollamaHas = (models, model) => {
  const names = (models ?? []).map((entry) => String(entry?.name ?? entry?.model ?? ''));
  const wanted = model.includes(':') ? model : `${model}:latest`;
  return names.includes(model) || names.includes(wanted);
};

/**
 * Tests an entry with one small call (AICP.AI-KEYS Q7): a listing that costs nothing where the service has one,
 * otherwise the shortest question. What the screen shows: whether it works and one line why, never the key.
 *
 * @returns {Promise<{ok: boolean, message: string}>}
 */
async function test(id, values, o = {}) {
  const fetchFn = o.fetch ?? globalThis.fetch;
  const timeout = o.timeout ?? TEST_TIMEOUT;
  const entry = provider(id);
  if (!entry) return {ok: false, message: 'Not a service this app knows.'};
  const lacking = id === OLLAMA && !values.model ? null : missing(id, values);
  if (lacking) return {ok: false, message: `Not set yet: ${lacking}.`};
  const secrets = secretsOf(id, values);
  const options = {secrets, timeout, what: entry.label};
  try {
    if (id === GEMINI) {
      const model = values.model || 'gemini-2.5-flash';
      await call(fetchFn, `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}`, {headers: {'x-goog-api-key': values.apiKey}}, options);
      return {ok: true, message: `The key works, and ${model} answers to it.`};
    }
    if (id === ANTHROPIC) {
      const model = values.model || 'claude-haiku-4-5';
      await call(fetchFn, `https://api.anthropic.com/v1/models/${encodeURIComponent(model)}`, {headers: {'x-api-key': values.apiKey, 'anthropic-version': ANTHROPIC_VERSION}}, options);
      return {ok: true, message: `The key works, and ${model} answers to it.`};
    }
    if (id === OPENAI_COMPATIBLE) {
      const target = compatibleTarget(values);
      if (target.preset.id === 'openrouter') {
        await call(fetchFn, `${target.baseUrl}/key`, {headers: {authorization: `Bearer ${values.apiKey}`}}, options);
        return {ok: true, message: 'OpenRouter knows the key.'};
      }
      const body = await call(fetchFn, `${target.baseUrl}/models`, {headers: {authorization: `Bearer ${values.apiKey}`}}, options);
      const ids = Array.isArray(body?.data) ? body.data.map((model) => model?.id) : [];
      return ids.includes(target.model)
        ? {ok: true, message: `The key works, and ${target.model} is offered.`}
        : {ok: true, message: `The key works; ${target.model} is not among the models it lists, so check its name.`};
    }
    if (id === AZURE_OPENAI || id === GITHUB_MODELS) {
      const text = await ask(id, values, 'Reply with the word OK.', {fetch: fetchFn, timeout});
      return {ok: true, message: text.trim() ? 'It answered a one-word question.' : 'It answered, but with nothing.'};
    }
    if (id === OLLAMA) {
      const url = trimSlash(values.url || OLLAMA_URL);
      const body = await call(fetchFn, `${url}/api/tags`, {}, options);
      if (!values.model) return {ok: true, message: `Ollama answers at ${url}; set a model to use it.`};
      return ollamaHas(body?.models, values.model)
        ? {ok: true, message: `Ollama answers, and has ${values.model}.`}
        : {ok: false, message: `Ollama answers but does not have ${values.model}: ollama pull ${values.model}.`};
    }
    if (id === STREET_VIEW) {
      // The metadata of a panorama costs nothing; the key goes in the query, as Google takes it.
      const body = await call(fetchFn, `https://maps.googleapis.com/maps/api/streetview/metadata?location=47.4979,19.0402&key=${encodeURIComponent(values.apiKey)}`, {}, options);
      if (body?.status === 'OK' || body?.status === 'ZERO_RESULTS') return {ok: true, message: 'The key works for Street View.'};
      return {ok: false, message: `Google answered ${clean(body?.status ?? 'nothing', secrets)}${body?.error_message ? `: ${clean(body.error_message, secrets)}` : ''}.`};
    }
  } catch (error) {
    return {ok: false, message: clean(error instanceof Error ? error.message : String(error), secrets)};
  }
  return {ok: false, message: 'There is nothing to test.'};
}

module.exports = {
  PROVIDERS,
  PRESETS,
  DEFAULT_ORDER,
  provider,
  preset,
  missing,
  ask,
  test,
  ProviderError,
  GEMINI,
  ANTHROPIC,
  AZURE_OPENAI,
  GITHUB_MODELS,
  OPENAI_COMPATIBLE,
  OLLAMA,
  STREET_VIEW,
  OLLAMA_URL,
  AZURE_API_VERSION,
};
