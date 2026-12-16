/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Blender render jobs (index.cjs renders them): a folder per scene under the
 * app's data folder, blender-jobs/<key>, the key a hash of everything the
 * picture depends on, so the same view is rendered once and shown again at
 * once; the newest 40 are kept. The page sends the scene (src/blender/scene.ts)
 * and the pieces' shapes it exported; the pieces' models and the floors'
 * photos are copied in from the media folder by name, the panorama out of the
 * app's own files, as Blender reads real folders only.
 *
 * A job folder holds one kind of job, told by the file that marks it: a
 * project's view (scene.json, rendered by render.py) is the library's; an app
 * adds its own (registerJobKind: a site's, site.json and site.py, say) and
 * makes their folders with prepareJob.
 */

'use strict';

const {app} = require('electron');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const KEEP = 40;
/** A file the page may name: a media file's or a shape's, nothing with a path in it. */
const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,150}$/;
const JOB_KEY = /^[0-9a-f]{40}$/;
const PICTURES = new Set(['full.png', 'index.png', 'base.png', 'items.png', 'shadows.png']);

const jobsDir = () => path.join(app.getPath('userData'), 'blender-jobs');

/** The kinds of job a folder can hold: by id, each with its script and the file that marks its folder. */
const KINDS = new Map([['render', {id: 'render', script: 'render.py', marker: 'scene.json'}]]);

/** A kind of job an app renders with a script of its own (blender/index.cjs registerScript). */
function registerJobKind({id, script, marker}) {
  if (typeof id !== 'string' || !/^[a-z][a-z0-9-]*$/.test(id)) throw new Error(`${id} is not a job kind's id.`);
  if (KINDS.has(id)) throw new Error(`A job kind ${id} is registered already.`);
  if (typeof script !== 'string' || !script.endsWith('.py')) throw new Error(`The job kind ${id} needs its script.`);
  if (typeof marker !== 'string' || !FILE_NAME.test(marker)) throw new Error(`The job kind ${id} needs the file that marks its folder.`);
  if ([...KINDS.values()].some((kind) => kind.marker === marker)) throw new Error(`Another job kind's folder is marked by ${marker}.`);
  KINDS.set(id, Object.freeze({id, script, marker}));
}

/** The kind of job a folder holds, an app's checked before the library's; null if none. */
function kindIn(dir) {
  for (const kind of [...KINDS.values()].reverse()) if (fs.existsSync(path.join(dir, kind.marker))) return kind;
  return null;
}

function safeName(name, what) {
  if (typeof name !== 'string' || !FILE_NAME.test(name)) throw new Error(`Not a ${what} the app made: ${String(name).slice(0, 60)}`);
  return name;
}

/** A script's own fingerprint, with the files it takes along (render.py's and an app's plants.py): a picture rendered by earlier ones is not these ones'. */
const hashes = new Map();
function scriptHash(name = 'render.py') {
  const files = require('./index.cjs').scriptFiles(name);
  if (!files.length) throw new Error(`There is no script ${name}.`);
  const id = files.join('|');
  if (!hashes.has(id)) hashes.set(id, files.reduce((hash, file) => hash.update(fs.readFileSync(file)), crypto.createHash('sha1')).digest('hex'));
  return hashes.get(id);
}

/** The job's key: the scene, the shapes' bytes, what is asked of it, and the script that renders it. */
function keyOf(request) {
  const hash = crypto.createHash('sha1');
  hash.update(scriptHash());
  hash.update(JSON.stringify({scene: request.scene, passes: request.passes, samples: request.samples}));
  for (const shape of request.shapes ?? []) hash.update(shape.file).update(Buffer.from(shape.bytes));
  return hash.digest('hex');
}

/**
 * What a job shows but for where it is seen from: the key without the camera and
 * without the pieces' numbers, which are the sheet's for that view. Two jobs
 * with the same one are the same flat, as it is, seen from two places.
 */
function sceneKeyOf(request) {
  const scene = {...request.scene, camera: null, pieces: (request.scene?.pieces ?? []).map((piece) => ({...piece, number: 0}))};
  return keyOf({...request, scene});
}

/**
 * The job folder for a request, made ready for Blender: scene.json, its models
 * and shapes, textures and panorama. `mediaDir` is the media folder, `distDir`
 * the app's own files, where the panoramas are.
 */
function prepare(request, {mediaDir, distDir}) {
  const key = keyOf(request);
  const sceneKey = sceneKeyOf(request);
  const dir = path.join(jobsDir(), key);
  const passes = request.passes ?? ['full'];
  const finished = passes.every((pass) => fs.existsSync(path.join(dir, `${pass}.png`)));
  if (finished) return {key, dir, cached: true};
  fs.rmSync(dir, {recursive: true, force: true});
  fs.mkdirSync(path.join(dir, 'models'), {recursive: true});
  fs.mkdirSync(path.join(dir, 'textures'), {recursive: true});
  // Where it is seen from, for a view near it to find it (kept).
  // And its samples, for a .blend made of it later to render as the picture was.
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({sceneKey, camera: request.scene?.camera ?? null, samples: request.samples ?? null}));
  const scene = {...request.scene, pieces: (request.scene?.pieces ?? []).map((piece) => ({...piece}))};
  const sent = new Set();
  for (const shape of request.shapes ?? []) {
    fs.writeFileSync(path.join(dir, 'models', safeName(shape.file, 'shape')), Buffer.from(shape.bytes));
    sent.add(shape.file);
  }
  for (const piece of scene.pieces ?? []) {
    // A model the page sent itself, the fitted kitchen (src/kitchen/shape.ts), is here already.
    if (piece.kind === 'model' && piece.model && !sent.has(piece.model)) {
      const source = path.join(mediaDir, safeName(piece.model, 'model'));
      if (fs.existsSync(source)) fs.copyFileSync(source, path.join(dir, 'models', piece.model));
      else piece.model = null;
    }
  }
  for (const file of Object.values(scene.flooring ?? {})) {
    const source = path.join(mediaDir, safeName(file, 'texture'));
    if (fs.existsSync(source)) fs.copyFileSync(source, path.join(dir, 'textures', file));
  }
  if (scene.panorama) {
    const source = path.join(distDir, 'environments', `${safeName(scene.panorama, 'panorama')}.jpg`);
    if (fs.existsSync(source)) {
      fs.copyFileSync(source, path.join(dir, 'textures', 'panorama.jpg'));
      scene.panorama = path.join(dir, 'textures', 'panorama.jpg');
    } else scene.panorama = null;
  }
  fs.writeFileSync(path.join(dir, 'scene.json'), JSON.stringify(scene));
  prune(key);
  return {key, dir, cached: false};
}

/**
 * A job folder of a kind an app registered, made ready for its script. Keyed, as a project's view is, by the
 * script and everything the picture depends on (`keyed`, as JSON); made afresh unless its pictures are there.
 * `files` are written into it by name, the kind's marker among them; `meta` goes into meta.json with the samples.
 */
function prepareJob(kindId, {keyed, passes = ['full'], samples = null, files = {}, meta = {}}) {
  const kind = KINDS.get(kindId);
  if (!kind) throw new Error(`There is no job kind ${kindId}.`);
  if (!Object.hasOwn(files, kind.marker)) throw new Error(`A ${kindId} job is marked by its ${kind.marker}.`);
  const key = crypto.createHash('sha1').update(scriptHash(kind.script)).update(JSON.stringify(keyed)).digest('hex');
  const dir = path.join(jobsDir(), key);
  if (finishedIn(dir, passes.filter((pass) => pass !== 'blend')) && (!passes.includes('blend') || fs.existsSync(path.join(dir, 'scene.blend')))) {
    touch(dir);
    return {key, dir, cached: true};
  }
  fs.rmSync(dir, {recursive: true, force: true});
  fs.mkdirSync(dir, {recursive: true});
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({...meta, samples: samples ?? null}));
  for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(dir, safeName(name, 'job file')), content);
  prune(key);
  return {key, dir, cached: false};
}

const finishedIn = (dir, passes) => passes.every((pass) => fs.existsSync(path.join(dir, `${pass}.png`)));

/** Seen again: among the newest, so pruning keeps it. */
function touch(dir) {
  const now = new Date();
  try {
    fs.utimesSync(dir, now, now);
  } catch {
    // Only its place in the pruning order.
  }
}

/**
 * What is kept for a request, without making anything: its own job if it was
 * rendered already ({key}), else the stills of the same flat as it is from other
 * places ({near: [{key, camera}]}), for the page to take one whose view overlaps
 * enough (blok-core/src/ui/blender/overlap.ts). Nothing kept: {key: null, near: []}.
 */
function kept(request) {
  const key = keyOf(request);
  const passes = request.passes ?? ['full'];
  if (finishedIn(path.join(jobsDir(), key), passes)) {
    touch(path.join(jobsDir(), key));
    return {key, near: []};
  }
  const sceneKey = sceneKeyOf(request);
  const near = [];
  let names = [];
  try {
    names = fs.readdirSync(jobsDir());
  } catch {
    return {key: null, near};
  }
  for (const name of names) {
    if (!JOB_KEY.test(name)) continue;
    const dir = path.join(jobsDir(), name);
    try {
      const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'));
      if (meta.sceneKey === sceneKey && meta.camera && finishedIn(dir, passes)) near.push({key: name, camera: meta.camera});
    } catch {
      // A job from before meta.json, or one being made: not a candidate.
    }
  }
  return {key: null, near};
}

/** A near job taken: it is seen again. */
function seen(key) {
  if (JOB_KEY.test(key ?? '')) touch(path.join(jobsDir(), key));
}

/** Only the newest jobs are kept, the one under way among them. */
function prune(keep) {
  let entries = [];
  try {
    entries = fs.readdirSync(jobsDir()).map((name) => ({name, at: fs.statSync(path.join(jobsDir(), name)).mtimeMs}));
  } catch {
    return;
  }
  for (const {name} of entries.sort((a, b) => b.at - a.at).slice(KEEP)) {
    if (name === keep) continue;
    try {
      fs.rmSync(path.join(jobsDir(), name), {recursive: true, force: true});
    } catch {
      // In use: next time.
    }
  }
}

/** A finished job's picture, for the app:// protocol; null for anything else. */
function picture(key, file) {
  if (!JOB_KEY.test(key ?? '') || !PICTURES.has(file)) return null;
  const at = path.join(jobsDir(), key, file);
  return fs.existsSync(at) ? at : null;
}

/**
 * A finished job's scene, to save as a .blend: its folder, the .blend if it is made already, and the samples its
 * picture was rendered with. Null for a job that is not here, or has no scene to make one of.
 */
function blendOf(key) {
  if (!JOB_KEY.test(key ?? '')) return null;
  const dir = path.join(jobsDir(), key);
  // A project's view (scene.json, render.py) or a kind an app registered (a site's: site.json, site.py).
  const script = kindIn(dir)?.script ?? null;
  if (!script) return null;
  let samples = null;
  try {
    samples = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8')).samples ?? null;
  } catch {
    // A job from before its samples were kept: the default.
  }
  const blend = path.join(dir, 'scene.blend');
  touch(dir);
  return {dir, blend: fs.existsSync(blend) ? blend : null, samples, script};
}

/** Where a finished job's still is, and what it was seen from: for keeping it with its project. Null if it is not here. */
function stillOf(key) {
  if (!JOB_KEY.test(key ?? '')) return null;
  const dir = path.join(jobsDir(), key);
  const file = path.join(dir, 'full.png');
  if (!fs.existsSync(file) || !fs.existsSync(path.join(dir, 'scene.json'))) return null;
  let camera = null;
  try {
    camera = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8')).camera ?? null;
  } catch {
    // A job from before meta.json: its scene has the camera too.
  }
  let pieces = [];
  try {
    const scene = JSON.parse(fs.readFileSync(path.join(dir, 'scene.json'), 'utf8'));
    camera ??= scene.camera ?? null;
    pieces = (scene.pieces ?? []).map((piece) => piece.id).filter((id) => typeof id === 'string');
  } catch {
    return null;
  }
  return {key, file, camera, pieces, renderedAt: fs.statSync(file).mtime.toISOString()};
}

/** Every finished flat's still kept here, newest first. */
function stills() {
  let names = [];
  try {
    names = fs.readdirSync(jobsDir()).filter((name) => JOB_KEY.test(name));
  } catch {
    return [];
  }
  return names
    .map(stillOf)
    .filter(Boolean)
    .sort((a, b) => b.renderedAt.localeCompare(a.renderedAt));
}

module.exports = {prepare, prepareJob, registerJobKind, kindIn, scriptHash, kept, seen, picture, blendOf, keyOf, sceneKeyOf, stillOf, stills};
