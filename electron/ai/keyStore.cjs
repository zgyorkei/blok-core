/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * AICP.AI-KEYS: the keys a person types into Settings, kept in the app's own
 * locked file (keys.locked in the data folder). The file is encrypted with
 * AES-256-GCM, its key made from a passphrase the person types once per start
 * with scrypt: Node's own crypto, nothing else. No OS key store is asked
 * (no DPAPI, no Electron safeStorage, no Credential Manager, no Keychain), and
 * no other program's stored secrets are read.
 *
 * The file is JSON: a plain header (the format, scrypt's settings and salt, the
 * ids of the entries it holds, so a locked file can say which routes it would
 * open) and the entries themselves, encrypted. The header is the cipher's
 * additional data, so a header that was changed does not open either.
 *
 * While unlocked, the derived key and the entries are in this process's memory
 * only; the passphrase is not kept. Locking forgets both. A forgotten
 * passphrase cannot be got round: delete the file (removeAll) and save the keys
 * again.
 */

'use strict';

const crypto = require('node:crypto');
const {existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync} = require('node:fs');
const path = require('node:path');

const FILE_NAME = 'keys.locked';
const FORMAT = 'blok-core keys.locked';
const VERSION = 1;
/** scrypt's cost: 2^15 rounds of 8 blocks, 32 MiB, a tenth of a second or so on a laptop. */
const SCRYPT = Object.freeze({N: 2 ** 15, r: 8, p: 1});
/** The shortest passphrase a new file is made with. */
const MIN_PASSPHRASE = 8;

/** What went wrong with the file, with a kind the screens and the log can tell apart. */
class KeyStoreError extends Error {
  constructor(kind, message) {
    super(message);
    this.name = 'KeyStoreError';
    this.kind = kind;
  }
}

const scrypt = (passphrase, salt, params) =>
  new Promise((resolve, reject) => {
    // scrypt needs 128 * N * r bytes; Node's default ceiling is 32 MiB, just short of it.
    const maxmem = 256 * params.N * params.r;
    crypto.scrypt(String(passphrase).normalize('NFC'), salt, 32, {N: params.N, r: params.r, p: params.p, maxmem}, (error, key) => (error ? reject(error) : resolve(key)));
  });

/** The header's parts the cipher authenticates, in a fixed order. */
const additionalData = (header) =>
  Buffer.from(JSON.stringify([header.format, header.version, header.kdf.name, header.kdf.N, header.kdf.r, header.kdf.p, header.kdf.salt, header.ids]), 'utf8');

const isEntries = (value) =>
  value !== null &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  Object.values(value).every(
    (fields) => fields !== null && typeof fields === 'object' && !Array.isArray(fields) && Object.values(fields).every((field) => typeof field === 'string'),
  );

/**
 * The locked file at one path.
 *
 * @param {string | (() => string)} file where it is kept
 * @param {{scrypt?: {N: number, r: number, p: number}}} [o] a cheaper scrypt, for tests
 */
function createKeyStore(file, o = {}) {
  const where = typeof file === 'function' ? file : () => file;
  const params = o.scrypt ?? SCRYPT;
  /** While unlocked: the derived key, the header it goes with, and the entries. */
  let open = null;

  const readHeader = () => {
    let data;
    try {
      data = JSON.parse(readFileSync(where(), 'utf8'));
    } catch (error) {
      if (error && error.code === 'ENOENT') return null;
      throw new KeyStoreError('unreadable', 'The keys\' file cannot be read. Delete all keys and save them again.');
    }
    const fine =
      data &&
      data.format === FORMAT &&
      data.version === VERSION &&
      data.kdf?.name === 'scrypt' &&
      [data.kdf.N, data.kdf.r, data.kdf.p].every(Number.isInteger) &&
      typeof data.kdf.salt === 'string' &&
      Array.isArray(data.ids) &&
      data.ids.every((id) => typeof id === 'string') &&
      data.cipher?.name === 'aes-256-gcm' &&
      typeof data.cipher.iv === 'string' &&
      typeof data.cipher.tag === 'string' &&
      typeof data.data === 'string';
    if (!fine) throw new KeyStoreError('unreadable', 'The keys\' file is not one this app can read. Delete all keys and save them again.');
    return data;
  };

  const write = (key, base, entries) => {
    const header = {format: FORMAT, version: VERSION, kdf: base.kdf, ids: Object.keys(entries).sort()};
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(additionalData(header));
    const data = Buffer.concat([cipher.update(JSON.stringify({entries}), 'utf8'), cipher.final()]);
    const out = {...header, cipher: {name: 'aes-256-gcm', iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64')}, data: data.toString('base64')};
    const target = where();
    mkdirSync(path.dirname(target), {recursive: true});
    // Written beside it and moved over it, so a crash leaves the old file or the new one, never half of one.
    const temporary = `${target}.${process.pid}.tmp`;
    writeFileSync(temporary, JSON.stringify(out, null, 2), {mode: 0o600});
    renameSync(temporary, target);
    return header;
  };

  const forget = () => {
    if (open) open.key.fill(0);
    open = null;
  };

  return {
    /** Where it is kept. */
    path: () => where(),
    /** Whether the file is there. */
    exists: () => existsSync(where()),
    unlocked: () => open !== null,
    /** The entries it holds, by id: read from the plain header, so known while locked. Empty without a file. */
    ids() {
      if (open) return Object.keys(open.entries).sort();
      try {
        return readHeader()?.ids ?? [];
      } catch {
        return [];
      }
    },

    /**
     * Opens the file with the passphrase; where there is none yet, makes it, empty, with that passphrase.
     * A wrong passphrase leaves it locked.
     */
    async unlock(passphrase) {
      if (typeof passphrase !== 'string' || passphrase.length === 0) throw new KeyStoreError('no-passphrase', 'Type the passphrase.');
      const header = readHeader();
      if (!header) {
        if (passphrase.length < MIN_PASSPHRASE) throw new KeyStoreError('short-passphrase', `A new keys' file needs a passphrase of at least ${MIN_PASSPHRASE} characters.`);
        const kdf = {name: 'scrypt', ...params, salt: crypto.randomBytes(16).toString('base64')};
        const key = await scrypt(passphrase, Buffer.from(kdf.salt, 'base64'), kdf);
        forget();
        open = {key, header: write(key, {kdf}, {}), entries: {}};
        return;
      }
      const key = await scrypt(passphrase, Buffer.from(header.kdf.salt, 'base64'), header.kdf);
      let entries;
      try {
        const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(header.cipher.iv, 'base64'));
        decipher.setAAD(additionalData(header));
        decipher.setAuthTag(Buffer.from(header.cipher.tag, 'base64'));
        const plain = Buffer.concat([decipher.update(Buffer.from(header.data, 'base64')), decipher.final()]);
        entries = JSON.parse(plain.toString('utf8')).entries;
      } catch {
        key.fill(0);
        throw new KeyStoreError('wrong-passphrase', 'That passphrase does not open the keys\' file.');
      }
      if (!isEntries(entries)) {
        key.fill(0);
        throw new KeyStoreError('unreadable', 'The keys\' file opened but holds nothing this app can read. Delete all keys and save them again.');
      }
      forget();
      open = {key, header, entries};
    },

    /** Forgets the derived key and the entries: the file stays, locked. */
    lock: forget,

    /** An entry's field, while unlocked; null when it is locked or has none. */
    get(id, field) {
      const value = open?.entries[id]?.[field];
      return typeof value === 'string' && value ? value : null;
    },

    /** Sets fields of an entry and saves the file; an empty value removes the field. Needs it unlocked. */
    save(id, fields) {
      if (!open) throw new KeyStoreError('locked', 'Unlock the keys first.');
      const entries = {...open.entries};
      const next = {...(entries[id] ?? {})};
      for (const [field, value] of Object.entries(fields ?? {})) {
        if (typeof value !== 'string') continue;
        if (value) next[field] = value;
        else delete next[field];
      }
      if (Object.keys(next).length) entries[id] = next;
      else delete entries[id];
      open.header = write(open.key, open.header, entries);
      open.entries = entries;
    },

    /** Removes an entry and saves the file. Needs it unlocked. */
    remove(id) {
      if (!open) throw new KeyStoreError('locked', 'Unlock the keys first.');
      if (!(id in open.entries)) return;
      const entries = {...open.entries};
      delete entries[id];
      open.header = write(open.key, open.header, entries);
      open.entries = entries;
    },

    /** Deletes the file and forgets everything: the way out of a forgotten passphrase. */
    removeAll() {
      forget();
      rmSync(where(), {force: true});
    },
  };
}

module.exports = {createKeyStore, KeyStoreError, FILE_NAME, FORMAT, SCRYPT, MIN_PASSPHRASE};
