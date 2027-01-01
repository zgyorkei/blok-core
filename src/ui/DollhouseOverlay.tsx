/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Shows the dollhouse render, or why it did not happen.
 *
 * In the desktop app it opens on the Blender still of the axonometric's view,
 * and the AI render is asked for from there, starting from that still.
 * The prompt is always available even when generation fails or no key is
 * set — the text is the fallback that needs nothing.
 */

import React, {useState} from 'react';
import {AlertTriangle, Check, Copy, Loader2, Sparkles, X} from 'lucide-react';
import {blenderPicture, BlenderControls, BlenderStill} from './blender/useBlender';
import {BlenderStillPanel} from './BlenderStillPanel';
import {crossOriginFor} from './crossOriginFor';

interface DollhouseOverlayProps {
  open: boolean;
  onClose: () => void;
  busy: boolean;
  error: string | null;
  /** Cached filename of the generated image. */
  file: string | null;
  prompt: string;
  /** The blockout the render was conditioned on, as a data URL. */
  reference: string | null;
  /** What the render was billed as, in tokens. */
  usage?: string | null;
  /** Blender, for the still the AI render starts from; without it the render is asked for at once. */
  blender?: BlenderControls;
  still?: BlenderStill | null;
  onRenderStill?: () => void;
  onGenerate?: () => void;
}

export const DollhouseOverlay: React.FC<DollhouseOverlayProps> = ({
  open,
  onClose,
  busy,
  error,
  file,
  prompt,
  reference,
  usage = null,
  blender,
  still = null,
  onRenderStill,
  onGenerate,
}) => {
  const [copied, setCopied] = useState(false);
  const [showPrompt, setShowPrompt] = useState(false);
  const bridge = typeof window !== 'undefined' ? window.desktop : undefined;

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-5xl max-h-[90vh] bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        <div className="flex items-center justify-between p-4 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-violet-400" />
            <h3 className="font-bold text-white text-base">Dollhouse render</h3>
          </div>
          <div className="flex items-center gap-2">
            {onGenerate && blender?.available && (
              <button
                onClick={onGenerate}
                disabled={busy || Boolean(blender.progress)}
                data-testid="dollhouse-generate"
                title={still ? 'An AI render starting from the Blender still' : 'An AI render starting from the axonometric view'}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-violet-700 hover:bg-violet-600 disabled:bg-slate-800 disabled:text-slate-500 text-white text-[11px] font-semibold transition-colors"
              >
                <Sparkles className="w-3 h-3" />
                {file ? 'Generate again' : 'Generate AI image'}
              </button>
            )}
            <button
              onClick={() => setShowPrompt((value) => !value)}
              className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-semibold transition-colors"
            >
              {showPrompt ? 'Hide prompt' : 'Show prompt'}
            </button>
            <button
              onClick={() => {
                void navigator.clipboard.writeText(prompt);
                setCopied(true);
                setTimeout(() => setCopied(false), 1600);
              }}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-semibold transition-colors"
            >
              {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
              Copy prompt
            </button>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-auto p-4">
          {busy ? (
            <div className="text-center text-slate-300 py-16">
              <Loader2 className="w-7 h-7 animate-spin mx-auto mb-3 text-violet-400" />
              <div className="text-sm font-semibold">Rendering the whole flat…</div>
              <div className="text-[11px] text-slate-500 mt-1">
                Sending the {still ? 'Blender still' : 'cutaway blockout'} with the prompt. Usually 10–40 seconds.
              </div>
            </div>
          ) : error ? (
            <div className="max-w-xl mx-auto text-center py-10">
              <AlertTriangle className="w-7 h-7 mx-auto mb-3 text-rose-400" />
              <div className="text-sm font-semibold text-rose-200">That did not work</div>
              <p className="text-[11px] text-slate-400 mt-2 leading-relaxed break-words">{error}</p>
              <p className="text-[11px] text-slate-500 mt-3">
                The prompt above still works in any image tool, and the axonometric view itself is unaffected.
              </p>
            </div>
          ) : file && bridge?.items ? (
            <>
              <img
                src={bridge.items.mediaUrl(file)}
                crossOrigin={crossOriginFor(bridge.items.mediaUrl(file))}
                alt="Dollhouse render of the plan"
                className="w-full rounded-lg"
              />
              {usage && (
                <p data-testid="render-usage" className="mt-1.5 text-[10px] font-mono text-slate-500">
                  {usage}
                </p>
              )}
            </>
          ) : blender?.available && onRenderStill ? (
            <div className="flex flex-col items-center justify-center py-6">
              <BlenderStillPanel
                blender={blender}
                picture={still ? blenderPicture(still.key, 'full.png') : null}
                alt="Blender still of the dollhouse"
                onRender={onRenderStill}
              />
              {still && (still.overlap ?? 1) < 0.999 && !blender.progress && (
                <div className="mt-3 text-center" data-testid="blender-still-near">
                  <p className="text-[11px] text-slate-400">
                    Rendered from a nearby angle: it shows about {Math.round((still.overlap ?? 1) * 100)}% of this view.
                  </p>
                  <button
                    onClick={onRenderStill}
                    className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-amber-700 hover:bg-amber-600 text-white text-[11px] font-semibold"
                  >
                    Render from exactly this angle
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="text-center text-slate-400 py-16 text-sm">Nothing rendered yet.</div>
          )}

          {showPrompt && (
            <div className="mt-4 grid grid-cols-1 lg:grid-cols-[1fr_260px] gap-4">
              <pre className="whitespace-pre-wrap font-mono text-[11px] text-slate-300 leading-relaxed bg-slate-950 rounded-lg p-3">
                {prompt}
              </pre>
              {reference && (
                <div>
                  <div className="text-[10px] font-mono uppercase text-slate-500 mb-1">Sent as the reference</div>
                  <img src={reference} alt="Cutaway blockout" className="w-full rounded-lg border border-slate-800" />
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
