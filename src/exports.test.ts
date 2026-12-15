/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/// <reference types="node" />

// Every module the package exports loads: each entry of package.json's exports map, each file it
// reaches. A module that imports something outside the package (an app's file) fails here.
import {readdirSync, readFileSync} from 'node:fs';
import {dirname, join, relative} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {describe, expect, it} from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {exports: Record<string, string>};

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
      expect.arrayContaining(['./types/*', './data/*', './three/*', './projects/*', './ui/*', './ui/hooks/*', './mcp/*']),
    );
    expect(modules.length).toBeGreaterThan(20);
  });

  it.each(modules.map((file) => [relative(root, file).replace(/\\/g, '/'), file]))('%s loads', async (_name, file) => {
    const loaded = await import(pathToFileURL(file).href);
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
