/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * A new project from plan documents: the architect's PDFs, read by the floor
 * plan tool (blok-core's python/floorplan, with the app's own steps) into a plan, in the main process.
 *
 * The page picks documents only through this module's own open dialog and
 * refers to them by ids it hands out, so it never names a path. A derivation
 * runs as a job in a folder of its own under userData/plan-jobs: the tool
 * reports as it goes, the page shows it, and the result waits there until
 * the page commits it as a project, with the documents copied into the
 * project's folder and the derivation's pictures into the media folder, or
 * discards it. Job folders left behind are cleared on the next start.
 *
 * The tool runs frozen, as the installer ships it (resources/plan-tools), or
 * from its sources in a dev build, in the Python environment run.ps1 makes.
 */

'use strict';

const {app, dialog} = require('electron');
const {spawn, spawnSync} = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');

const projects = () => require('./projects.cjs');
const diagnostics = () => require('./diagnostics.cjs');

const MB = 1024 * 1024;
const MAX_DOCUMENT_BYTES = 100 * MB;
const MAX_PICKED = 20;
const ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const FLAT_PATTERN = /^[A-Za-z0-9_-]{1,20}$/;
const TRADE_LAYERS = new Set(['electrical', 'mechanical']);

let jobsFolder = null;
const jobsDir = () => jobsFolder ?? path.join(app.getPath('userData'), 'plan-jobs');
/**
 * Jobs kept elsewhere than the app's own: the MCP server's, each process in a
 * folder of its own, so the app's sweep on start never clears one it is running.
 */
function useJobsDir(dir) {
  jobsFolder = dir;
}

// ---- the tool ---------------------------------------------------------------

/**
 * The folders of the app's own steps (blok.ai's site plans, say): each a folder of Python modules beside the
 * library's, of which every *_steps.py adds commands to job.py (runner.register_command). From the sources they are
 * passed to the tool as FLOORPLAN_STEPS; the frozen tool has them bundled in (build-tools.mjs).
 */
const STEP_FOLDERS = [];
function registerStepFolder(folder) {
  if (typeof folder !== 'string' || !folder) throw new TypeError('A step folder is a path.');
  const resolved = path.resolve(folder);
  if (!STEP_FOLDERS.includes(resolved)) STEP_FOLDERS.push(resolved);
}
const stepFolders = () => [...STEP_FOLDERS];

/** The app's own folder, where its dev build of the tool is: the app's, or the library's in its own checkout. */
const ownRoot = () => {
  const paths = require('./paths.cjs');
  return paths.hasAppPaths() ? paths.appDir() : path.join(__dirname, '..');
};

/** An environment setting of the app's (BLOKAI_PLAN_TOOLS for BLOK.AI), none where no app is registered. */
const setting = (name) => {
  const identity = require('./identity.cjs');
  return identity.hasAppIdentity() ? identity.env(name) : undefined;
};

function sourceCommand() {
  const {machineFolder} = require('./dataFolder.cjs');
  const venv = process.platform === 'win32'
    ? path.join(machineFolder(process.env.LOCALAPPDATA || ''), 'floorplan-tools', 'Scripts', 'python.exe')
    : path.join(machineFolder(path.join(process.env.HOME || '', '.cache')), 'floorplan-tools', 'bin', 'python');
  return {command: venv, args: ['-I', '-X', 'utf8', path.join(__dirname, '..', 'python', 'floorplan', 'job.py')], source: true};
}

/** How to run the tool here: frozen when installed, from its sources when there is a dev environment for them. */
function toolCommand() {
  const exe = process.platform === 'win32' ? 'plan-tools.exe' : 'plan-tools';
  const override = setting('PLAN_TOOLS');
  if (override === 'source') return sourceCommand();
  if (override) return {command: override, args: []};
  if (app.isPackaged) return {command: path.join(process.resourcesPath, 'plan-tools', exe), args: []};
  const source = sourceCommand();
  if (fs.existsSync(source.command)) return source;
  return {command: path.join(ownRoot(), 'build', 'plan-tools', 'plan-tools', exe), args: []};
}

/**
 * Runs the tool with these arguments, passing each event it reports to
 * `onEvent`. Resolves with its `done` event; rejects with its own message.
 */
function runTool(args, onEvent, hold) {
  const {command, args: lead, source} = toolCommand();
  if (!fs.existsSync(command)) {
    diagnostics().log('tool', {command: args[0], event: 'missing', tool: path.basename(command)});
    return Promise.reject(new Error('The floor plan tool is not installed with this copy of the app.'));
  }
  // Every run in the log, as it goes: what was asked, its steps, what it said, how it ended.
  const run = diagnostics().toolRun(args);
  return new Promise((resolve, reject) => {
    const child = spawn(command, [...lead, ...args], {
      windowsHide: true,
      env: {...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8', ...(source ? {FLOORPLAN_STEPS: STEP_FOLDERS.join(path.delimiter)} : {})},
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    if (hold) hold(child);
    let done = null;
    let failure = null;
    let stderr = '';
    readline.createInterface({input: child.stdout}).on('line', (line) => {
      let event;
      try {
        event = JSON.parse(line);
      } catch {
        return; // a stray print, not part of the report
      }
      if (event.event === 'done') done = event;
      else if (event.event === 'error') failure = event;
      run.event(event);
      onEvent?.(event);
    });
    child.stderr.on('data', (chunk) => {
      stderr = (stderr + chunk.toString('utf8')).slice(-4000);
    });
    child.on('error', (error) => {
      run.end({ok: false, error: `could not be started: ${error.message}`});
      reject(new Error(`The floor plan tool could not be started: ${error.message}`));
    });
    child.on('close', (code, signal) => {
      const ok = Boolean(done && code === 0);
      run.end({ok, code, ...(signal ? {signal} : {}), ...(child.killedByUs ? {stopped: true} : {}), ...(ok ? {} : {message: failure?.message, stderr: stderr.trim().split(/\r?\n/).slice(-30).join('\n')})});
      if (done && code === 0) resolve(done);
      else if (signal || child.killedByUs) reject(Object.assign(new Error('Stopped.'), {stopped: true}));
      else if (failure) reject(new Error(failure.message));
      else reject(new Error(`The floor plan tool stopped unexpectedly${stderr.trim() ? `: ${stderr.trim().split(/\r?\n/).at(-1)}` : '.'}`));
    });
  });
}

function stop(child) {
  if (!child || child.exitCode !== null) return;
  child.killedByUs = true;
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], {windowsHide: true});
  else child.kill('SIGKILL');
}

// ---- documents --------------------------------------------------------------

/** The documents picked this session, by the ids the page knows them by. */
const picked = new Map();

function describe(id) {
  const entry = picked.get(id);
  return {id, name: entry.name, bytes: entry.bytes, ...(entry.error ? {error: entry.error} : {pageCount: entry.pageCount, pages: entry.pages})};
}

/** Asks for PDFs, then reads what each page of them is. */
async function pickDocuments(win) {
  const result = await dialog.showOpenDialog(win, {
    title: 'Add plan documents',
    properties: ['openFile', 'multiSelections'],
    filters: [
      {name: 'Plan documents (PDF, or a scan or photo)', extensions: ['pdf', 'png', 'jpg', 'jpeg', 'tif', 'tiff']},
      {name: 'PDF', extensions: ['pdf']},
    ],
  });
  if (result.canceled || !result.filePaths?.length) return {canceled: true, documents: []};
  return {canceled: false, documents: await addDocuments(result.filePaths)};
}

/** Documents by their paths, as the dialog picks them or an assistant names them, each read for what its pages are. */
async function addDocuments(files) {
  const fresh = [];
  for (const file of files.slice(0, MAX_PICKED)) {
    const absolute = path.resolve(file);
    const known = [...picked.entries()].find(([, entry]) => entry.path === absolute);
    if (known) {
      fresh.push(known[0]);
      continue;
    }
    const id = crypto.randomUUID();
    let bytes;
    try {
      bytes = fs.statSync(absolute).size;
    } catch (error) {
      picked.set(id, {path: absolute, name: path.basename(absolute), bytes: 0, error: `It cannot be read: ${error.message}`});
      fresh.push(id);
      continue;
    }
    const entry = {path: absolute, name: path.basename(absolute), bytes};
    if (bytes > MAX_DOCUMENT_BYTES) entry.error = 'It is larger than 100 MB, too large to be one plan document.';
    picked.set(id, entry);
    fresh.push(id);
  }

  const unread = fresh.filter((id) => !picked.get(id).error && !picked.get(id).pages);
  if (unread.length) {
    const byPath = new Map(unread.map((id) => [picked.get(id).path, id]));
    await runTool(['inspect', ...byPath.keys()], (event) => {
      if (event.event !== 'document') return;
      const id = byPath.get(path.resolve(event.document.pdf));
      if (!id) return;
      const entry = picked.get(id);
      if (event.document.error) entry.error = event.document.error;
      else Object.assign(entry, {pageCount: event.document.pageCount, pages: event.document.pages});
    });
    for (const id of unread) {
      if (!picked.get(id).pages && !picked.get(id).error) picked.get(id).error = 'It could not be read.';
    }
  }
  return fresh.map(describe);
}

function documentOf(id, page) {
  const entry = picked.get(id);
  if (!entry || entry.error) throw new Error('That document is not one picked here.');
  if (page !== undefined && !(Number.isInteger(page) && page >= 1 && page <= entry.pageCount)) {
    throw new Error(`${entry.name} has no page ${page}.`);
  }
  return entry;
}

// The sheet's name, as the plan and its pictures call it: the file's name up
// to its first "_", which is how a CAD export names its sheet number.
const sheetName = (entry) => path.parse(entry.name).name.split('_')[0].trim() || path.parse(entry.name).name;

// ---- pages prepared by hand -------------------------------------------------

/**
 * Pages the tool cannot read as they are, readied for a person: a vector page
 * whose lines are in other pens, or a scan to trace. Each lives in a folder of
 * its own under plan-jobs until the derivation takes it or the page is dropped.
 */
const preps = new Map();
const PREP_FILES = new Set(['page.png', 'scan.png', 'walls.png', 'walls-edited.png']);

async function prepare(docId, page, kind) {
  const doc = documentOf(docId, page);
  if (kind !== 'vector' && kind !== 'scan') throw new Error('A page is prepared as a drawing or traced as a scan.');
  const id = crypto.randomUUID();
  const dir = path.join(jobsDir(), id);
  fs.mkdirSync(dir, {recursive: true});
  let data = null;
  try {
    await runTool(['prepare', doc.path, String(page), dir, kind], (event) => {
      if (event.event === 'prepared') data = event.data;
    });
  } catch (error) {
    fs.rm(dir, {recursive: true, force: true}, () => {});
    throw error;
  }
  preps.set(id, {id, dir, docId, page, kind, ready: null});
  return {prepId: id, ...data, imageUrl: `app://local/plan-jobs/${id}/${data.image.file}`};
}

function prepOf(prepId) {
  const prep = preps.get(prepId);
  if (!prep) throw new Error('That page is no longer prepared here: prepare it again.');
  return prep;
}

async function findWalls(prepId, metresPerPixel) {
  const prep = prepOf(prepId);
  const m = Number(metresPerPixel);
  if (!(m > 0.0001 && m < 1)) throw new Error('Set the scale first, by a dimension you know.');
  let file = null;
  await runTool(['walls', prep.dir, String(m)], (event) => {
    if (event.event === 'walls') file = event.file;
  });
  return {wallsUrl: `app://local/plan-jobs/${prepId}/${file}?v=${Date.now()}`};
}

/** What the vision reader is asked through: Claude Code's route, the setting that allows it, and the AI log. */
const visionAi = () => {
  const ai = require('./ai/appAi.cjs');
  return {claude: ai.claude(), log: ai.log};
};

/** The readers a scan's text can be read by: the tool's own, here, and an AI vision model, where one can be asked. */
function readers() {
  return [
    {id: 'local', label: 'On this computer (RapidOCR)', available: true},
    require('./ai/visionReader.cjs').describe(visionAi()),
  ];
}

/**
 * A traced scan's text, read for what it can suggest: the rooms' labels, the
 * flat, the scale. Read once a page by the reader on this computer; another
 * reader is asked each time.
 */
async function read(prepId, reader) {
  const prep = prepOf(prepId);
  if (prep.kind !== 'scan') throw new Error('Only a scan is read for its text: a drawing has its own.');
  if (reader === 'vision') {
    const info = JSON.parse(fs.readFileSync(path.join(prep.dir, 'prepare.json'), 'utf8'));
    return require('./ai/visionReader.cjs').read(
      {
        image: path.join(prep.dir, info.image.file),
        width: info.image.width,
        height: info.image.height,
        paper: info.paper ?? null,
      },
      visionAi(),
    );
  }
  if (reader !== 'local') throw new Error('There is no such reader.');
  if (!prep.reading) {
    prep.reading = (async () => {
      let data = null;
      await runTool(['read', prep.dir], (event) => {
        if (event.event === 'read') data = event.data;
      }, (child) => {
        prep.child = child;
      });
      return data;
    })().finally(() => {
      prep.child = null;
    });
    // A failed reading is not kept: the next asks again.
    prep.reading.catch(() => {
      if (preps.get(prepId) === prep) prep.reading = null;
    });
  }
  return prep.reading;
}

const DATA_URL_PNG = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/;

/** The page with the person's choices, traced as far as the rooms, to see whether they close. */
async function trial(prepId, choices) {
  const prep = prepOf(prepId);
  const clean = JSON.parse(JSON.stringify(choices ?? {}));
  if (typeof clean.wallsImage === 'string') {
    const match = DATA_URL_PNG.exec(clean.wallsImage);
    if (!match) throw new Error('The walls painted could not be read.');
    const bytes = Buffer.from(match[1], 'base64');
    if (bytes.length > 60 * MB) throw new Error('The walls painted are too large.');
    fs.writeFileSync(path.join(prep.dir, 'walls-edited.png'), bytes);
    clean.walls = 'walls-edited.png';
  }
  delete clean.wallsImage;
  if (clean.walls && clean.walls !== 'walls.png' && clean.walls !== 'walls-edited.png') delete clean.walls;
  const choicesPath = path.join(prep.dir, 'choices.json');
  fs.writeFileSync(choicesPath, JSON.stringify(clean));
  let found = null;
  prep.ready = null;
  await runTool(['trial', prep.dir, choicesPath], (event) => {
    if (event.event === 'trial') found = event;
  });
  prep.ready = {flat: clean.flat, rooms: found.rooms};
  return {
    flat: clean.flat,
    rooms: found.rooms,
    doors: found.doors,
    pictures: Object.fromEntries(
      Object.entries(found.pictures ?? {}).map(([stage, file]) => [stage, `app://local/plan-jobs/${prepId}/${encodeURIComponent(file)}?v=${Date.now()}`]),
    ),
  };
}

function dropPrepared(prepId) {
  const prep = preps.get(prepId);
  if (!prep) return;
  preps.delete(prepId);
  stop(prep.child);
  // The tool may still hold its files for a moment as it stops.
  setTimeout(() => fs.rm(prep.dir, {recursive: true, force: true}, () => {}), prep.child ? 500 : 0);
}

// ---- jobs -------------------------------------------------------------------

const jobs = new Map();

function checkRequest(request) {
  const flat = String(request?.flat ?? '');
  if (!FLAT_PATTERN.test(flat)) throw new Error('Choose the flat to derive.');
  const floor = request?.floorPlan;
  const floorDoc = documentOf(floor?.document, floor?.page);
  let prepared = null;
  if (floor?.prepared) {
    const prep = prepOf(floor.prepared);
    if (prep.docId !== floor.document || prep.page !== floor.page) throw new Error('That prepared page is another one.');
    if (!prep.ready) throw new Error('Trace the prepared page\'s rooms once more before deriving.');
    if (prep.ready.flat !== flat) throw new Error(`The page was prepared as flat ${prep.ready.flat}.`);
    if (prep.kind === 'scan' && ((request.revisions ?? []).length || (request.trades ?? []).length)) {
      throw new Error('A traced scan has no lines to place other sheets by: revised and trade sheets cannot be read against it.');
    }
    prepared = prep;
  }
  const revisions = (Array.isArray(request?.revisions) ? request.revisions : []).slice(0, 10).map((r) => ({doc: documentOf(r?.document, r?.page), id: r.document, page: r.page}));
  const layersSeen = new Set();
  const trades = (Array.isArray(request?.trades) ? request.trades : []).slice(0, 10).map((t) => {
    const doc = documentOf(t?.document, t?.basePage);
    const pages = {};
    for (const [page, layer] of Object.entries(t?.pages ?? {})) {
      documentOf(t.document, Number(page));
      if (!TRADE_LAYERS.has(layer)) throw new Error('A trade sheet is electrical or mechanical.');
      if (layersSeen.has(layer)) throw new Error(`Only one ${layer} sheet can be taken.`);
      layersSeen.add(layer);
      pages[String(Number(page))] = layer;
    }
    if (!Object.keys(pages).length) throw new Error('A trade document needs its electrical or mechanical page.');
    return {doc, id: t.document, basePage: t.basePage, pages};
  });
  return {flat, floor: {doc: floorDoc, id: floor.document, page: floor.page, prepared}, revisions, trades};
}

/** Derives the flat's plan from the chosen pages, reporting to `sender` as it goes. */
async function derive(sender, request) {
  const checked = checkRequest(request);
  const id = crypto.randomUUID();
  const dir = path.join(jobsDir(), id);
  fs.mkdirSync(dir, {recursive: true});
  const spec = {
    workDir: dir,
    flat: checked.flat,
    floorPlan: {
      pdf: checked.floor.doc.path,
      page: checked.floor.page,
      sheet: sheetName(checked.floor.doc),
      ...(checked.floor.prepared ? {prepared: path.join(checked.floor.prepared.dir, 'ready')} : {}),
    },
    revisions: checked.revisions.map((r) => ({pdf: r.doc.path, page: r.page, sheet: path.parse(r.doc.name).name})),
    trades: checked.trades.map((t) => ({pdf: t.doc.path, basePage: t.basePage, pages: t.pages})),
  };
  const specPath = path.join(dir, 'spec.json');
  fs.writeFileSync(specPath, JSON.stringify(spec, null, 1));
  const job = {id, dir, child: null, checked, result: null};
  jobs.set(id, job);

  const send = (event) => {
    if (!sender.isDestroyed()) sender.send('planDocuments:progress', {jobId: id, ...event});
  };
  try {
    const done = await runTool(['derive', specPath], send, (child) => {
      job.child = child;
    });
    job.result = JSON.parse(fs.readFileSync(done.result, 'utf8'));
  } catch (error) {
    if (!error.stopped) {
      lastFailure = {at: new Date().toISOString(), job: id, documents: describeChecked(checked), error: error.message};
      lastFailureLocal = localFor([checked.floor.doc.path, ...checked.revisions.map((r) => r.doc.path), ...checked.trades.map((t) => t.doc.path)], {file: checked.floor.doc.path, page: checked.floor.page}, checked.flat);
      diagnostics().log('plan', {job: id, event: 'failed', message: error.message});
    }
    jobs.delete(id);
    fs.rmSync(dir, {recursive: true, force: true});
    throw error;
  } finally {
    job.child = null;
  }

  const result = job.result;
  const stages = result.plan?.source?.stages ?? [];
  return {
    jobId: id,
    flat: result.flat,
    plan: result.plan,
    rooms: result.rooms,
    revisions: result.revisions,
    warnings: result.warnings,
    seconds: result.seconds,
    pictures: Object.fromEntries(stages.filter((s) => s.imageFile).map((s) => [s.imageFile, `app://local/plan-jobs/${id}/${encodeURIComponent(s.imageFile)}`])),
  };
}

function cancel(jobId) {
  const job = jobs.get(jobId);
  if (!job) return;
  stop(job.child);
  jobs.delete(jobId);
  // The tool may still hold its files for a moment as it goes.
  setTimeout(() => fs.rm(job.dir, {recursive: true, force: true}, () => {}), 500);
}

/** A picture of a job's derivation, or of a page being prepared, for the page to show before it is a project's. */
function jobPicture(jobId, file) {
  const prep = preps.get(jobId);
  if (prep) {
    if (PREP_FILES.has(file)) return path.join(prep.dir, file);
    if (!prep.ready || !projects().isSafeMediaName(file)) return null;
    return path.join(prep.dir, 'ready', `${prep.ready.flat}-stages`, file);
  }
  const job = jobs.get(jobId);
  if (!job?.result || !ID_PATTERN.test(jobId) || !projects().isSafeMediaName(file)) return null;
  const target = path.join(job.result.stagesDir, file);
  return path.dirname(target) === path.resolve(job.result.stagesDir) ? target : null;
}

/**
 * Makes the job's plan a project: the plan as the page finished it, with the
 * revisions' changes it took, the derivation's pictures put in the media
 * folder, and the documents it was derived from copied into the project's
 * folder, each with what its pages were taken as.
 */
function commit(jobId, {name, plan, ceilings, itemMode, mediaDir}) {
  const job = jobs.get(jobId);
  if (!job?.result) throw new Error('That derivation is no longer here: derive the plan again.');
  const store = projects();
  const clean = store.cleanPlan(plan);

  // The pictures: only the job's own, under the names they landed as.
  const names = new Map();
  for (const stage of clean.source?.stages ?? []) {
    if (typeof stage?.imageFile !== 'string') continue;
    const from = jobPicture(jobId, stage.imageFile);
    if (!from || !fs.existsSync(from)) {
      delete stage.imageFile;
      continue;
    }
    names.set(stage.imageFile, store.placeMedia(mediaDir, stage.imageFile, fs.readFileSync(from)).name);
  }
  for (const stage of clean.source?.stages ?? []) {
    if (names.has(stage.imageFile)) stage.imageFile = names.get(stage.imageFile);
  }

  // The documents, each once, with the role of every page that was used.
  const {checked} = job;
  const roles = new Map();
  const use = (docId, page, role) => {
    if (!roles.has(docId)) roles.set(docId, new Map());
    if (!roles.get(docId).has(page)) roles.get(docId).set(page, role);
  };
  use(checked.floor.id, checked.floor.page, 'floorPlan');
  const preparedAs = checked.floor.prepared ? (checked.floor.prepared.kind === 'scan' ? 'traced' : 'by hand') : null;
  for (const r of checked.revisions) use(r.id, r.page, 'revision');
  for (const t of checked.trades) {
    for (const [page, layer] of Object.entries(t.pages)) use(t.id, Number(page), layer);
  }
  const used = new Set();
  const files = [...roles.entries()].map(([docId, pages]) => {
    const entry = picked.get(docId);
    // The control characters are the point: a file name may not hold them.
    // eslint-disable-next-line no-control-regex
    const stem = path.parse(entry.name).name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '').trim().slice(0, 140) || 'document';
    const ext = /^\.(pdf|png|jpe?g|tiff?)$/i.test(path.extname(entry.name)) ? path.extname(entry.name).toLowerCase() : '.pdf';
    let file = `${stem}${ext}`;
    for (let n = 2; used.has(file.toLowerCase()); n++) file = `${stem} (${n})${ext}`;
    used.add(file.toLowerCase());
    const bytes = fs.readFileSync(entry.path);
    const pageInfo = entry.pages ?? [];
    return {
      from: entry.path,
      bytes,
      meta: {
        file,
        name: entry.name,
        bytes: bytes.length,
        sha256: store.sha256(bytes),
        pages: [...pages.entries()].sort((a, b) => a[0] - b[0]).map(([page, role]) => ({
          page,
          role,
          ...(pageInfo[page - 1]?.title ? {title: pageInfo[page - 1].title} : {}),
          ...(role === 'floorPlan' && preparedAs ? {prepared: preparedAs} : {}),
        })),
      },
    };
  });

  const document = store.createWithDocuments(
    {
      name,
      floorplan: {source: 'generated', id: job.result.flat, label: job.result.flat},
      plan: clean,
      ...(ceilings ? {ceilings} : {}),
      // Domestic or industrial, as chosen with the name; the store checks it.
      ...(itemMode !== undefined ? {itemMode} : {}),
    },
    files,
  );
  // The plan as it was derived, before the page or the person changed it, and what it was derived from: so what
  // was changed of it can be told, and a report can say what the reading missed.
  try {
    store.writeAtomic(path.join(store.projectDir(document.id), AS_READ), {
      format: 'blok-ai/as-read',
      version: 1,
      at: new Date().toISOString(),
      app: app.getVersion(),
      job: job.id,
      documents: describeChecked(checked),
      ...job.result,
      stagesDir: undefined,
    });
  } catch (error) {
    diagnostics().log('plan', {job: job.id, event: 'as-read not kept', message: error.message});
  }
  jobs.delete(jobId);
  fs.rm(job.dir, {recursive: true, force: true}, () => {});
  if (checked.floor.prepared) dropPrepared(checked.floor.prepared.id);
  return document;
}

// ---- what was read, kept, and reports -----------------------------------------

const AS_READ = 'as-read.json';

/** A page as inspected, for a report: its size, kind, paths and texts counted, without its picture. */
function pageFacts(entry, page) {
  const facts = {...(entry?.pages?.[page - 1] ?? {})};
  delete facts.thumbnail;
  return facts;
}

/** The documents and pages a derivation was asked to read, by their names: no paths. */
function describeChecked(checked) {
  const doc = (d) => ({name: d.name, bytes: d.bytes, pageCount: d.pageCount});
  let prepared = null;
  if (checked.floor.prepared) {
    // What the person chose on a page prepared by hand: the walls' pen, the scale, the rooms (not the painted walls).
    let choices = null;
    try {
      choices = JSON.parse(fs.readFileSync(path.join(checked.floor.prepared.dir, 'choices.json'), 'utf8'));
    } catch {
      /* none written */
    }
    prepared = {kind: checked.floor.prepared.kind, choices};
  }
  return {
    flat: checked.flat,
    floorPlan: {...doc(checked.floor.doc), page: checked.floor.page, facts: pageFacts(checked.floor.doc, checked.floor.page), prepared},
    revisions: checked.revisions.map((r) => ({...doc(r.doc), page: r.page, facts: pageFacts(r.doc, r.page)})),
    trades: checked.trades.map((t) => ({...doc(t.doc), basePage: t.basePage, pages: t.pages})),
  };
}

/** The last derivation that failed, for a report on it: its job is let go, so what it was is kept here. */
let lastFailure = null;
/** Its documents on this computer, for the prompt only: never in a report's body. */
let lastFailureLocal = null;

/** A flat's sheet on this computer, for a coding agent's prompt: the files, and the command that makes it a regression case. */
function localFor(files, floor, flat) {
  const present = files.filter((file) => file && fs.existsSync(file));
  return {
    kind: 'flat',
    files: present,
    ...(floor && fs.existsSync(floor.file) && /\.pdf$/i.test(floor.file)
      ? {addCase: `npm run regress -- add-flat "${floor.file}" ${floor.page} ${flat} flat-<what-it-is-like> "<what the flat and its sheet are like>"`}
      : {}),
  };
}

/** What a derivation found, in counts and words, without its geometry. */
function resultSummary(result) {
  const plan = result.plan ?? {};
  return {
    flat: result.flat,
    tool: result.tool ?? null,
    seconds: result.seconds,
    warnings: result.warnings,
    rooms: result.rooms,
    counts: Object.fromEntries(Object.entries(plan).filter(([, v]) => Array.isArray(v)).map(([k, v]) => [k, v.length])),
    scale: plan.source?.scale ?? null,
    revisions: (result.revisions ?? []).map((r) => ({warnings: r.warnings, ...(r.summary ? {summary: r.summary} : {})})),
    makeup: result.makeup ?? null,
  };
}

/** A report on a derivation in the new project's dialog, or on the last that failed. */
function readingReport(jobId) {
  const job = jobId ? jobs.get(String(jobId)) : null;
  if (job?.result) {
    return {
      subject: {kind: 'plan derivation', name: job.checked.flat},
      body: {documents: describeChecked(job.checked), result: resultSummary(job.result)},
      jobs: [job.id],
      local: localFor([job.checked.floor.doc.path], {file: job.checked.floor.doc.path, page: job.checked.floor.page}, job.checked.flat),
    };
  }
  if (!lastFailure) throw new Error('There is no derivation to report on.');
  return {
    subject: {kind: 'plan derivation that failed', name: lastFailure.documents.flat},
    body: {failed: lastFailure},
    jobs: [lastFailure.job],
    local: lastFailureLocal ?? {kind: 'flat'},
  };
}

/** The plan as the person has it now: its walls as edited, where they were. */
const planNow = (document) => (Array.isArray(document.editedWalls) ? {...document.plan, walls: document.editedWalls} : document.plan);

/** A report on a project: what was derived, and what the person has changed of it since. */
function projectReport(id) {
  const store = projects();
  const document = store.read(id);
  const project = {
    name: document.name,
    itemMode: document.itemMode ?? 'domestic',
    floorplan: document.floorplan,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
    documents: (document.documents ?? []).map(({name, bytes, pages}) => ({name, bytes, pages})),
    ceilings: document.ceilings ?? null,
  };
  if (document.floorplan?.source !== 'generated') {
    return {subject: {kind: 'project', name: document.name}, body: {project, note: 'Drawn on a plan the app ships, not one read from documents: nothing was read.'}, jobs: []};
  }
  let asRead = null;
  try {
    asRead = JSON.parse(fs.readFileSync(path.join(store.projectDir(id), AS_READ), 'utf8'));
  } catch {
    /* derived before plans were kept as read */
  }
  const now = planNow(document);
  return {
    subject: {kind: 'project', name: document.name},
    body: {
      project,
      planNow: Object.fromEntries(Object.entries(now ?? {}).filter(([, v]) => Array.isArray(v)).map(([k, v]) => [k, v.length])),
      ...(asRead
        ? {
            asRead: {at: asRead.at, app: asRead.app, documents: asRead.documents, result: resultSummary(asRead)},
            corrections: require(path.join(require('./paths.cjs').distDir(), 'mcp-core.cjs')).planCorrections(asRead.plan, now),
          }
        : {asRead: null, note: 'Derived before the app kept a plan as it was read, so what was changed of it cannot be told.'}),
    },
    jobs: [asRead?.job],
    local: (() => {
      const files = (document.documents ?? []).map((d) => store.documentPath(id, d.file)).filter(Boolean);
      const floorDoc = (document.documents ?? []).find((d) => (d.pages ?? []).some((p) => p.role === 'floorPlan'));
      const page = floorDoc?.pages.find((p) => p.role === 'floorPlan')?.page;
      return localFor(files, floorDoc ? {file: store.documentPath(id, floorDoc.file), page} : null, asRead?.flat ?? document.floorplan?.id);
    })(),
  };
}

/**
 * Clears the job folders a closed or crashed session left: a job lives only
 * as long as the session that started it, and only one session has the data
 * folder at a time.
 */
function sweep() {
  let entries;
  try {
    entries = fs.readdirSync(jobsDir(), {withFileTypes: true});
  } catch {
    return;
  }
  for (const entry of entries) {
    if (jobs.has(entry.name) || preps.has(entry.name)) continue;
    fs.rm(path.join(jobsDir(), entry.name), {recursive: true, force: true}, () => {});
  }
}

function stopAll() {
  for (const job of jobs.values()) stop(job.child);
  for (const prep of preps.values()) stop(prep.child);
}

module.exports = {
  registerStepFolder,
  stepFolders,
  pickDocuments,
  addDocuments,
  useJobsDir,
  prepare,
  findWalls,
  readers,
  read,
  trial,
  dropPrepared,
  derive,
  readingReport,
  projectReport,
  cancel,
  discard: cancel,
  commit,
  jobPicture,
  sweep,
  stopAll,
  toolCommand,
  // For the site plans (electron/sites.cjs), read by the same tool.
  runTool,
  stop,
};
