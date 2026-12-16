/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Runs electron-builder against a current system 7-Zip.
 *
 * electron-builder 26 no longer depends on `7zip-bin`. Left alone, it downloads
 * its own 7za from GitHub (electron-builder-binaries, "7zip@1.0.0") the first
 * time it needs one. This script finds an installed 7-Zip and hands its
 * absolute path to electron-builder in ELECTRON_BUILDER_7ZIP_PATH, so nothing
 * is downloaded and nothing but the system 7-Zip compresses the payload. 7z
 * takes every switch that 7za does, and is run in place so that 7z.dll (or
 * the p7zip plugins) stay beside it.
 * build/purge-7zip-bin.mjs still deletes the flagged 7za 21.07 binaries if a
 * package ever brings `7zip-bin` back.
 *
 * Run from the app's root (build/app.mjs), with the app's own
 * electron-builder.yml. Any arguments are forwarded to electron-builder:
 *
 *   node node_modules/blok-core/build/build-desktop.mjs            # installer + portable
 *   node node_modules/blok-core/build/build-desktop.mjs --dir      # unpacked app only
 *
 * Every build gets a version of its own, from when it was made, so a newer
 * installer is an upgrade of the one installed: it replaces the program in
 * place, keeps the data folder, and Windows' list of apps shows which build
 * it is. <its env prefix>_VERSION (BLOKAI_VERSION for BLOK.AI) sets one by hand.
 */

import {spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {join, resolve} from 'node:path';

import {LIB, ROOT, setting} from './app.mjs';

const isWindows = process.platform === 'win32';
const EXEC_TIMEOUT = 15_000;

/** Locations a current 7-Zip is likely to live, best first. */
function candidates() {
  const found = [];
  if (process.env.SEVENZIP_PATH) found.push(process.env.SEVENZIP_PATH);

  if (isWindows) {
    for (const base of [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]) {
      if (base) found.push(join(base, '7-Zip', '7z.exe'));
    }
  } else {
    found.push('/opt/homebrew/bin/7z', '/usr/local/bin/7z', '/usr/bin/7z', '/usr/bin/7za');
  }

  return found;
}

/** Resolves a command on PATH to an absolute path, or null. */
function resolveOnPath(name) {
  const probe = spawnSync(isWindows ? 'where' : 'which', [name], {
    encoding: 'utf8',
    timeout: EXEC_TIMEOUT,
  });
  if (probe.status !== 0) return null;

  const first = (probe.stdout || '').split(/\r?\n/).find((line) => line.trim());
  return first && existsSync(first.trim()) ? first.trim() : null;
}

function locate7zip() {
  for (const candidate of candidates()) {
    if (existsSync(candidate)) return candidate;
  }

  for (const name of ['7z', '7za', '7zz']) {
    const resolved = resolveOnPath(name);
    if (resolved) return resolved;
  }

  return null;
}

function version(sevenZip) {
  const probe = spawnSync(sevenZip, ['i'], {encoding: 'utf8', timeout: EXEC_TIMEOUT});
  const match = /7-Zip[^\d]*([\d.]+)/.exec(`${probe.stdout || ''}${probe.stderr || ''}`);
  return match ? match[1] : 'unknown';
}

/**
 * The build's version, from the time: year.monthday.hourminute, 2026.1019.1530
 * for 19 October 2026 at 15:30. Each part stays under 65536, as Windows' file
 * versions need, and later builds always compare higher.
 */
function buildVersion(now = new Date()) {
  const month = now.getMonth() + 1;
  return `${now.getFullYear()}.${month * 100 + now.getDate()}.${now.getHours() * 100 + now.getMinutes()}`;
}

const appVersion = setting('VERSION') || buildVersion();
console.log(`build-desktop: version ${appVersion}`);

const located = locate7zip();

if (!located) {
  console.error(
    [
      'build-desktop: no 7-Zip found.',
      '',
      'electron-builder needs 7-Zip to compress the installer payload. The copies it',
      'would otherwise use (7za 21.07 from 7zip-bin, or a download from GitHub) are',
      'flagged by security scanning (see blok-core\'s build/purge-7zip-bin.mjs), so a current',
      'system 7-Zip has to be present instead:',
      '',
      '  winget install 7zip.7zip        (Windows)',
      '  brew install sevenzip           (macOS)',
      '  apt install p7zip-full          (Debian/Ubuntu)',
      '',
      'Or point SEVENZIP_PATH at an existing executable.',
    ].join('\n'),
  );
  process.exit(1);
}

// electron-builder wants an absolute path to a file.
const sevenZip = resolve(located);
console.log(`build-desktop: using 7-Zip ${version(sevenZip)} at ${sevenZip}`);

// The third-party notices ship beside the app, made from what this build contains.
const notices = spawnSync(process.execPath, [join(LIB, 'build', 'third-party-notices.mjs')], {cwd: ROOT, stdio: 'inherit'});
if (notices.status !== 0) process.exit(notices.status ?? 1);

const builder = join(ROOT, 'node_modules', '.bin', isWindows ? 'electron-builder.cmd' : 'electron-builder');
// The version goes into the packaged app and the installer's name, leaving package.json as it is.
const result = spawnSync(builder, [...process.argv.slice(2), `-c.extraMetadata.version=${appVersion}`], {
  cwd: ROOT,
  env: {
    ...process.env,
    ELECTRON_BUILDER_7ZIP_PATH: sevenZip,
  },
  stdio: 'inherit',
  shell: isWindows,
});

process.exit(result.status ?? 1);
