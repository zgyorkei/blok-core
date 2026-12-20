/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * AICP.AI-KEYS: the own keys, put together. Each entry of providers.cjs takes
 * its fields from, in turn:
 *
 *   1. an environment variable: `<prefix>_<NAME>` under the prefix the app
 *      passes (AICP for AICP: AICP_ANTHROPIC_API_KEY), and for Gemini and
 *      Street View today's GEMINI_API_KEY and GOOGLE_MAPS_API_KEY after it.
 *      A variable always wins over what is saved.
 *   2. the locked file (keyStore.cjs) for a secret field, once unlocked;
 *   3. ai-settings.json (aiSettings.cjs) for a plain field.
 *
 * The routes are asked in the order Settings lists them, which the person can
 * change, after Claude Code's sign-in (routes.cjs). A route whose key is in the
 * locked file while it is locked asks the window for the passphrase, once, and
 * waits; "Not now" is remembered until the app is closed.
 *
 * What leaves here for the page is the state of each entry: whether a field is
 * set, from where, and at most the last four characters of a saved key. Never
 * a key.
 */

'use strict';

const {createKeyStore} = require('./keyStore.cjs');
const {readKeySettings, writeKeySettings} = require('./aiSettings.cjs');
const providers = require('./providers.cjs');

/** How long a call waits for the passphrase before it goes on without the file. */
const UNLOCK_WAIT = 3 * 60_000;

const text = (value) => (typeof value === 'string' && value.trim() ? value.trim() : null);

/**
 * The own keys over one data folder.
 *
 * @param {object} o
 * @param {string} o.envPrefix what the app's variables start with ('AICP' reads AICP_ANTHROPIC_API_KEY)
 * @param {string | (() => string)} o.settingsFile ai-settings.json
 * @param {string | (() => string)} o.lockedFile keys.locked
 * @param {Record<string, string | undefined>} [o.env] the environment, process.env by default
 * @param {typeof fetch} [o.fetch] for the Test button and the routes; the global one by default
 * @param {{N: number, r: number, p: number}} [o.scrypt] a cheaper scrypt, for tests
 * @param {number} [o.unlockWait]
 */
function createAiKeys(o) {
  const prefix = String(o.envPrefix || '').replace(/_+$/, '');
  if (!/^[A-Z][A-Z0-9_]*$/.test(prefix)) throw new TypeError(`The keys' variables need a prefix in capitals, not ${JSON.stringify(o.envPrefix)}.`);
  const settingsFile = typeof o.settingsFile === 'function' ? o.settingsFile : () => o.settingsFile;
  const env = o.env ?? process.env;
  const fetchFn = o.fetch;
  const store = createKeyStore(o.lockedFile, {scrypt: o.scrypt});
  const unlockWait = o.unlockWait ?? UNLOCK_WAIT;

  let notNow = false;
  /** Tells the window a call wants the passphrase; set by the window's side (modules/ai.cjs). */
  let prompt = null;
  let pending = null;

  const variableFor = (field) => {
    for (const name of field.variables(prefix)) {
      const value = text(env[name]);
      if (value) return {name, value};
    }
    return null;
  };

  /** Each field's value and where it came from; a secret in the locked file while it is locked is `locked`. */
  const fieldsOf = (entry) => {
    const plain = readKeySettings(settingsFile()).fields[entry.id] ?? {};
    const inFile = store.ids().includes(entry.id);
    return entry.fields.map((field) => {
      const variable = variableFor(field);
      if (variable) return {field, value: variable.value, source: 'variable', variable: variable.name};
      if (field.secret) {
        const saved = store.get(entry.id, field.name);
        if (saved) return {field, value: saved, source: 'file', variable: null};
        if (inFile && !store.unlocked()) return {field, value: null, source: 'file', variable: null, locked: true};
        return {field, value: null, source: null, variable: null};
      }
      const value = text(plain[field.name]);
      return {field, value, source: value ? 'settings' : null, variable: null};
    });
  };

  const valuesOf = (fields) => Object.fromEntries(fields.map(({field, value}) => [field.name, value]));

  /** An entry's state: ready, locked (its key is in the locked file), incomplete, or not set at all. */
  const stateOf = (entry, fields = fieldsOf(entry)) => {
    const locked = fields.some((found) => found.locked);
    const values = valuesOf(fields);
    // While locked, the key counts as there, so what else it lacks is still said.
    for (const found of fields) if (found.locked) values[found.field.name] = 'locked';
    if (entry.id === providers.OLLAMA) return values.model ? {state: 'ready', lacking: null} : {state: 'not-set', lacking: 'the model'};
    if (!fields.some((found) => found.source && found.field.name !== 'preset')) return {state: 'not-set', lacking: null};
    const lacking = providers.missing(entry.id, values);
    if (lacking) return {state: 'incomplete', lacking};
    return {state: locked ? 'locked' : 'ready', lacking: null};
  };

  /** The route ids in the order the person set, any it lacks after them in Settings' own order. */
  const order = () => {
    const saved = (readKeySettings(settingsFile()).order ?? []).filter((id) => providers.DEFAULT_ORDER.includes(id));
    const unique = [...new Set(saved)];
    return [...unique, ...providers.DEFAULT_ORDER.filter((id) => !unique.includes(id))];
  };

  /** Asks the window for the passphrase and waits: true once the file is open, false on "Not now", no window, or no answer. */
  function wantUnlock(request) {
    if (store.unlocked()) return Promise.resolve(true);
    if (notNow || !prompt || !store.exists()) return Promise.resolve(false);
    if (pending) return pending.promise;
    let resolve;
    const promise = new Promise((done) => (resolve = done));
    const timer = setTimeout(() => settle(false), unlockWait);
    timer.unref?.();
    function settle(opened) {
      if (pending?.promise !== promise) return;
      clearTimeout(timer);
      pending = null;
      resolve(opened);
    }
    pending = {promise, settle};
    try {
      prompt(request);
    } catch {
      settle(false);
    }
    return promise;
  }

  const entryOf = (id) => {
    const entry = providers.provider(id);
    if (!entry) throw new TypeError(`No key entry is called ${JSON.stringify(id)}.`);
    return entry;
  };

  /** What the page is shown: each entry's state and fields, never a key, at most a saved key's last four characters. */
  function state() {
    return {
      envPrefix: prefix,
      file: {exists: store.exists(), unlocked: store.unlocked()},
      notNow,
      order: order(),
      entries: providers.PROVIDERS.map((entry) => {
        const fields = fieldsOf(entry);
        const {state: now, lacking} = stateOf(entry, fields);
        const presetId = fields.find((found) => found.field.name === 'preset')?.value ?? null;
        const chosen = entry.id === providers.OPENAI_COMPATIBLE ? providers.preset(presetId) : null;
        return {
          id: entry.id,
          label: entry.label,
          route: entry.route,
          state: now,
          lacking,
          keyNote: chosen ? `${entry.keyNote} ${chosen.keyNote}` : entry.keyNote,
          dataNote: chosen ? chosen.dataNote : entry.dataNote,
          fields: fields.map(({field, value, source, variable, locked}) => ({
            name: field.name,
            label: field.label,
            secret: field.secret,
            required: field.required,
            placeholder: field.placeholder ?? null,
            choices: field.choices ?? null,
            variables: field.variables(prefix),
            variable,
            source,
            set: Boolean(value) || Boolean(locked),
            value: field.secret ? null : value,
            ends: field.secret && source === 'file' && value ? value.slice(-4) : null,
          })),
        };
      }),
    };
  }

  /**
   * A call's own-key routes, in order, after Claude Code's sign-in: each ready one with the way to ask it, each
   * that is set but cannot be asked now with why (routes.cjs logs it). Entries not set at all are left out.
   *
   * @param {string} task
   * @param {Record<string, (prompt: string, values: Record<string, string | null>) => Promise<string>>} [overrides]
   *   a route asked the caller's own way (the size recipe asks Gemini through shop-teacher), with the entry's fields
   */
  function routes(task, overrides = {}) {
    const out = [];
    for (const id of order()) {
      const entry = providers.provider(id);
      const {state: now, lacking} = stateOf(entry);
      if (now === 'not-set') continue;
      if (now === 'incomplete') {
        out.push({route: id, skipped: {kind: 'incomplete', detail: `${entry.label} lacks ${lacking}`}});
        continue;
      }
      if (now === 'locked' && (notNow || !prompt)) {
        out.push({route: id, skipped: {kind: 'locked', detail: notNow ? 'the keys\' file is locked: "Not now" was chosen' : 'the keys\' file is locked'}});
        continue;
      }
      out.push({
        route: id,
        async ask(question) {
          if (stateOf(entry).state === 'locked' && !(await wantUnlock({task, route: id, label: entry.label}))) {
            throw new providers.ProviderError('locked', 'the keys\' file stayed locked');
          }
          const values = valuesOf(fieldsOf(entry));
          return overrides[id] ? overrides[id](question, values) : providers.ask(id, values, question, {task, fetch: fetchFn});
        },
      });
    }
    return out;
  }

  /** A field's value now, from a variable, the open file or the settings; null when locked or not set. */
  const valueNow = (id, name) => fieldsOf(entryOf(id)).find((found) => found.field.name === name)?.value ?? null;

  /** An entry's key, asking the window for the passphrase first where it is in the locked file and that is locked. */
  async function secret(id, task) {
    const entry = entryOf(id);
    const name = entry.fields.find((field) => field.secret)?.name;
    if (!name) return null;
    const found = fieldsOf(entry).find((item) => item.field.name === name);
    if (found.value) return found.value;
    if (!found.locked) return null;
    if (!(await wantUnlock({task, route: id, label: entry.label}))) return null;
    return valueNow(id, name);
  }

  return {
    envPrefix: prefix,
    state,
    order,
    routes,
    valueNow,
    secret,
    /** Whether the locked file holds a key for an entry: known while locked. */
    saved: (id) => store.ids().includes(id),

    /** Opens the locked file, or makes it with this passphrase where there is none; the calls waiting go on. */
    async unlock(passphrase) {
      await store.unlock(passphrase);
      notNow = false;
      pending?.settle(true);
      return state();
    },
    lock() {
      store.lock();
      return state();
    },

    /**
     * Saves what Settings sends for an entry: a secret field into the locked file (it has to be open; an empty
     * one leaves the saved key as it is: the fields are write-only), a plain field into the settings (empty
     * clears it).
     */
    save(id, input) {
      const entry = entryOf(id);
      const secrets = {};
      const plain = {};
      for (const field of entry.fields) {
        const value = input?.[field.name];
        if (typeof value !== 'string') continue;
        if (field.secret) {
          const key = value.trim();
          if (!key) continue;
          if (/\s/.test(key)) throw new TypeError(`The ${field.label.toLowerCase()} has a space or a line break in it: paste it again.`);
          secrets[field.name] = key;
        } else {
          plain[field.name] = value;
        }
      }
      if (countOf(secrets) && !store.unlocked()) {
        throw new Error(store.exists() ? 'Unlock the keys first.' : 'Choose a passphrase for the keys\' file first.');
      }
      if (countOf(secrets)) store.save(id, secrets);
      if (countOf(plain)) writeKeySettings(settingsFile(), {fields: {id, values: plain}});
      return state();
    },

    /** Deletes an entry: its key from the locked file (open), its plain fields from the settings. A variable stays. */
    remove(id) {
      entryOf(id);
      if (store.ids().includes(id)) {
        if (!store.unlocked()) throw new Error('Unlock the keys first.');
        store.remove(id);
      }
      writeKeySettings(settingsFile(), {drop: id});
      return state();
    },

    /** Deletes the locked file: every saved key, and the way out of a forgotten passphrase. The plain fields stay. */
    removeAll() {
      store.removeAll();
      pending?.settle(false);
      return state();
    },

    /** The order the routes are asked in; ids it does not know are dropped, those it lacks put after. */
    setOrder(ids) {
      const known = (Array.isArray(ids) ? ids : []).filter((id) => providers.DEFAULT_ORDER.includes(id));
      writeKeySettings(settingsFile(), {order: [...new Set(known)]});
      return state();
    },

    /** One small call to the entry's service (AICP.AI-KEYS Q7): whether it works, never the key. */
    async test(id) {
      const entry = entryOf(id);
      const fields = fieldsOf(entry);
      if (fields.some((found) => found.locked)) return {ok: false, message: 'Unlock the keys first.'};
      return providers.test(id, valuesOf(fields), {fetch: fetchFn});
    },

    /** "Not now": the calls go on with the sign-in and the variables only, until the app is closed or the keys are unlocked. */
    notNow() {
      notNow = true;
      pending?.settle(false);
      return state();
    },

    /** Who is told a call wants the passphrase: `(request: {task, route, label}) => void`, or null. */
    onWanted(listener) {
      prompt = typeof listener === 'function' ? listener : null;
    },
  };
}

const countOf = (fields) => Object.keys(fields).length;

module.exports = {createAiKeys, UNLOCK_WAIT};
