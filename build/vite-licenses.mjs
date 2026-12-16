/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Records which npm packages the renderer bundle is made of, with their
 * licence texts, for the third-party notices (blok-core's build/third-party-notices.mjs).
 *
 * Only code that reaches the bundle counts: a dependency installed but never
 * imported, one used only by the build, or a module tree-shaken away entirely
 * is not listed. Written to build/notices/renderer.json, outside dist, so it
 * does not ship by itself. The app's vite.config adds it as a plugin; it runs
 * from the app's root (build/app.mjs).
 */

import {existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';

import {ROOT} from './app.mjs';
const OUT = join(ROOT, 'build', 'notices', 'renderer.json');
const LICENCE_FILE = /^(licen[cs]e|copying|notice)([-_.].*)?$/i;

/** The package folder a module id comes from, or null for the app's own code. */
function packageRoot(id) {
  const path = id.replace(/^\0/, '').split('?')[0].replace(/\\/g, '/');
  const at = path.lastIndexOf('/node_modules/');
  if (at < 0) return null;
  const rest = path.slice(at + '/node_modules/'.length).split('/');
  const name = rest[0].startsWith('@') ? `${rest[0]}/${rest[1]}` : rest[0];
  return `${path.slice(0, at)}/node_modules/${name}`;
}

function licenceOf(pkg) {
  if (typeof pkg.license === 'string') return pkg.license;
  if (pkg.license?.type) return pkg.license.type;
  if (Array.isArray(pkg.licenses)) return pkg.licenses.map((l) => l.type ?? l).join(' OR ');
  return 'UNKNOWN';
}

function describe(root) {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const files = readdirSync(root)
    .filter((name) => LICENCE_FILE.test(name))
    .sort()
    .map((name) => ({path: name, text: readFileSync(join(root, name), 'utf8').trim()}));
  const repository = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url;
  return {
    name: pkg.name,
    version: pkg.version,
    license: licenceOf(pkg),
    homepage: pkg.homepage ?? repository ?? '',
    files,
  };
}

export function thirdPartyLicences() {
  return {
    name: 'blok-core:third-party-licences',
    apply: 'build',
    generateBundle(_options, bundle) {
      const roots = new Set();
      for (const output of Object.values(bundle)) {
        if (output.type !== 'chunk') continue;
        const ids = output.modules
          ? Object.entries(output.modules)
              .filter(([, rendered]) => !rendered || rendered.renderedLength > 0)
              .map(([id]) => id)
          : (output.moduleIds ?? []);
        for (const id of ids) {
          const root = packageRoot(id);
          if (root && existsSync(join(root, 'package.json'))) roots.add(root);
        }
      }
      const packages = [...roots].map(describe).sort((a, b) => a.name.localeCompare(b.name));
      mkdirSync(dirname(OUT), {recursive: true});
      writeFileSync(OUT, JSON.stringify({packages}, null, 1));
    },
  };
}
