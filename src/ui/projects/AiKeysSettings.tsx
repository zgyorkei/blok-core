/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * AICP.AI-KEYS: the own keys in Settings (electron/ai/keys.cjs). Each service is an entry: its fields, a key typed
 * in and never shown back (only that it is set, and the last four characters of a saved one), Save, Test and
 * Delete, where its key is made, and what the service does with what is sent to it. The keys are kept in the app's
 * own locked file, opened with a passphrase typed once per start; a variable set before the app starts wins over
 * what is saved. The AI routes are asked in the order listed here, after Claude Code's sign-in, and the order can be
 * changed.
 *
 * AiKeysView draws it from a state; AiKeysSettings asks the bridge and keeps what is being typed.
 */

import React, {useCallback, useEffect, useState} from 'react';
import {ArrowDown, ArrowUp, KeyRound, Lock, LockOpen, Trash2} from 'lucide-react';
import {aiBridge} from '../../app/aiBridge';
import {AiKeyEntry, AiKeyField, AiKeysAnswer, AiKeysState} from '../../types/items';

/** What is typed into an entry's fields and not saved yet, by entry and field. */
export type AiKeyDrafts = Record<string, Record<string, string>>;
/** A Test button's answer, by entry, or 'testing' while it is asked. */
export type AiKeyTests = Record<string, {ok: boolean; message: string} | 'testing'>;

/** An entry's state, in words. */
export function entryStateText(entry: AiKeyEntry): string {
  switch (entry.state) {
    case 'ready':
      return 'Ready';
    case 'locked':
      return 'Saved, locked';
    case 'incomplete':
      return `Lacks ${entry.lacking ?? 'a field'}`;
    default:
      return 'Not set';
  }
}

/** What an empty key field says: where its key comes from now, never the key. */
export function secretPlaceholder(field: AiKeyField): string {
  if (field.source === 'variable' && field.variable) return `from ${field.variable} (the variable wins)`;
  if (field.source === 'file' && field.ends) return `saved, ends ${field.ends}: type a new one to replace it`;
  if (field.source === 'file' && field.set) return 'saved: unlock the keys to replace it';
  return field.placeholder ?? 'paste the key';
}

/** The entries as Settings lists them: the routes in the order they are asked in, then the keys that are not routes. */
export function listedEntries(state: AiKeysState): AiKeyEntry[] {
  const routes = state.order.map((id) => state.entries.find((entry) => entry.id === id)).filter((entry): entry is AiKeyEntry => Boolean(entry && entry.route));
  return [...routes, ...state.entries.filter((entry) => !entry.route)];
}

/** The order with one route moved up (-1) or down (+1). */
export function moved(order: string[], id: string, by: -1 | 1): string[] {
  const at = order.indexOf(id);
  const to = at + by;
  if (at < 0 || to < 0 || to >= order.length) return order;
  const next = [...order];
  [next[at], next[to]] = [next[to], next[at]];
  return next;
}

/** A copy of the record without one id (the rest of it is kept as it is). */
export function without<T>(record: Record<string, T>, id: string): Record<string, T> {
  const next = {...record};
  delete next[id];
  return next;
}

const STATE_TONE: Record<AiKeyEntry['state'], string> = {
  ready: 'text-emerald-300',
  locked: 'text-sky-300',
  incomplete: 'text-amber-200',
  'not-set': 'text-slate-500',
};

const button = 'inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-100 text-[11px] font-semibold disabled:opacity-50';
const input = 'w-full rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-[12px] text-slate-100 placeholder:text-slate-600';

export interface AiKeysViewProps {
  state: AiKeysState;
  /** Whether Claude Code's sign-in is asked first (the setting above). */
  useClaudeCode: boolean;
  passphrase: string;
  drafts: AiKeyDrafts;
  tests: AiKeyTests;
  busy: boolean;
  message: string | null;
  confirmingDeleteAll: boolean;
  onPassphrase: (text: string) => void;
  onUnlock: () => void;
  onLock: () => void;
  onDeleteAll: (confirmed: boolean) => void;
  onCancelDeleteAll: () => void;
  onDraft: (id: string, field: string, text: string) => void;
  onSave: (id: string) => void;
  onTest: (id: string) => void;
  onDelete: (id: string) => void;
  onMove: (id: string, by: -1 | 1) => void;
}

/** The own keys' section, drawn from a state: no key is ever in it. */
export const AiKeysView: React.FC<AiKeysViewProps> = (props) => {
  const {state, drafts, tests, busy} = props;
  const routeIds = state.order;
  return (
    <div className="space-y-3" data-testid="ai-keys">
      <div className="text-[11px] text-slate-400 space-y-1.5 rounded-lg border border-slate-800 p-2.5" data-testid="ai-keys-lock">
        <div className="text-slate-200 flex items-center gap-1.5">
          <KeyRound className="w-3.5 h-3.5 text-sky-300" /> Your own keys
        </div>
        {!state.file.exists ? (
          <p data-testid="ai-keys-none">
            No key is saved yet. Choose a passphrase (8 characters or more) to make the app&apos;s locked keys&apos; file: you type it once each time the app
            starts, when a key from it is first needed.
          </p>
        ) : state.file.unlocked ? (
          <p data-testid="ai-keys-open">The keys&apos; file is open until the app is closed or you lock it.</p>
        ) : (
          <p data-testid="ai-keys-locked">
            The keys&apos; file is locked: type its passphrase to change a key, or the app asks when a call needs one.
            {state.notNow ? ' "Not now" was chosen: until the app is closed, calls go on with the sign-in and the variables only.' : ''}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {!state.file.unlocked && (
            <>
              <input
                type="password"
                className={`${input} max-w-[14rem]`}
                placeholder={state.file.exists ? 'passphrase' : 'choose a passphrase'}
                autoComplete="off"
                value={props.passphrase}
                onChange={(event) => props.onPassphrase(event.target.value)}
                onKeyDown={(event) => event.key === 'Enter' && props.onUnlock()}
                data-testid="ai-keys-passphrase"
              />
              <button className={button} disabled={busy || !props.passphrase} onClick={props.onUnlock} data-testid="ai-keys-unlock">
                <LockOpen className="w-3 h-3" /> {state.file.exists ? 'Unlock' : 'Make the file'}
              </button>
            </>
          )}
          {state.file.unlocked && (
            <button className={button} disabled={busy} onClick={props.onLock} data-testid="ai-keys-lock-now">
              <Lock className="w-3 h-3" /> Lock now
            </button>
          )}
          {state.file.exists &&
            (props.confirmingDeleteAll ? (
              <span className="flex items-center gap-2">
                <span className="text-amber-200">Delete every saved key?</span>
                <button className={button} disabled={busy} onClick={() => props.onDeleteAll(true)} data-testid="ai-keys-delete-all-yes">
                  Yes, delete all
                </button>
                <button className={button} onClick={props.onCancelDeleteAll}>
                  Cancel
                </button>
              </span>
            ) : (
              <button className={button} disabled={busy} onClick={() => props.onDeleteAll(false)} data-testid="ai-keys-delete-all">
                <Trash2 className="w-3 h-3" /> Delete all keys
              </button>
            ))}
        </div>
        {state.file.exists && <p className="text-slate-500">Forgot the passphrase? Delete all keys and paste them again: it cannot be got round.</p>}
        <p className="text-slate-500">
          Kept in <span className="font-mono">keys.locked</span> in the data folder: AES-256-GCM, its key made from your passphrase with scrypt (Node&apos;s own
          crypto). No OS key store is used, and the passphrase is not kept. A variable set before the app starts (
          <span className="font-mono">{state.envPrefix}_...</span>) wins over a saved key.
        </p>
      </div>

      <div className="text-[11px] text-slate-400 space-y-0.5" data-testid="ai-keys-order">
        <div className="text-slate-200">The order the AI calls go in</div>
        <div>{props.useClaudeCode ? '1. Claude Code\'s sign-in (always first while it is on)' : 'Claude Code\'s sign-in: off'}</div>
        {routeIds.map((id, at) => {
          const entry = state.entries.find((item) => item.id === id);
          if (!entry) return null;
          return (
            <div key={id} className="flex items-center gap-1.5" data-testid={`ai-keys-order-${id}`}>
              <span className="w-28">
                {at + (props.useClaudeCode ? 2 : 1)}. {entry.label}
              </span>
              <span className={STATE_TONE[entry.state]}>{entryStateText(entry)}</span>
              <button className="p-0.5 text-slate-500 hover:text-white disabled:opacity-30" disabled={busy || at === 0} onClick={() => props.onMove(id, -1)} title="Earlier">
                <ArrowUp className="w-3 h-3" />
              </button>
              <button
                className="p-0.5 text-slate-500 hover:text-white disabled:opacity-30"
                disabled={busy || at === routeIds.length - 1}
                onClick={() => props.onMove(id, 1)}
                title="Later"
              >
                <ArrowDown className="w-3 h-3" />
              </button>
            </div>
          );
        })}
        <div className="text-slate-500">A route that is not set is passed over; one that fails, or answers with nothing usable, hands on to the next.</div>
      </div>

      {listedEntries(state).map((entry) => {
        const draft = drafts[entry.id] ?? {};
        const test = tests[entry.id];
        const touched = Object.keys(draft).length > 0;
        const anySaved = entry.fields.some((field) => field.source === 'file' || field.source === 'settings');
        return (
          <details key={entry.id} className="rounded-lg border border-slate-800 p-2.5 text-[11px] text-slate-400" data-testid={`ai-key-${entry.id}`}>
            <summary className="cursor-pointer flex items-center justify-between gap-2">
              <span className="text-slate-100 font-semibold">{entry.label}</span>
              <span className={STATE_TONE[entry.state]} data-testid={`ai-key-state-${entry.id}`}>
                {entryStateText(entry)}
              </span>
            </summary>
            <div className="mt-2 space-y-2">
              {entry.fields.map((field) => {
                const id = `ai-key-${entry.id}-${field.name}`;
                const typed = draft[field.name];
                return (
                  <label key={field.name} className="block space-y-0.5">
                    <span className="text-slate-300">
                      {field.label}
                      {field.required ? '' : ' (optional)'}
                    </span>
                    {field.choices ? (
                      <select className={input} value={typed ?? field.value ?? ''} onChange={(event) => props.onDraft(entry.id, field.name, event.target.value)} data-testid={id}>
                        <option value="">Choose</option>
                        {field.choices.map((choice) => (
                          <option key={choice.id} value={choice.id}>
                            {choice.label}
                          </option>
                        ))}
                      </select>
                    ) : field.secret ? (
                      <input
                        type="password"
                        className={input}
                        autoComplete="off"
                        spellCheck={false}
                        placeholder={secretPlaceholder(field)}
                        value={typed ?? ''}
                        onChange={(event) => props.onDraft(entry.id, field.name, event.target.value)}
                        data-testid={id}
                      />
                    ) : (
                      <input
                        type="text"
                        className={input}
                        spellCheck={false}
                        placeholder={field.placeholder ?? ''}
                        value={typed ?? field.value ?? ''}
                        onChange={(event) => props.onDraft(entry.id, field.name, event.target.value)}
                        data-testid={id}
                      />
                    )}
                    {field.variables.length > 0 && (
                      <span className="block text-slate-500">
                        {field.source === 'variable' && field.variable ? 'From the variable ' : 'Or the variable '}
                        <span className="font-mono">{field.source === 'variable' && field.variable ? field.variable : field.variables.join(', ')}</span>
                        {field.source === 'variable' ? ', which wins over what is saved here.' : ', which would win over what is saved here.'}
                      </span>
                    )}
                  </label>
                );
              })}
              <div className="flex flex-wrap items-center gap-2">
                <button className={button} disabled={busy || !touched} onClick={() => props.onSave(entry.id)} data-testid={`ai-key-save-${entry.id}`}>
                  Save
                </button>
                <button className={button} disabled={busy || test === 'testing'} onClick={() => props.onTest(entry.id)} data-testid={`ai-key-test-${entry.id}`}>
                  Test
                </button>
                <button className={button} disabled={busy || !anySaved} onClick={() => props.onDelete(entry.id)} data-testid={`ai-key-delete-${entry.id}`}>
                  <Trash2 className="w-3 h-3" /> Delete
                </button>
                {test && (
                  <span className={test === 'testing' ? 'text-slate-400' : test.ok ? 'text-emerald-300' : 'text-amber-200'} data-testid={`ai-key-test-result-${entry.id}`}>
                    {test === 'testing' ? 'Testing...' : test.message}
                  </span>
                )}
              </div>
              <p>{entry.keyNote}</p>
              <p data-testid={`ai-key-data-note-${entry.id}`}>
                <span className="text-slate-300">Client data: </span>
                {entry.dataNote}
              </p>
            </div>
          </details>
        );
      })}
      {props.message && (
        <p className="text-[11px] text-amber-200" data-testid="ai-keys-message">
          {props.message}
        </p>
      )}
    </div>
  );
};

/** The own keys' section, asking the bridge: the desktop app's, or the web bridge an app set in a browser (AICP.CHROME.AI). */
export const AiKeysSettings: React.FC<{useClaudeCode: boolean}> = ({useClaudeCode}) => {
  const bridge = aiBridge();
  const [state, setState] = useState<AiKeysState | null>(null);
  const [passphrase, setPassphrase] = useState('');
  const [drafts, setDrafts] = useState<AiKeyDrafts>({});
  const [tests, setTests] = useState<AiKeyTests>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [confirmingDeleteAll, setConfirmingDeleteAll] = useState(false);

  useEffect(() => {
    bridge
      ?.getKeys?.()
      .then(setState)
      .catch((failure: unknown) => setMessage(failure instanceof Error ? failure.message : String(failure)));
  }, [bridge]);

  /** Runs a change: its state shown, what went wrong said; true when it went through. */
  const run = useCallback(async (change: () => Promise<AiKeysAnswer | AiKeysState> | undefined): Promise<boolean> => {
    setBusy(true);
    setMessage(null);
    try {
      const answer = await change();
      if (!answer) return false;
      if ('state' in answer) {
        setState(answer.state);
        if (answer.error) {
          setMessage(answer.error);
          return false;
        }
      } else {
        setState(answer);
      }
      return true;
    } catch (failure) {
      setMessage(failure instanceof Error ? failure.message : String(failure));
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  if (!bridge?.getKeys) return null;
  if (!state) return message ? <p className="text-[11px] text-amber-200">{message}</p> : null;

  return (
    <AiKeysView
      state={state}
      useClaudeCode={useClaudeCode}
      passphrase={passphrase}
      drafts={drafts}
      tests={tests}
      busy={busy}
      message={message}
      confirmingDeleteAll={confirmingDeleteAll}
      onPassphrase={setPassphrase}
      onUnlock={() => {
        const typed = passphrase;
        void run(() => bridge.unlockKeys?.(typed)).then((done) => done && setPassphrase(''));
      }}
      onLock={() => void run(() => bridge.lockKeys?.())}
      onDeleteAll={(confirmed) => {
        if (!confirmed) return setConfirmingDeleteAll(true);
        setConfirmingDeleteAll(false);
        void run(() => bridge.deleteAllKeys?.()).then(() => setDrafts({}));
      }}
      onCancelDeleteAll={() => setConfirmingDeleteAll(false)}
      onDraft={(id, field, text) => setDrafts((now) => ({...now, [id]: {...now[id], [field]: text}}))}
      onSave={(id) => {
        const values = drafts[id] ?? {};
        void run(() => bridge.saveKey?.({id, values})).then((done) => {
          if (!done) return;
          setDrafts((now) => without(now, id));
          setTests((now) => without(now, id));
        });
      }}
      onTest={(id) => {
        if (!bridge.testKey) return;
        setTests((now) => ({...now, [id]: 'testing'}));
        bridge
          .testKey(id)
          .then((result) => setTests((now) => ({...now, [id]: result})))
          .catch((failure: unknown) => setTests((now) => ({...now, [id]: {ok: false, message: failure instanceof Error ? failure.message : String(failure)}})));
      }}
      onDelete={(id) => {
        void run(() => bridge.deleteKey?.(id)).then((done) => {
          if (!done) return;
          setDrafts((now) => without(now, id));
          setTests((now) => without(now, id));
        });
      }}
      onMove={(id, by) => void run(() => bridge.setKeyOrder?.(moved(state.order, id, by)))}
    />
  );
};
