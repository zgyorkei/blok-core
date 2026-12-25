/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * AICP.AI-KEYS: the passphrase asked for when an AI call (or Street View) wants a key that is in the app's locked
 * keys' file while it is locked (electron/ai/keys.cjs). Asked once per start; "Not now" goes on with Claude Code's
 * sign-in and the variables only, until the app is closed. Mounted by the shell (App.tsx), above any view.
 */

import React, {useEffect, useState} from 'react';
import {KeyRound} from 'lucide-react';
import {aiBridge} from '../app/aiBridge';
import {taskLabel} from '../data/aiRoutes';
import {AiKeysWanted} from '../types/items';

export interface AiKeysPromptViewProps {
  wanted: AiKeysWanted;
  passphrase: string;
  busy: boolean;
  error: string | null;
  onPassphrase: (text: string) => void;
  onUnlock: () => void;
  onNotNow: () => void;
}

/** The prompt, drawn: what wants the key, the passphrase, Unlock and Not now. */
export const AiKeysPromptView: React.FC<AiKeysPromptViewProps> = ({wanted, passphrase, busy, error, onPassphrase, onUnlock, onNotNow}) => (
  <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4" role="dialog" aria-label="Unlock the keys" data-testid="ai-keys-prompt">
    <div className="w-full max-w-sm rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl p-4 space-y-3 text-[12px] text-slate-300">
      <h3 className="font-bold text-white text-sm flex items-center gap-2">
        <KeyRound className="w-4 h-4 text-sky-300" /> Unlock the keys
      </h3>
      <p data-testid="ai-keys-prompt-what">
        {taskLabel(wanted.task)} wants the {wanted.label} key, which is in the app&apos;s locked keys&apos; file. Type its passphrase: it stays open until the
        app is closed.
      </p>
      <input
        type="password"
        autoFocus
        autoComplete="off"
        className="w-full rounded-md border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100"
        placeholder="passphrase"
        value={passphrase}
        onChange={(event) => onPassphrase(event.target.value)}
        onKeyDown={(event) => event.key === 'Enter' && passphrase && onUnlock()}
        data-testid="ai-keys-prompt-passphrase"
      />
      {error && <p className="text-amber-200">{error}</p>}
      <div className="flex justify-end gap-2">
        <button
          className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-[11px] font-semibold"
          disabled={busy}
          onClick={onNotNow}
          data-testid="ai-keys-prompt-not-now"
        >
          Not now: sign-in and variables only
        </button>
        <button
          className="px-3 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-600 text-white text-[11px] font-semibold disabled:opacity-50"
          disabled={busy || !passphrase}
          onClick={onUnlock}
          data-testid="ai-keys-prompt-unlock"
        >
          Unlock
        </button>
      </div>
      <p className="text-[11px] text-slate-500">Forgot it? Settings can delete all keys, to paste them again.</p>
    </div>
  </div>
);

/** Listens for a call that wants the keys' file opened, and asks for the passphrase. Nothing outside the desktop app. */
export const AiKeysPrompt: React.FC = () => {
  const bridge = aiBridge();
  const [wanted, setWanted] = useState<AiKeysWanted | null>(null);
  const [passphrase, setPassphrase] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(
    () =>
      bridge?.onKeysWanted?.((request) => {
        setWanted(request);
        setError(null);
      }),
    [bridge],
  );

  if (!wanted || !bridge) return null;

  const close = () => {
    setWanted(null);
    setPassphrase('');
    setError(null);
  };

  const unlock = async () => {
    if (!bridge.unlockKeys) return;
    setBusy(true);
    try {
      const answer = await bridge.unlockKeys(passphrase);
      if (answer.error) setError(answer.error);
      else close();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  };

  const notNow = async () => {
    setBusy(true);
    try {
      await bridge.keysNotNow?.();
    } finally {
      setBusy(false);
      close();
    }
  };

  return (
    <AiKeysPromptView
      wanted={wanted}
      passphrase={passphrase}
      busy={busy}
      error={error}
      onPassphrase={setPassphrase}
      onUnlock={() => void unlock()}
      onNotNow={() => void notNow()}
    />
  );
};
