/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The 3D render a prompt is written for, to take along with it: saved as a
 * picture, or copied, to upload with the prompt to another image tool. The
 * prompt asks for it as its base, the one reliable way to keep the geometry,
 * the camera and the distances; the app's own render sends it by itself.
 * With a Blender still, it is the still's reference sheet: the still, and
 * each piece in it cut out and numbered as the prompt numbers it.
 */

import {useState} from 'react';
import {Check, Copy, ImageDown, Loader2} from 'lucide-react';
import {downloadFile} from '../app/shellBridge';

interface Props {
  /** The view as a PNG data URL, at the frame the prompt describes; null when there is nothing to take. */
  capture: () => string | null | Promise<string | null>;
  /** The saved picture's name, without its extension. */
  fileName: string;
  /** What the picture is called on the buttons: "3D picture", "reference sheet". */
  what?: string;
}

const button =
  'flex items-center gap-1.5 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-semibold transition-colors disabled:opacity-50';

export function RenderBaseButtons({capture, fileName, what = '3D picture'}: Props) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  const take = async () => {
    setBusy(true);
    try {
      return await capture();
    } catch {
      return null;
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    const picture = await take();
    if (!picture) return;
    // As a blob, not the data URL itself: a reference sheet's is megabytes long. Decoded here, as the page may not fetch data URLs.
    const bytes = Uint8Array.from(atob(picture.slice(picture.indexOf(',') + 1)), (c) => c.charCodeAt(0));
    // Asks where to save, as the desktop app does; the picture was captured first, so a browser's picker may find the click gone and download plainly.
    await downloadFile(new Blob([bytes], {type: 'image/png'}), `${fileName}.png`);
  };

  const copy = async () => {
    try {
      const picture = await take();
      if (!picture) throw new Error('nothing to copy');
      // The desktop app's own clipboard; in a browser, the page's.
      const copyImage = window.desktop?.ai?.copyImage;
      if (copyImage) {
        if (!(await copyImage(picture))) throw new Error('not copied');
      } else {
        const blob = await (await fetch(picture)).blob();
        await navigator.clipboard.write([new ClipboardItem({'image/png': blob})]);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setFailed(true);
      setTimeout(() => setFailed(false), 2500);
    }
  };

  return (
    <>
      <button onClick={() => { void save(); }} disabled={busy} className={button} title={`The ${what} of this view, to upload with the prompt as its base`} data-testid="render-base-save">
        {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <ImageDown className="w-3 h-3" />}
        Save {what}
      </button>
      <button onClick={() => { void copy(); }} disabled={busy} className={button} title={`The ${what} of this view, to paste with the prompt as its base`} data-testid="render-base-copy">
        {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
        {failed ? 'Could not copy it' : `Copy ${what}`}
      </button>
    </>
  );
}
