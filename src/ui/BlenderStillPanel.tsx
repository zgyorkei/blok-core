/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Where a view's Blender still is made: setting Blender up the first time,
 * rendering the view with its progress, and the still itself once there,
 * full frame on a click.
 */

import {useEffect, useState} from 'react';
import {createPortal} from 'react-dom';
import {AlertTriangle, Download, FolderOpen, Loader2, Maximize2, Square, Sun, X} from 'lucide-react';
import {BlenderControls} from './blender/useBlender';
import {blenderBridge} from '../app/blenderBridge';
import {crossOriginFor} from './crossOriginFor';

interface Props {
  blender: BlenderControls;
  /** The still's picture, when this view has one. */
  picture: string | null;
  alt: string;
  onRender: () => void;
}

const megabytes = (bytes: number) => `${Math.round(bytes / 1_000_000)} MB`;

const STEPS: Record<string, string> = {
  download: 'Downloading Blender',
  check: 'Checking the download',
  unpack: 'Unpacking Blender',
  prepare: 'Getting the scene ready',
  full: 'Rendering',
  index: 'Rendering',
};

/**
 * The still where it is shown, and full frame on a click: over the whole window, at the most of its size the window
 * holds; Esc, a click on it or the close button puts it back.
 */
function StillPicture({picture, alt}: {picture: string; alt: string}) {
  const [full, setFull] = useState(false);
  // Its scene as a .blend: the job the picture is from, by its key in the picture's address.
  const key = /blender-jobs\/([0-9a-f]{40})\//.exec(picture)?.[1] ?? null;
  // The desktop app's, else a browser's web bridge's (src/app/blenderBridge.ts); its own `this` kept.
  const bridge = blenderBridge();
  const saveBlend = bridge?.saveBlend?.bind(bridge);
  const [blendState, setBlendState] = useState<'making' | 'saved' | null>(null);
  const [blendError, setBlendError] = useState<string | null>(null);
  const toBlend = async () => {
    if (!key || !saveBlend) return;
    setBlendError(null);
    setBlendState('making');
    try {
      const done = await saveBlend(key, alt);
      setBlendState(done.saved ? 'saved' : null);
    } catch (failure) {
      setBlendState(null);
      setBlendError((failure instanceof Error ? failure.message : String(failure)).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
    }
  };
  useEffect(() => {
    if (!full) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setFull(false);
      }
    };
    window.addEventListener('keydown', close, true);
    return () => window.removeEventListener('keydown', close, true);
  }, [full]);
  return (
    <div className="relative w-full h-full">
      <button
        onClick={() => setFull(true)}
        title="See it full frame"
        className="group relative w-full h-full flex items-center justify-center cursor-zoom-in focus:outline-none"
      >
        <img src={picture} alt={alt} crossOrigin={crossOriginFor(picture)} data-testid="blender-still" className="max-w-full max-h-full object-contain rounded-lg" />
        <span className="absolute top-2 right-2 flex items-center gap-1 px-2 py-1 rounded-md bg-slate-950/75 text-[10px] font-semibold text-slate-200 opacity-70 group-hover:opacity-100 pointer-events-none">
          <Maximize2 className="w-3 h-3" />
          Full frame
        </span>
      </button>
      {key && saveBlend && (
        <div className="absolute top-2 left-2 flex flex-col items-start gap-1">
          <button
            onClick={() => void toBlend()}
            disabled={blendState === 'making'}
            title="The scene this still is rendered from, to open in Blender: its pieces, light and camera, textures packed in"
            className="flex items-center gap-1 px-2 py-1 rounded-md bg-slate-950/75 hover:bg-slate-900 text-[10px] font-semibold text-slate-200 disabled:opacity-70"
            data-testid="blender-save-blend"
          >
            {blendState === 'making' ? <Loader2 className="w-3 h-3 animate-spin" /> : <Download className="w-3 h-3" />}
            {blendState === 'making' ? 'Making the .blend' : blendState === 'saved' ? 'Saved as .blend' : 'Save as .blend'}
          </button>
          {blendError && <span className="max-w-[16rem] px-2 py-1 rounded-md bg-rose-950/90 text-[10px] text-rose-100">{blendError}</span>}
        </div>
      )}
      {full &&
        createPortal(
          <div
            data-testid="blender-still-full"
            onClick={() => setFull(false)}
            className="fixed inset-0 z-[100] bg-black/95 flex items-center justify-center p-4 cursor-zoom-out"
          >
            {/* As large as the window holds, up or down, its shape kept. */}
            <img src={picture} alt={alt} crossOrigin={crossOriginFor(picture)} className="w-full h-full object-contain" />
            <button
              onClick={() => setFull(false)}
              title="Close (Esc)"
              className="absolute top-3 right-3 p-2 rounded-lg bg-slate-900/80 text-slate-200 hover:text-white hover:bg-slate-800"
            >
              <X className="w-5 h-5" />
            </button>
          </div>,
          document.body,
        )}
    </div>
  );
}

export function BlenderStillPanel({blender, picture, alt, onRender}: Props) {
  const {status, progress, error} = blender;

  if (progress) {
    const share = progress.share;
    const detail =
      progress.kind === 'install' && progress.done && progress.total
        ? `${megabytes(progress.done)} of ${megabytes(progress.total)}`
        : progress.kind === 'render' && progress.done && progress.total
          ? `sample ${progress.done} of ${progress.total}`
          : null;
    return (
      <div className="text-center text-slate-300 w-80" data-testid="blender-progress">
        <Loader2 className="w-7 h-7 animate-spin mx-auto mb-3 text-amber-400" />
        <div className="text-sm font-semibold">{STEPS[progress.step] ?? 'Working'}…</div>
        <div className="mt-3 h-1.5 rounded-full bg-slate-800 overflow-hidden">
          <div className="h-full bg-amber-500 transition-all" style={{width: `${Math.round((share ?? 0) * 100)}%`}} />
        </div>
        {detail && <div className="text-[11px] text-slate-500 mt-1.5 font-mono">{detail}</div>}
        {progress.kind === 'render' && (
          <>
            <p className="text-[11px] text-slate-500 mt-2">A still takes a few minutes on this computer.</p>
            <button
              onClick={() => { void blender.stop(); }}
              className="mt-3 inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-semibold"
            >
              <Square className="w-3 h-3" />
              Stop
            </button>
          </>
        )}
      </div>
    );
  }

  if (picture) {
    return <StillPicture picture={picture} alt={alt} />;
  }

  const failed = error && (
    <p className="text-[11px] text-rose-300 mt-3 break-words" data-testid="blender-error">
      <AlertTriangle className="w-3.5 h-3.5 inline mr-1 -mt-0.5" />
      {error}
    </p>
  );

  if (!status) {
    return (
      <div className="text-center text-slate-400">
        <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-slate-500" />
        <div className="text-[11px]">Looking for Blender…</div>
      </div>
    );
  }

  if (!status.ready) {
    return (
      <div className="max-w-md text-center text-slate-400" data-testid="blender-setup">
        <Sun className="w-7 h-7 mx-auto mb-3 text-amber-400" />
        <div className="text-sm font-semibold text-slate-200">Stills are rendered in Blender</div>
        <p className="text-[11px] mt-2 leading-relaxed">
          Blender, the free 3D program, renders this view with the pieces&apos; own models, the materials and the daylight. The app gets Blender{' '}
          {status.fetches} from blender.org once ({megabytes(status.download)}), checks it, and keeps it on this computer for every project.
        </p>
        <div className="mt-4 flex items-center justify-center gap-2">
          <button
            onClick={() => { void blender.install(); }}
            data-testid="blender-install"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold"
          >
            <Download className="w-3.5 h-3.5" />
            Set up Blender
          </button>
          <button
            onClick={() => { void blender.choose(); }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            Use one I have
          </button>
        </div>
        {failed}
      </div>
    );
  }

  return (
    <div className="max-w-md text-center text-slate-400">
      <Sun className="w-7 h-7 mx-auto mb-3 text-amber-400" />
      <div className="text-sm font-semibold text-slate-200">No Blender still of this heading yet</div>
      <p className="text-[11px] mt-2 leading-relaxed">
        Rendered in Blender {status.version}, with the pieces&apos; own models, your flooring and daylight through the windows. The still is the base of
        an AI render, and its reference sheet numbers every piece in it.
      </p>
      <button
        onClick={onRender}
        data-testid="blender-render"
        className="mt-4 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold"
      >
        <Sun className="w-3.5 h-3.5" />
        Render in Blender
      </button>
      {failed}
    </div>
  );
}
