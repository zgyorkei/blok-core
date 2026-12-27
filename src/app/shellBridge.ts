/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * What the desktop shell does for the page's window (AICP.CHROME.SHELL): this build's version (`appVersion`, shown on the
 * project list) and where a file the page makes is saved (`downloadFile`: the export, a picture, a list, the render
 * prompts). In the desktop app it is the shell's own, as before: `window.desktop.appVersion` answers the version, and a
 * plain anchor download makes the shell's will-download handler ask where to save (electron/shell.cjs). In the browser-only
 * build there is no `window.desktop`, and an app may set a web shell instead (`setWebShell`): the version from a service on
 * this computer, and Chrome's save picker, so each download asks where to save as the desktop app's does (BLOK.AI's
 * src/chromeApp/webShell.ts). The page never gets a partial `window.desktop`, since apps read `!window.desktop` to know
 * they are in a browser.
 *
 * Without a web shell nothing changes: no version is shown in a browser, and a download is the browser's own.
 */

/** What a browser's web shell gives the page. Both parts are optional: an app sets what it can answer. */
export interface WebShell {
  /** This build's version. May reject: the project list then shows none. */
  appVersion?: () => Promise<string>;
  /**
   * Asks where `blob` goes, named `name`, and writes it there. True when it took the file (saved, or the person cancelled);
   * false, or a throw, when it could not ask (no picker, or the click was gone by then): the page then downloads it plainly.
   */
  saveFile?: (blob: Blob, name: string) => Promise<boolean>;
}

let WEB: WebShell | null = null;

/** Whether the page runs in the desktop app: it has its `window.desktop`. False in a browser and in plain Node. */
const inDesktopApp = (): boolean => typeof window !== 'undefined' && Boolean(window.desktop);

/**
 * Sets the web shell the browser build reaches, or takes it away with null. An app sets it once at start, before the first
 * render. In the desktop app it is never used: the shell's own `window.desktop` stays what answers.
 */
export function setWebShell(shell: WebShell | null): void {
  WEB = shell;
}

/**
 * This build's version: the desktop app's `window.desktop.appVersion` where the page runs in the desktop app (null where it
 * has none, as before builds had their own); otherwise the web shell's; null without either. Rejects when the answer fails.
 */
export async function appVersion(): Promise<string | null> {
  if (typeof window !== 'undefined' && window.desktop) {
    const own = window.desktop.appVersion;
    return own ? own() : null;
  }
  const web = WEB?.appVersion;
  return web ? web() : null;
}

/** The plain download: a detached anchor, which the desktop shell's will-download asks where to save, and a browser files by its own setting. */
function anchorDownload(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  // Not at once: a browser may read the blob after the click.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * Saves a file the page made, asking where: in a browser with a web shell, Chrome's save picker (named `name`); else the plain
 * download (the desktop app's shell asks where to save by itself). The plain download is done before this returns where no
 * web shell is asked, and after it where one declined or failed, so call it from the click that asked for the file.
 */
export function downloadFile(blob: Blob, name: string): Promise<void> {
  const save = inDesktopApp() ? undefined : WEB?.saveFile;
  if (!save) {
    anchorDownload(blob, name);
    return Promise.resolve();
  }
  let asked: Promise<boolean>;
  try {
    asked = save(blob, name);
  } catch (error) {
    asked = Promise.reject(error instanceof Error ? error : new Error(String(error)));
  }
  return asked.then(
    (took) => {
      if (!took) anchorDownload(blob, name);
    },
    () => anchorDownload(blob, name),
  );
}
