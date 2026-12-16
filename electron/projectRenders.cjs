/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Blender stills kept with the project they were rendered for:
 *
 *   projects/<id>/renders/<job key>.png
 *   projects/<id>/renders/renders.json   [{key, file, camera, renderedAt, keptAt}]
 *
 * The render cache (blender/jobs.cjs) keeps only the newest 40 jobs of every project together; a still kept here
 * outlives it, travels with the project, and is what is published for viewing. A still is kept when it is rendered
 * for the open project, or shown for it from the cache. Stills rendered before they were kept so are found in the
 * cache by the pieces they show: a scene lists its pieces by the items' ids.
 */

'use strict';

const fs = require('node:fs');
const path = require('node:path');

const projects = () => require('./projects.cjs');
const jobs = () => require('./blender/jobs.cjs');

const RENDERS = 'renders';
const INDEX = 'renders.json';
const MAX_KEPT = 300;
const ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** A cached still is a project's when this share of the pieces it shows are the project's items. */
const SAME_PIECES = 0.8;

function rendersDir(projectId) {
  if (typeof projectId !== 'string' || !ID_PATTERN.test(projectId)) return null;
  const dir = projects().projectDir(projectId);
  return fs.existsSync(path.join(dir, 'project.json')) ? path.join(dir, RENDERS) : null;
}

function readIndex(dir) {
  try {
    const list = JSON.parse(fs.readFileSync(path.join(dir, INDEX), 'utf8'));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/** Keeps a finished job's still with the project, once. Never throws: a still not kept is no reason for a render to fail. */
function keep(projectId, key) {
  try {
    const dir = rendersDir(projectId);
    const still = dir && jobs().stillOf(key);
    if (!still) return false;
    const index = readIndex(dir);
    if (index.some((entry) => entry.key === key)) return false;
    fs.mkdirSync(dir, {recursive: true});
    const file = `${key}.png`;
    fs.copyFileSync(still.file, path.join(dir, file));
    const next = [...index, {key, file, camera: still.camera, renderedAt: still.renderedAt, keptAt: new Date().toISOString()}];
    // The oldest go, past the most a project keeps.
    for (const gone of next.splice(0, Math.max(0, next.length - MAX_KEPT))) fs.rmSync(path.join(dir, gone.file), {force: true});
    projects().writeAtomic(path.join(dir, INDEX), next);
    return true;
  } catch {
    return false;
  }
}

/** The stills kept with a project, newest first, with where each file is. */
function kept(projectId) {
  const dir = rendersDir(projectId);
  if (!dir) return [];
  return readIndex(dir)
    .filter((entry) => typeof entry?.file === 'string' && /^[0-9a-f]{40}\.png$/.test(entry.file) && fs.existsSync(path.join(dir, entry.file)))
    .map((entry) => ({...entry, path: path.join(dir, entry.file)}))
    .sort((a, b) => String(b.renderedAt).localeCompare(String(a.renderedAt)));
}

/** Stills in the render cache that show this project, by its items' ids, and are not kept with it yet. */
function inCache(project) {
  const items = new Set((project?.items ?? []).map((item) => item.id));
  if (!items.size) return [];
  const keptKeys = new Set(kept(project.id).map((entry) => entry.key));
  return jobs()
    .stills()
    .filter((still) => !keptKeys.has(still.key) && still.pieces.length && still.pieces.filter((id) => items.has(id)).length / still.pieces.length >= SAME_PIECES)
    .map((still) => ({key: still.key, path: still.file, camera: still.camera, renderedAt: still.renderedAt}));
}

/** Every still of a project: those kept with it, and those of it still in the cache. */
function all(project) {
  return [...kept(project.id), ...inCache(project)].sort((a, b) => String(b.renderedAt).localeCompare(String(a.renderedAt)));
}

module.exports = {keep, kept, inCache, all};
