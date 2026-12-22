/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * What the app keeps to find out why something went wrong on someone else's computer: a log, and reports a person
 * can look over and send.
 *
 * The log is userData/logs/<its data folder>.log (blok-ai.log for BLOK.AI), one JSON line an event, kept to two files of 5 MB: every run of the floor
 * plan tool (what it was asked, each step, what it said, any error with its trace, how long it took), errors of the
 * main process and of the window, and the map's servers' answers. Paths in it are cut to their file's name, and the
 * user's folder is written as "~".
 *
 * A report is one JSON file about one reading, one project or one site: the app and the computer, what the drawing
 * is made of (job.py's makeup for a flat's sheet, an app's own reader's for its kinds: its layers, what each was read
 * as, how many things of each kind, never where), what the reading found and warned of, what the person changed of
 * it since, and the log's lines about it. It is shown before it is saved, and nothing is sent anywhere: the person
 * saves it and passes it on. Its prompt for a coding agent says where to look by the kind of reading: a flat's sheet
 * here, the app's own kinds as it registers them (registerReportKind).
 */

'use strict';

const {app, dialog, shell} = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {appIdentity, hasAppIdentity} = require('./identity.cjs');

/** The app's name and its log's: its identity's, or the library's where none is registered (a test). */
const appTitle = () => (hasAppIdentity() ? appIdentity().title : 'the app');
const stem = () => (hasAppIdentity() ? appIdentity().dataFolder : 'blok-core');
const FILE = () => `${stem()}.log`;
const OLD = () => `${stem()}.1.log`;
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_TEXT = 8000;
/** Errors from the window, at most this many a session, so a loop of them does not fill the log. */
const MAX_PAGE_ERRORS = 300;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const REPORT_FORMAT = 'blok-ai/report';
const REPORT_VERSION = 1;

let folder = null;
const logsDir = () => folder ?? path.join(app.getPath('userData'), 'logs');
/** The log kept elsewhere: the MCP server's, beside its own jobs. */
function useLogsDir(dir) {
  folder = dir;
}

// ---- the log -------------------------------------------------------------------------

const home = os.homedir();
/** A path as the log keeps it: its file's name, or under the user's folder as "~". */
function tidy(text, most = MAX_TEXT) {
  if (typeof text !== 'string') return text;
  let out = text.length > most ? `${text.slice(0, most)}…` : text;
  for (const root of [app.getPath('userData'), home].filter(Boolean)) {
    out = out.split(root).join(root === home ? '~' : '<data>');
  }
  return out;
}

function tidyAll(value, depth = 0) {
  if (typeof value === 'string') return tidy(value);
  if (depth > 12 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.slice(0, 2000).map((v) => tidyAll(v, depth + 1));
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, tidyAll(v, depth + 1)]));
}

/**
 * One event in the log: {at: when, kind, ...fields}. Never throws: a log that cannot be written is no reason for
 * anything else to fail. A field named `at` or `kind` does not replace the line's own time and kind (a window's
 * error once did, and lost its time); name where something happened `source`, not `at`.
 */
function log(kind, fields = {}) {
  try {
    const dir = logsDir();
    fs.mkdirSync(dir, {recursive: true});
    const file = path.join(dir, FILE());
    try {
      if (fs.statSync(file).size > MAX_BYTES) fs.renameSync(file, path.join(dir, OLD()));
    } catch {
      /* no log yet */
    }
    const own = {at: new Date().toISOString(), kind};
    fs.appendFileSync(file, `${JSON.stringify({...own, ...tidyAll(fields), ...own})}\n`);
  } catch {
    /* not written */
  }
}

/** The job a tool run is for: the reading's folder, named by its id, is in its arguments. */
const jobOf = (args) => (args.join(' ').match(UUID) ?? [])[0] ?? null;

/**
 * A run of the floor plan tool, logged as it goes: what it was asked, its steps, what it said, and how it ended.
 * Returns what to call with each event it reports and when it ends.
 */
function toolRun(args) {
  const job = jobOf(args);
  const command = args[0];
  const started = Date.now();
  let lines = 0;
  log('tool', {job, command, event: 'start', args: args.slice(1).map((a) => path.basename(String(a)))});
  return {
    event(event) {
      if (!event || lines > 3000) return;
      if (event.event === 'step') log('tool', {job, command, event: 'step', step: event.step, title: event.title});
      else if (event.event === 'log') log('tool', {job, command, event: 'log', step: event.step, text: event.text});
      else if (event.event === 'error') log('tool', {job, command, event: 'error', step: event.step, message: event.message, trace: event.trace});
      else if (event.event === 'done') {
        const said = {...event};
        delete said.event;
        delete said.result;
        log('tool', {job, command, event: 'done', ...said});
      } else return;
      lines++;
    },
    end(outcome) {
      log('tool', {job, command, event: 'end', seconds: Math.round((Date.now() - started) / 100) / 10, ...outcome});
    },
  };
}

/** The log's lines, the older file first, those about any of `jobs` (or all, without), at most `most`. */
function lines({jobs = null, most = 2000} = {}) {
  const wanted = jobs ? new Set(jobs.filter(Boolean)) : null;
  const out = [];
  for (const name of [OLD(), FILE()]) {
    let text;
    try {
      text = fs.readFileSync(path.join(logsDir(), name), 'utf8');
    } catch {
      continue;
    }
    for (const line of text.split('\n')) {
      if (!line) continue;
      try {
        const entry = JSON.parse(line);
        if (!wanted || wanted.has(entry.job)) out.push(entry);
      } catch {
        /* a torn line */
      }
    }
  }
  return out.slice(-most);
}

let pageErrors = 0;
/** The window's errors and crashes, logged. */
function watchWindow(win) {
  const contents = win.webContents;
  // Since Electron 35 the message comes as one details object, its level a word.
  contents.on('console-message', (details) => {
    if (details?.level !== 'error' || pageErrors >= MAX_PAGE_ERRORS) return;
    pageErrors++;
    log('window', {event: 'error', message: details.message, source: `${path.basename(String(details.sourceId ?? ''))}:${details.lineNumber}`});
  });
  contents.on('render-process-gone', (_event, details) => log('window', {event: 'gone', reason: details?.reason, exitCode: details?.exitCode}));
  win.on('unresponsive', () => log('window', {event: 'unresponsive'}));
}

/** The main process's own errors, logged; what Electron does with them is unchanged. */
function watchProcess() {
  process.on('uncaughtExceptionMonitor', (error) => log('main', {event: 'exception', message: String(error?.stack ?? error)}));
  process.on('unhandledRejection', (reason) => log('main', {event: 'rejection', message: String(reason?.stack ?? reason)}));
}

function showLogs() {
  fs.mkdirSync(logsDir(), {recursive: true});
  return shell.openPath(logsDir());
}

// ---- reports -------------------------------------------------------------------------

/** The app and the computer it runs on. */
function about() {
  return {
    app: app.getVersion(),
    packaged: app.isPackaged,
    electron: process.versions.electron,
    os: `${os.version()} (${os.release()}, ${os.arch()})`,
    memoryGB: Math.round(os.totalmem() / 1024 ** 3),
    locale: app.getLocale(),
  };
}

/**
 * A report: what it is about, what it holds, the prompt for a coding agent, and the log's lines about the jobs named.
 * `body` is what the module the report is about makes of it (sites.cjs, planDocuments.cjs); `local`, the drawing's
 * files on this computer, for the prompt. Returns the report, and the prompt as it is to be copied here, with the
 * files' whole paths (the report's own writes the user's folder as "~").
 */
function report(subject, body, jobs = [], local = {}) {
  const full = {about: about(), ...body};
  const saved = {
    format: REPORT_FORMAT,
    version: REPORT_VERSION,
    made: new Date().toISOString(),
    subject,
    readme:
      `A report from ${appTitle()}, to find out why` +
      ' a drawing was read as it was. It holds what the drawing is made of (its layers, what each ' +
      'was read as, how many things of each kind), what the reading found and warned of, what was changed of it by hand since, the app\'s ' +
      'log about it, and a prompt for a coding agent with the repository at hand. It holds no coordinates of the drawing, none of its ' +
      'texts beyond labels and layer names, and not the drawing itself.',
    ...tidyAll(full),
    prompt: tidy(promptFor(subject, full, local), 200000),
    log: lines({jobs}),
  };
  return {report: saved, prompt: promptFor(subject, full, local)};
}

// ---- the prompt ----------------------------------------------------------------------

const MAX_PART = 24000;
const json = (value) => {
  const text = JSON.stringify(value, null, 1);
  return text.length > MAX_PART ? `${text.slice(0, MAX_PART)}\n… (cut: the whole of it is in the report)` : text;
};

/** Where the floor plan tool is in the app's checkout: blok-core's python/floorplan, the copy the app installed. */
const TOOL = 'node_modules/blok-core/python/floorplan';

/**
 * What a report's prompt says of each kind of reading: what the drawing is, where to look, the command that makes it a
 * regression case, and the tool's own tests. A flat's sheet is the library's; an app adds its own kinds.
 */
const KINDS = new Map([
  [
    'flat',
    {
      drawing: "flat's plan sheet",
      where: [
        `- ${TOOL}/survey.py: what is read off the sheet (texts, paths, layers); keyplan.py: layers from a key plan.`,
        "- derive.py: the flat found by its room labels, its rooms flood-filled between the walls' cut outlines, and the walls traced.",
        '- build_plan.py: the plan: walls typed (by their layer, else their thickness), openings, fixtures, dimensions, the terrace.',
        "- layers.py: what a layer's name says it holds (US CAD Standard, UniFormat, words in English and Hungarian).",
      ],
      addCase: 'npm run regress -- add-flat <pdf> <page> <flat> <case> "what it is"',
      tests: [`python -I -X utf8 ${TOOL}/test_layers.py, with the tool's Python.`],
    },
  ],
]);

/**
 * Adds a kind of reading the app's own reader makes (a site plan, say), for the prompt of a report about it:
 * {drawing, where: lines, addCase, tests: lines}. A report's local.kind names it.
 */
function registerReportKind(kind, spec) {
  if (typeof kind !== 'string' || !/^[a-z][a-z0-9-]*$/.test(kind)) throw new Error('A report kind is lower-case letters, digits and hyphens.');
  if (KINDS.has(kind)) throw new Error(`The report kind ${kind} is registered twice.`);
  if (!spec || typeof spec.drawing !== 'string' || !Array.isArray(spec.where)) throw new Error(`The report kind ${kind} needs drawing and where.`);
  KINDS.set(kind, {tests: [], ...spec});
}

/**
 * What to ask a coding agent, with the repository at hand, to make the reading do better on drawings like this one:
 * what happened, what the drawing is made of, what the person changed, where to look, how to check (the regression
 * set first), and what must not leave the person's computer. `local` names the drawing's files and the command that
 * makes it a regression case, when they are on this computer.
 */
function promptFor(subject, body, local = {}) {
  const kind = KINDS.has(local.kind) ? local.kind : 'flat';
  const spec = KINDS.get(kind);
  const title = appTitle();
  const reading = body.reading ?? body.result ?? body.asRead?.result ?? null;
  const failed = body.failed ?? null;
  const said = body.corrections?.summary ?? [];
  const what = failed
    ? `the reading failed: ${failed.error}`
    : said.length && !/^Nothing was changed/.test(said[0])
      ? 'the person corrected what was read by hand'
      : 'what was read was not what the person expected';
  const lines = [
    `# Make ${title} read drawings like this one better`,
    '',
    `You are working in a checkout of the ${title} repository, with the floor plan tool's Python environment that`,
    `${TOOL}/run.ps1 makes (the tool is blok-core's: change it in a checkout of blok-core and copy it in to check).`,
    `A person read a ${spec.drawing} with ${title} ${body.about?.app ?? ''}`,
    `(floor plan tool ${reading?.tool ?? body.site?.readWith?.tool ?? 'of that build'}), and ${what}.`,
    'Find out why, and change the tool so it reads drawings like this one as the person expects, without changing how it',
    'reads any other drawing.',
    '',
    '## What happened',
    `${subject.kind}: ${subject.name ?? ''}`,
    ...(failed ? [`The reading failed: ${failed.error}`] : []),
    ...said.map((line) => `- ${line}`),
    ...(reading?.warnings?.length ? ['The reading warned:', ...reading.warnings.map((w) => `- ${w}`)] : []),
    '',
    '## The drawing',
    ...(local.files?.length
      ? [
          'On this computer, the drawing is here. It is the person\'s: read it, but never copy it, or anything of it, into the',
          'repository or anywhere else.',
          ...local.files.map((file) => `- ${file}`),
          'If these files are not on the computer you work on, you have only this prompt: work from what the drawing is made of,',
          'below, and say what you could not check.',
        ]
      : ['The drawing is not at hand: work from what it is made of, below, and say what you could not check.']),
    '',
    '## What was read, and what the drawing is made of',
    '```json',
    json(failed ? failed : reading),
    '```',
    ...(body.corrections
      ? ['', '## What the person changed of what was read', '```json', json(body.corrections), '```']
      : []),
    '',
    '## Where to look',
    ...spec.where,
    '',
    '## How to check',
    `1. Read the drawing again as the app does, through ${TOOL}/job.py (its docstring says how), with the`,
    `   tool's Python: & "$env:LOCALAPPDATA\\${stem()}\\floorplan-tools\\Scripts\\python.exe" -I -X utf8 ${TOOL}/job.py ...`,
    '   and compare what it reads with what the person changed.',
    '2. npm run regress: every case, the library\'s and the app\'s, must read as it was accepted. A case that',
    '   changes must change because of what you meant to change; then accept it, saying why:',
    '   npm run regress -- accept <case> "why"',
    '3. Make this drawing a case, generalized so that nothing in it says which drawing it is:',
    `   ${local.addCase ?? spec.addCase}`,
    '   Name the case and say what it is by what the drawing is like, never by what or where it is. Look over the words it',
    '   lists as kept. Once the tool reads it as the person expects, accept its reading with why.',
    '4. npm test, npm run lint, and the tool\'s own tests:',
    ...[...KINDS.get('flat').tests, ...(kind === 'flat' ? [] : spec.tests)].map((line) => `   ${line}`),
    '',
    '## Rules',
    "- Nothing of the person's drawing goes into the repository but a case made by npm run regress -- add-..., looked over.",
    "- Keep the change as small as it can be, in the code's own style, and say in a sentence or two what the drawing had",
    '  that the tool missed.',
    '- Do not commit or push: leave the change for the person to look over and pass on.',
  ];
  return lines.join('\n');
}

// The control characters are the point: a file name may not hold them.
// eslint-disable-next-line no-control-regex
const SAFE = /[<>:"/\\|?*\u0000-\u001f]/g;

/** Saves a report where the person chooses, as JSON. */
async function save(win, text, name) {
  if (typeof text !== 'string' || text.length > 50 * 1024 * 1024) throw new Error('That is not a report.');
  const fileStem = `${appTitle()} report - ${String(name ?? 'report').replace(SAFE, '_').slice(0, 80)} - ${new Date().toISOString().slice(0, 10)}`;
  const result = await dialog.showSaveDialog(win, {
    title: 'Save the report',
    defaultPath: path.join(app.getPath('documents'), `${fileStem}.json`),
    filters: [{name: 'Report (JSON)', extensions: ['json']}],
  });
  if (result.canceled || !result.filePath) return {saved: false};
  fs.writeFileSync(result.filePath, text);
  shell.showItemInFolder(result.filePath);
  return {saved: true, name: path.basename(result.filePath)};
}

module.exports = {log, toolRun, lines, watchWindow, watchProcess, showLogs, report, promptFor, registerReportKind, save, about, useLogsDir, tidy};
