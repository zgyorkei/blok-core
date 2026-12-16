/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Writes the app's build/notices/THIRD-PARTY-NOTICES.txt: everything of others'
 * the installer ships, each with its licence text, from what the build actually
 * contains rather than a list kept by hand. Run from the app's root
 * (build/app.mjs), titled with its identity's name.
 *
 *   - the renderer's npm packages, as build/vite-licenses.mjs recorded them
 *     at the last `vite build`, and Tailwind's base styles in the stylesheet;
 *   - playwright-core, which the main process drives the browser with, and
 *     glTF-Transform and Draco's decoder, which it unpacks product pages' 3D
 *     models with;
 *   - Electron and Chromium, whose own licence files electron-builder puts
 *     beside the app;
 *   - the app's own sections (its panoramas, its data's credits), from the module
 *     its package.json names as blokCore.notices: it exports `sections`, each
 *     {title, write(kit)}, kit being {line, read, entry, mainPackage, ROOT}, and
 *     `blenderScripts`, the scripts it adds for Blender, as app.asar holds them;
 *   - the floor plan tool: Python and every package frozen into it, as
 *     build/plan-tools-notices.py traced them at the last freeze, with the
 *     AGPL source offer PyMuPDF calls for;
 *   - the 3D model tool, traced the same way, and TripoSR, whose code is in it;
 *   - Blender, fetched rather than shipped, and render.py with the app's own
 *     scripts for it, under the GPL as they use Blender's Python API.
 *
 * Run by build/build-desktop.mjs before electron-builder; the app's
 * electron-builder.yml puts the result beside its executable.
 */

import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

import {CONFIG, IDENTITY, LIB, ROOT} from './app.mjs';

const NAME = IDENTITY.name;
const NOTICES = join(ROOT, 'build', 'notices');
const OUT = join(NOTICES, 'THIRD-PARTY-NOTICES.txt');
const EXTRA = join(LIB, 'build', 'notices');
const read = (...parts) => readFileSync(join(...parts), 'utf8').trim();

function need(path, how) {
  if (!existsSync(path)) {
    console.error(`third-party-notices: ${path} is missing; ${how}`);
    process.exit(1);
  }
  return JSON.parse(readFileSync(path, 'utf8'));
}

const renderer = need(join(NOTICES, 'renderer.json'), 'run `npm run build` first');
const BUILD_TOOLS = 'run `node node_modules/blok-core/build/build-tools.mjs` first';
const planTools = need(join(ROOT, 'build', 'plan-tools', 'notices.json'), BUILD_TOOLS);
const modelTools = need(join(ROOT, 'build', 'model-tools', 'notices.json'), BUILD_TOOLS);
/** The app's own sections and Blender scripts (blokCore.notices). */
const appNotices = CONFIG.notices ? await import(pathToFileURL(join(ROOT, CONFIG.notices)).href) : {};
const appSections = appNotices.sections ?? [];
const blenderScripts = ['node_modules/blok-core/electron/blender/render.py', ...(appNotices.blenderScripts ?? [])];

/**
 * Packages in the Python tools whose wheels carry no licence text, or not the
 * whole of it: the text from blok-core's build/notices, and what else to say.
 */
const PACKAGE_EXTRAS = {
  pymupdf: {
    file: 'AGPL-3.0.txt',
    note: 'PyMuPDF and the MuPDF library it contains are by Artifex Software, Inc., licensed under the GNU Affero General Public License version 3 or a commercial licence from Artifex. This build has no commercial licence: see "The floor plan tool\'s source" above.',
  },
  'antlr4-python3-runtime': {file: 'antlr4-python3-runtime.txt'},
  tokenizers: {
    file: 'Apache-2.0.txt',
    note: 'The wheel carries no licence file; it declares the Apache License 2.0, whose text follows. By Hugging Face.',
  },
  rapidocr: {
    file: 'Apache-2.0.txt',
    note: 'The wheel carries no licence file; it declares the Apache License 2.0, whose text follows. RapidOCR includes text detection, recognition and orientation models from PaddleOCR by the PaddlePaddle Authors, also under the Apache License 2.0.',
  },
};

const RULE = '-'.repeat(80);
const out = [];
const line = (text = '') => out.push(text);

function entry({name, version, license, homepage, files}, extra = {}) {
  line(RULE);
  line(`${name}${version ? ` ${version}` : ''}`);
  line(`Licence: ${license}`);
  if (homepage) line(homepage.replace(/^git\+/, '').replace(/\.git$/, ''));
  if (extra.note) {
    line();
    line(extra.note);
  }
  for (const file of files) {
    line();
    if (files.length > 1) line(`[${file.path}]`);
    line(file.text);
  }
  if (extra.file) {
    line();
    line(read(EXTRA, extra.file));
  }
  if (!files.length && !extra.file) {
    line();
    line('No licence text is shipped with this package; see its homepage for the licence named above.');
  }
  line();
}

function heading(number, title) {
  line();
  line('='.repeat(80));
  line(`${number}. ${title}`);
  line('='.repeat(80));
  line();
}

line(`${NAME}: third-party notices`);
line();
line(`${NAME} ships the software and data of others listed here, each used under`);
line('its own licence, whose text follows its entry. This file is generated when the');
line('installer is built, from what the build contains.');
line();
const TITLES = ['Electron and Chromium', 'The app\'s interface', 'The item collector and product models', ...appSections.map((section) => section.title),
  'The floor plan tool', 'The 3D model tool', 'Blender'];
TITLES.forEach((title, at) => line(`  ${at + 1}. ${title}`));
const number = (title) => TITLES.indexOf(title) + 1;

heading(number('Electron and Chromium'), 'Electron and Chromium');
line('The app runs on Electron, under the MIT licence; Electron contains Chromium and');
line('its dependencies. Their licences are in LICENSE.electron.txt and');
line('LICENSES.chromium.html, in the same folder as this file.');

heading(number('The app\'s interface'), 'The app\'s interface');
line('npm packages compiled into the interface (resources\\app.asar, dist\\assets).');
line();
for (const pkg of renderer.packages) entry(pkg);
const tailwind = JSON.parse(readFileSync(join(ROOT, 'node_modules', 'tailwindcss', 'package.json'), 'utf8'));
entry(
  {name: 'tailwindcss', version: tailwind.version, license: tailwind.license, homepage: 'https://tailwindcss.com', files: [{path: 'LICENSE', text: read(ROOT, 'node_modules', 'tailwindcss', 'LICENSE')}]},
  {note: 'Its base styles are part of the stylesheet.'},
);

heading(number('The item collector and product models'), 'The item collector and product models');
line('The main process drives the Edge or Chrome already on the computer with');
line('playwright-core, and unpacks the 3D models product pages publish, when they');
line('are compressed with Draco, with glTF-Transform and Draco\'s decoder');
line('(resources\\app.asar, node_modules).');
line();
const playwright = JSON.parse(readFileSync(join(ROOT, 'node_modules', 'playwright-core', 'package.json'), 'utf8'));
entry({
  name: 'playwright-core',
  version: playwright.version,
  license: playwright.license,
  homepage: 'https://playwright.dev',
  files: ['LICENSE', 'NOTICE', 'ThirdPartyNotices.txt'].map((path) => ({path, text: read(ROOT, 'node_modules', 'playwright-core', path)})),
});
/** A package the main process ships, with its licence file, or the licence text from build/notices. */
const mainPackage = (dir, homepage, licenceFile, extra = {}) => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'node_modules', ...dir.split('/'), 'package.json'), 'utf8'));
  entry(
    {
      name: pkg.name,
      version: pkg.version,
      license: pkg.license,
      homepage,
      files: licenceFile ? [{path: licenceFile, text: read(ROOT, 'node_modules', ...dir.split('/'), licenceFile)}] : [],
    },
    extra,
  );
};
mainPackage('@gltf-transform/core', 'https://gltf-transform.dev', 'LICENSE.md');
mainPackage('@gltf-transform/extensions', 'https://gltf-transform.dev', 'LICENSE.md');
mainPackage('property-graph', 'https://github.com/donmccurdy/property-graph', 'LICENSE');
mainPackage('ktx-parse', 'https://github.com/donmccurdy/KTX-Parse', 'LICENSE');
mainPackage('draco3dgltf', 'https://github.com/google/draco', null, {
  file: 'Apache-2.0.txt',
  note: 'The package carries no licence file; it declares the Apache License 2.0, whose text follows. By Google. Only its decoder is shipped.',
});
line();
line('Vendors\' catalogues are read in the main process: Excel workbooks unzipped with');
line('fflate, PDF catalogues\' text with PDF.js (only its legacy build\'s library and');
line('worker are shipped).');
line();
mainPackage('fflate', 'https://github.com/101arrowz/fflate', 'LICENSE');
mainPackage('pdfjs-dist', 'https://mozilla.github.io/pdf.js/', 'LICENSE');
// An optional dependency, shipped only when it is installed.
if (existsSync(join(ROOT, 'node_modules', 'shop-teacher', 'package.json'))) {
  line();
  line('The item designer and the shops\' size recipes ask Gemini through shop-teacher, handed');
  line('the key from the GEMINI_API_KEY environment variable.');
  line();
  mainPackage('shop-teacher', 'https://github.com/zgyorkei/shop-teacher', 'LICENSE');
}

for (const section of appSections) {
  heading(number(section.title), section.title);
  section.write({line, read, entry, mainPackage, ROOT});
}

heading(number('The floor plan tool'), 'The floor plan tool');
line('The floor plan tool (resources\\plan-tools\\plan-tools.exe) is a program of its');
line('own, built with PyInstaller from blok-core\'s Python code and the app\'s own steps,');
line(`the Python runtime and the packages listed below. The rest of ${NAME} runs it as a`);
line('separate program.');
line();
line('The floor plan tool\'s source');
line();
line('Among those packages is PyMuPDF, licensed under the GNU Affero General Public');
line('License version 3 (AGPL-3.0). The floor plan tool as a whole is therefore');
line('conveyed under the AGPL-3.0, whose text is given with PyMuPDF\'s entry below.');
line('Its complete corresponding source comes with this installation, in');
line('resources\\plan-tools\\source: the tool\'s Python code (blok-core\'s and the app\'s), its PyInstaller spec, the');
line('exact package versions it is built from (requirements.txt) and the script that');
line('builds it (build-tools.mjs). The packages are used unmodified; their sources');
line('are published on PyPI, https://pypi.org/project/<name>/<version>/, at the');
line('versions listed.');
line();
pythonTool(planTools, 'the floor plan tool');

heading(number('The 3D model tool'), 'The 3D model tool');
line('The 3D model tool (resources\\model-tools.tar, unpacked on first use into');
line(`%LOCALAPPDATA%\\${IDENTITY.dataFolder}\\model-tools) is a program of its own too, built the same`);
line('way, which reconstructs a product in 3D from its photo');
line('with TripoSR. TripoSR\'s code is part of the tool, with blok-core\'s changes');
line('marked. Its weights are not shipped: the app downloads them from Hugging Face');
line('(stabilityai/TripoSR, also under the MIT licence) when a model is first made.');
line();
entry({
  name: 'TripoSR',
  version: '',
  license: 'MIT',
  homepage: 'https://github.com/VAST-AI-Research/TripoSR',
  files: [{path: 'LICENSE', text: read(LIB, 'python', 'model-from-photo', 'tsr', 'LICENSE')}],
}, {note: 'By Stability AI and Tripo AI.'});
pythonTool(modelTools, 'the 3D model tool');

heading(number('Blender'), 'Blender');
line('The still pictures are rendered in Blender (https://www.blender.org), by the');
line('Blender Foundation, licensed under the GNU General Public License version 3 or');
line('later. Blender is not shipped: the app fetches Blender 4.5 LTS from');
line('download.blender.org as published, with its own licence files, when a still is');
line('first asked for, or uses a Blender already on the computer, and runs it as a');
line(`separate program. The scripts Blender runs, ${blenderScripts.join(', ')} in resources\\app.asar,`);
line(`are blok-core's and ${NAME}'s own code and use`);
line('Blender\'s Python API, so they are licensed under the GNU General Public License');
line('version 3 or later, whose text follows; the archive holds them as their source.');
line();
line(read(EXTRA, 'GPL-3.0.txt'));

/** A frozen Python tool's runtime and packages, each with its licence. */
function pythonTool(notices, title) {
  if (notices.python) {
    entry(notices.python, {
      note: 'The Python runtime: the interpreter, its standard library and the libraries its Windows build includes.',
    });
  }
  if (notices.msvcRuntime?.length) {
    line(RULE);
    line('Microsoft Visual C++ runtime');
    line();
    line(`${notices.msvcRuntime.join(', ')}: the C++ runtime libraries Python and the`);
    line('packages are built against, redistributed as Microsoft permits for them.');
    line();
  }
  for (const pkg of notices.packages) entry(pkg, PACKAGE_EXTRAS[pkg.name.toLowerCase()]);
  if (notices.unmapped?.length) {
    line(RULE);
    line('Also included, not traced to a package');
    line();
    for (const path of notices.unmapped) line(`  ${path.split(/[\\/]/).at(-1)}`);
    line();
    console.warn(`third-party-notices: ${notices.unmapped.length} file(s) in ${title} not traced to a package`);
  }
}

mkdirSync(NOTICES, {recursive: true});
writeFileSync(OUT, `${out.join('\r\n')}\r\n`);
console.log(
  `third-party-notices: ${renderer.packages.length + 2} app packages, ${planTools.packages.length} in the floor plan tool, ` +
    `${modelTools.packages.length} in the 3D model tool -> ${OUT}`,
);
