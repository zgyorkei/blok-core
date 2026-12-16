/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/// <reference types="node" />

// Every module the package exports loads: each entry of package.json's exports map, each file it
// reaches. A module that imports something outside the package (an app's file) fails here. The
// Electron side (./electron/*, CommonJS) loads both as an app's main process requires it and as
// an ES module imports it, Electron faked (test/electron/fakeElectron.cjs), and requires nothing
// but its own files, Node's and its optional peers. The build scripts (./build/*) are reached by
// the package's name, as an app's vite config and npm scripts reach them.
import {spawnSync} from 'node:child_process';
import {readdirSync, readFileSync} from 'node:fs';
import {builtinModules, createRequire} from 'node:module';
import {dirname, join, relative} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {beforeAll, describe, expect, it} from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
  exports: Record<string, string>;
  peerDependencies?: Record<string, string>;
  peerDependenciesMeta?: Record<string, {optional?: boolean}>;
};

/** The modules (not tests) an export pattern such as "./src/data/*.ts" or "./src/ui/*.tsx" reaches, in its folder and below. */
function modulesOf(target: string): string[] {
  const match = /^(.*)\/\*(\.tsx?)$/.exec(target);
  if (!match) return [];
  const [, folder, ext] = match;
  const walk = (dir: string): string[] =>
    readdirSync(dir, {withFileTypes: true}).flatMap((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return walk(path);
      return entry.name.endsWith(ext) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
    });
  return walk(join(root, folder));
}

/** What a module may import besides the package: three, React and the icons, the peer dependencies. */
const PEERS = /^(three|react|react-dom|lucide-react)(\/|$)/;

const modules = [...new Set(Object.values(pkg.exports).flatMap(modulesOf))];

describe('the exports', () => {
  it('reach the types, the data, the 3D scene, the projects, the UI and the MCP core', () => {
    expect(Object.keys(pkg.exports)).toEqual(
      expect.arrayContaining(['./types/*', './data/*', './three/*', './projects/*', './ui/*', './ui/hooks/*', './mcp/*', './electron/*', './build/*']),
    );
    expect(modules.length).toBeGreaterThan(20);
  });

  it.each(modules.map((file) => [relative(root, file).replace(/\\/g, '/'), file]))('%s loads', async (_name, file) => {
    const loaded: unknown = await import(pathToFileURL(file).href);
    expect(loaded).toBeTypeOf('object');
  });

  it('import nothing from outside the package', () => {
    const outside: string[] = [];
    for (const file of modules) {
      const source = readFileSync(file, 'utf8');
      for (const [, spec] of source.matchAll(/(?:from |import\(|import )'([^']+)'/g)) {
        if (spec.startsWith('.')) {
          if (relative(join(root, 'src'), join(dirname(file), spec)).startsWith('..')) outside.push(`${file}: ${spec}`);
        } else if (!PEERS.test(spec)) {
          outside.push(`${relative(root, file)}: ${spec}`);
        }
      }
    }
    expect(outside).toEqual([]);
  });
});

/** The CommonJS files an export pattern such as "./electron/*" reaches, in its folder and below (no specs). */
function scriptsOf(target: string): string[] {
  const match = /^\.\/(electron)\/\*$/.exec(target);
  if (!match) return [];
  const walk = (dir: string): string[] =>
    readdirSync(dir, {withFileTypes: true}).flatMap((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return walk(path);
      return entry.name.endsWith('.cjs') && !/\.test\./.test(entry.name) ? [path] : [];
    });
  return walk(join(root, match[1]));
}

/** What the Electron side may require or import besides its own files and Node's: Electron, and what it uses when there. */
const OPTIONAL_PEERS = ['electron', 'playwright-core', 'fflate', 'draco3dgltf', 'shop-teacher', '@gltf-transform/core', '@gltf-transform/extensions', 'pdfjs-dist'];
/** The package a bare specifier names: its first part, or its first two where it is scoped. */
const packageOf = (spec: string) => spec.split('/').slice(0, spec.startsWith('@') ? 2 : 1).join('/');
const FAKE_ELECTRON = join(root, 'test', 'electron', 'fakeElectron.cjs');
const scripts = [...new Set(Object.values(pkg.exports).flatMap(scriptsOf))];
const named = (file: string) => relative(root, file).replace(/\\/g, '/');

describe('the Electron side', () => {
  const require = createRequire(import.meta.url);
  require(FAKE_ELECTRON);

  it('is exported as it is, the shell and its modules among it', () => {
    expect(pkg.exports['./electron/*']).toBe('./electron/*');
    expect(scripts.map(named)).toEqual(expect.arrayContaining(['electron/shell.cjs', 'electron/preload.cjs', 'electron/bridgeSpec.cjs', 'electron/modules/app.cjs']));
    expect(scripts.length).toBeGreaterThan(40);
  });

  it.each(scripts.map((file) => [named(file), file]))('%s loads from CommonJS', (_name, file) => {
    const loaded: unknown = require(file);
    expect(['object', 'function']).toContain(typeof loaded);
  });

  describe('from an ES module', () => {
    /** What a plain Node process, Electron faked, got from importing each file: its default export's type, or the error. */
    let imported = new Map<string, string>();
    beforeAll(() => {
      const script = [
        "import {pathToFileURL} from 'node:url';",
        'const out = {};',
        'for (const file of JSON.parse(process.env.BLOK_CORE_SCRIPTS)) {',
        '  try { out[file] = typeof (await import(pathToFileURL(file).href)).default; }',
        "  catch (error) { out[file] = 'failed: ' + String(error && error.message || error); }",
        '}',
        'process.stdout.write(JSON.stringify(out), () => process.exit(0));',
      ].join('\n');
      const run = spawnSync(process.execPath, ['-r', FAKE_ELECTRON, '--input-type=module', '-e', script], {
        cwd: root,
        env: {...process.env, BLOK_CORE_SCRIPTS: JSON.stringify(scripts)},
        encoding: 'utf8',
        timeout: 60_000,
      });
      expect(run.status, run.stderr).toBe(0);
      imported = new Map(Object.entries(JSON.parse(run.stdout) as Record<string, string>));
    }, 70_000);

    it.each(scripts.map((file) => [named(file), file]))('%s loads', (_name, file) => {
      expect(['object', 'function']).toContain(imported.get(file));
    });
  });

  it('requires nothing but its own files, Node\'s and its optional peers', () => {
    const outside: string[] = [];
    const ownRoot = join(root, 'electron');
    for (const file of scripts) {
      // What a comment shows (an app's use of the library, say) is not a require.
      const source = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      for (const [, spec] of source.matchAll(/(?:require|import)\('([^']+)'\)/g)) {
        if (spec.startsWith('.')) {
          if (relative(ownRoot, join(dirname(file), spec)).startsWith('..')) outside.push(`${named(file)}: ${spec}`);
        } else if (!spec.startsWith('node:') && !builtinModules.includes(spec) && !OPTIONAL_PEERS.includes(packageOf(spec))) {
          outside.push(`${named(file)}: ${spec}`);
        }
      }
    }
    expect(outside).toEqual([]);
  });

  it('is reached by the package\'s name, as are the build scripts', () => {
    // Node's own resolution (the package refers to itself by its exports), not the test runner's.
    const script = [
      "import {createRequire} from 'node:module';",
      "const require = createRequire(process.cwd() + '/package.json');",
      "const identity = require('blok-core/electron/identity.cjs');",
      "const licences = await import('blok-core/build/vite-licenses.mjs');",
      "process.stdout.write(JSON.stringify([typeof identity.registerAppIdentity, typeof licences.thirdPartyLicences]), () => process.exit(0));",
    ].join('\n');
    const run = spawnSync(process.execPath, ['-r', FAKE_ELECTRON, '--input-type=module', '-e', script], {cwd: root, encoding: 'utf8', timeout: 30_000});
    expect(run.status, run.stderr).toBe(0);
    expect(JSON.parse(run.stdout)).toEqual(['function', 'function']);
    expect(pkg.exports['./build/*']).toBe('./build/*');
  }, 40_000); // a Node process of its own, which takes seconds to start while the other spec files run

  it('names those peers in package.json, each optional (an app installs what it uses)', () => {
    expect(Object.keys(pkg.peerDependencies ?? {})).toEqual(expect.arrayContaining(OPTIONAL_PEERS));
    for (const name of OPTIONAL_PEERS) expect(pkg.peerDependenciesMeta?.[name]?.optional, name).toBe(true);
  });
});
