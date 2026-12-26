/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The app's settings, opened from the projects page. BLOK.CLAUDE-ROUTE: which
 * way the AI calls go. "Use Claude Code's sign-in" is on unless switched off:
 * the calls Claude can answer then go first through the Claude Code installed
 * and signed in on this computer, on the person's Claude plan, and only then
 * to the own keys (AICP.AI-KEYS, AiKeysSettings.tsx), in the order listed. The
 * app never reads that sign-in; it only looks whether Claude Code is here
 * (electron/ai/claudeCode.cjs).
 */

import React, {useEffect, useState} from 'react';
import {Settings, X} from 'lucide-react';
import {claudeCodeState, taskLabel} from '../../data/aiRoutes';
import {AiKeyConfig, AiRoutes, StreetViewConfig} from '../../types/items';
import {aiBridge} from '../../app/aiBridge';
import {streetViewBridge} from '../../app/streetViewBridge';
import {appIdentity} from '../../app/identity';
import {AiKeysSettings} from './AiKeysSettings';

/** The variables the keys are read from when the bridge does not name them (electron/settings.cjs). */
const GEMINI_KEY_VARIABLE = 'GEMINI_API_KEY';
const STREET_VIEW_KEY_VARIABLE = 'GOOGLE_MAPS_API_KEY';

export const AppSettings: React.FC<{onClose: () => void}> = ({onClose}) => {
  // The desktop app's bridge, or the web bridge an app set in a browser (AICP.CHROME.AI).
  const bridge = aiBridge();
  const streetView = streetViewBridge();
  const [routes, setRoutes] = useState<AiRoutes | null>(null);
  const [aiKey, setAiKey] = useState<AiKeyConfig | null>(null);
  const [streetViewKey, setStreetViewKey] = useState<StreetViewConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    bridge
      ?.getRoutes?.()
      .then(setRoutes)
      .catch((failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)));
  }, [bridge]);
  // Only the variable's name and whether it is set are read, never a key; without an answer the usual names stand.
  useEffect(() => {
    bridge
      ?.getConfig?.()
      .then(setAiKey)
      .catch(() => setAiKey(null));
  }, [bridge]);
  useEffect(() => {
    streetView
      ?.getConfig?.()
      .then(setStreetViewKey)
      .catch(() => setStreetViewKey(null));
  }, [streetView]);
  const geminiVariable = aiKey?.keyVariable ?? GEMINI_KEY_VARIABLE;
  const streetViewVariable = streetViewKey?.keyVariable ?? STREET_VIEW_KEY_VARIABLE;

  const setUse = async (on: boolean) => {
    if (!bridge?.setRoutes) return;
    setError(null);
    try {
      setRoutes(await bridge.setRoutes({useClaudeCode: on}));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4" role="dialog" aria-label="Settings" data-testid="app-settings">
      <div className="w-full max-w-xl max-h-[88vh] flex flex-col rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-start justify-between gap-3 p-4 border-b border-slate-800">
          <h3 className="font-bold text-white text-base flex items-center gap-2">
            <Settings className="w-4 h-4 text-sky-300" /> Settings
          </h3>
          <button onClick={onClose} className="p-1 rounded text-slate-500 hover:text-white" title="Close">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3 text-[12px] text-slate-300">
          <div className="text-xs font-semibold text-slate-100">AI</div>
          {!routes ? (
            <p className="text-slate-400">{error ?? 'The AI settings are in the desktop app.'}</p>
          ) : (
            <>
              <label className="flex items-start gap-2 cursor-pointer">
                <input type="checkbox" className="mt-0.5" checked={routes.useClaudeCode} onChange={(event) => void setUse(event.target.checked)} data-testid="use-claude-code" />
                <span>
                  <span className="text-slate-100 font-semibold">Use Claude Code&apos;s sign-in</span>
                  <span className="block text-[11px] text-slate-400">
                    The AI calls Claude can answer go first through the Claude Code installed and signed in on this computer, and count against your Claude plan.
                    When one cannot be answered that way, it goes on to your own keys below, in their order. Off, the calls go to your own keys only.
                  </span>
                </span>
              </label>
              <p className="text-[11px] text-slate-400" data-testid="claude-code-state">
                {claudeCodeState(routes)}
              </p>
              <div className="text-[11px] text-slate-400 space-y-0.5">
                <div className="text-slate-200">What goes through it</div>
                {Object.entries(routes.models).map(([task, model]) => (
                  <div key={task} data-testid={`claude-task-${task}`}>
                    {taskLabel(task)}: Claude ({model})
                  </div>
                ))}
                <div>
                  Images are still made with Gemini, its key saved below or in <span className="font-mono">{geminiVariable}</span>: Claude does not make images.
                </div>
              </div>
              <div className="text-[11px] text-slate-400 space-y-0.5" data-testid="key-variables">
                <div className="text-slate-200">Keys</div>
                <div data-testid="gemini-key-variable">
                  The Gemini key comes from the environment variable <span className="font-mono text-slate-200">{geminiVariable}</span> or is saved below
                  {aiKey ? (aiKey.hasKey ? ' (set)' : ' (not set, or locked)') : ''}.
                </div>
                {streetView && (
                  <div data-testid="street-view-key-variable">
                    The Street View key (Google Maps Platform) comes from <span className="font-mono text-slate-200">{streetViewVariable}</span> or is saved below
                    {streetViewKey ? (streetViewKey.hasKey ? ' (set)' : ' (not set, or locked)') : ''}.
                  </div>
                )}
                <div>
                  No key is kept in a project. A variable is read when the app starts and wins over a key saved below; a saved key is kept only in the
                  app&apos;s locked keys&apos; file.
                </div>
              </div>
              <AiKeysSettings useClaudeCode={routes.useClaudeCode} />
              <p className="text-[11px] text-slate-500">
                {appIdentity().name} never reads Claude Code&apos;s sign-in: it starts Claude Code, which signs in itself. A call that fails or is passed over leaves one line
                in <span className="font-mono">{routes.log}</span> in the data folder: the time, the task, the route and the first line of the error, never a
                key, a request or an answer.
              </p>
              {error && <p className="text-[11px] text-amber-200">{error}</p>}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
