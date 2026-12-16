/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The app as an MCP server: started with --mcp by an assistant
 * (Claude Desktop, Claude Code, any MCP client), talking over stdin and
 * stdout, with no window. It is the app's own Electron, so it has the app's
 * data folder, the keys stored in it, the floor plan tool and the collector's
 * browser; see tools.cjs for what it offers, and the tool sets the app adds.
 *
 * It keeps out of the open app's way: its own browser profile (one profile
 * cannot be open in two browsers), its own folder for plan jobs (the app clears
 * its own on start), and its changes to projects go through the app when it is
 * running (bridge.cjs).
 */

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const util = require('node:util');
const {appIdentity} = require('../identity.cjs');
const {distDir} = require('../paths.cjs');
const {createTools, toolSets} = require('./tools.cjs');

/**
 * What the assistant is told of the app: the identity's about, the library's
 * tools, then each tool set's sentence.
 */
const instructionsOf = (identity, sets) =>
  [
    identity.about ?? `${identity.title} plans rooms from architects' drawings and furnishes them with real products.`,
    'Projects: list_projects, then get_project for its rooms and items. Changes to items (add_item, update_item, remove_item) go through the app\'s window when it is open.',
    'Floor plans: inspect_plan_documents on the PDFs, derive_floor_plan on the floor plan page, create_project_from_plan.',
    'Products: find_product looks for an exact model at the preferred vendors (list_vendors, add_vendor, import_catalogue) and compares their offers net and gross; add_item takes an offer_id.',
    ...sets.map((set) => set.instructions).filter(Boolean),
    'Sizes are in metres, placements in plan metres, prices each, in the vendor\'s currency.',
  ].join(' ');

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
};

/**
 * @param {import('electron').App} app
 * @param {{geminiKey?: () => string | null}} [o] the Gemini key's getter (the shell's sizeTeachingKey), for a tool set that asks for it
 */
function start(app, o = {}) {
  // stdout carries the protocol: whatever else is said goes to stderr, where a client logs it.
  const toStderr = (...args) => process.stderr.write(`${util.format(...args)}\n`);
  console.log = toStderr;
  console.info = toStderr;
  console.warn = toStderr;
  console.debug = toStderr;
  app.disableHardwareAcceleration();
  // No window ever opens; the server ends when its client closes its input.
  app.on('window-all-closed', () => {});

  app.whenReady().then(() => {
    const dir = app.getPath('userData');
    const mediaDir = path.join(dir, 'media');
    const scraperProfile = path.join(dir, 'scraper-profile-mcp');
    const jobsRoot = path.join(dir, 'mcp-plan-jobs');
    // Each server's plan jobs apart; those of servers that are gone, cleared.
    for (const entry of fs.existsSync(jobsRoot) ? fs.readdirSync(jobsRoot) : []) {
      if (/^\d+$/.test(entry) && !alive(Number(entry))) fs.rmSync(path.join(jobsRoot, entry), {recursive: true, force: true});
    }
    const planDocuments = require('../planDocuments.cjs');
    planDocuments.useJobsDir(path.join(jobsRoot, String(process.pid)));
    const identity = appIdentity();
    const DIST_DIR = distDir();

    let core;
    try {
      core = require(path.join(DIST_DIR, 'mcp-core.cjs'));
    } catch (error) {
      toStderr(`${path.join(DIST_DIR, 'mcp-core.cjs')} could not be loaded (${error.message}): run npm run build first.`);
      app.exit(1);
      return;
    }
    const store = require('../vendors/store.cjs').createVendorStore(path.join(dir, 'vendors'));
    const scraper = require('../scraper/index.cjs');
    const related = require('../scraper/related.cjs');
    const browser = {userDataDir: scraperProfile};
    const fetchItem = (url, options = {}) => scraper.fetchItem(url, {...browser, mediaDir, skipImage: options.skipImage === true});

    const ctx = {
      core,
      projects: require('../projects.cjs'),
      vendors: store,
      findProduct: require('../vendors/search.cjs').findProduct,
      vendorSearch: {
        searchResults: (url, product) => related.searchResults(url, product, browser),
        learnSearch: (url, words) => related.learnSearch(url, words, browser),
        fetchItem: (url) => fetchItem(url, {skipImage: true}),
        learnt: (id, patch) => store.learnt(id, patch),
        catalogueRows: (id) => store.catalogueRows(id),
      },
      collector: {fetchItem},
      catalogue: require('../vendors/catalogue.cjs'),
      planDocuments,
      productModels: require('../productModels.cjs'),
      images: {
        async generate({prompt, references, aspectRatio}) {
          const settings = require('../settings.cjs');
          const {generateImage, readReferences} = require('../ai/imagegen.cjs');
          const config = settings.getConfig();
          const image = await generateImage({
            apiKey: settings.getImageKey(),
            prompt,
            referencePng: null,
            references: await readReferences(references, mediaDir),
            aspectRatio,
            model: config.model,
            baseUrl: config.baseUrl,
          });
          const file = `render-${require('node:crypto').randomUUID()}${image.mimeType.includes('jpeg') ? '.jpg' : '.png'}`;
          fs.mkdirSync(mediaDir, {recursive: true});
          fs.writeFileSync(path.join(mediaDir, file), Buffer.from(image.data, 'base64'));
          return {...image, path: path.join(mediaDir, file)};
        },
      },
      samples: {
        index: () => JSON.parse(fs.readFileSync(path.join(DIST_DIR, 'samples', 'index.json'), 'utf8')),
        read(id) {
          if (!/^[a-z0-9-]{1,40}$/.test(id)) throw new Error('That is not a sample.');
          try {
            return JSON.parse(fs.readFileSync(path.join(DIST_DIR, 'samples', `${id}.json`), 'utf8'));
          } catch {
            throw new Error(`There is no sample ${id}. list_samples gives their ids.`);
          }
        },
      },
      app: () => require('./bridge.cjs').reach(dir),
      mediaDir,
      scraperProfile,
    };

    // The app's tool sets: what their tools need, in this process (its own jobs folder), and what they stop at the end.
    const sets = toolSets();
    const server = {app, dir, mediaDir, jobsDir: path.join(jobsRoot, String(process.pid)), geminiKey: () => o.geminiKey?.() ?? null};
    const closers = [];
    for (const set of sets) {
      const served = set.serve?.(server);
      if (served?.context) Object.assign(ctx, served.context);
      if (served?.close) closers.push(served.close);
    }

    const {serve} = require('./protocol.cjs');
    const {closed} = serve({
      // Read from the handle itself: Electron's process.stdin does not deliver a pipe's data on Windows.
      input: process.platform === 'win32' ? fs.createReadStream(null, {fd: 0, autoClose: false}) : process.stdin,
      output: process.stdout,
      tools: createTools(ctx, sets),
      server: {name: identity.mcpName, title: identity.title, version: app.getVersion()},
      instructions: instructionsOf(identity, sets),
      log: toStderr,
    });
    toStderr(`${identity.title} ${app.getVersion()} serving MCP over stdio, data in ${dir}`);
    closed.then(async () => {
      await scraper.close().catch(() => {});
      planDocuments.stopAll();
      for (const close of closers) {
        try {
          await close();
        } catch (error) {
          toStderr(`A tool set did not stop cleanly: ${error.message}`);
        }
      }
      fs.rmSync(path.join(jobsRoot, String(process.pid)), {recursive: true, force: true});
      app.quit();
    });
  });
}

module.exports = {start, instructionsOf};
