/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The bridge's `project.apply` (BLOK.CORE.RELAY-APPLY): another program sets some fields of a project open in a window,
 * fields an app's part keeps (in BLOK.AI the phone's `lamps`, `doors` and `kitchen` choice, through the relay), so the
 * window takes them into its own state and saves them, and its autosave never writes over them. An item is not a field
 * here: it goes through `project.change`.
 *
 *   request  {projectId, fields}: each field by its name in the project's file, with its whole value as the file keeps it
 *   answer   {via: 'window', fields: [names taken]}, once the window has saved them
 *   errors   a project open in no window: code 'not-open' (nothing changed, the caller writes the file itself); fields
 *            missing or not an object; the window's own refusal (a field no part keeps or takes, a value a part cannot
 *            take), or its silence past the wait
 *
 * The desktop app's handler is in modules/mcp.cjs; a service that hands a browser page the same requests (BLOK.AI's
 * blok-mcp hub) uses this file too, so both answer alike.
 */

'use strict';

/** The code of the error for a project open in no window. */
const NOT_OPEN = 'not-open';

/** The request checked: `{projectId, fields}`, or a throw with a sentence for the caller. */
function applyRequest(request) {
  const projectId = typeof request?.projectId === 'string' ? request.projectId.trim() : '';
  if (!projectId) throw new Error('project.apply needs the projectId of a project open in a window.');
  const fields = request?.fields;
  if (!fields || typeof fields !== 'object' || Array.isArray(fields) || !Object.keys(fields).length) {
    throw new Error("project.apply needs fields: an object of one field or more, each by its name in the project's file.");
  }
  return {projectId, fields};
}

/** The error for a project open in no window: nothing was changed, and the caller may write the file itself. */
function notOpen(projectId) {
  return Object.assign(new Error(`The project ${projectId} is not open in a window: nothing was changed.`), {code: NOT_OPEN});
}

/**
 * Hands the fields to the window that has the project open, and answers once it has saved them. `windowOf(projectId)` is
 * that window (none: not open); `ask(window, {projectId, fields})` hands it the request and resolves with its answer,
 * `{ok: true, fields}` or `{ok: false, error}`.
 */
async function applyInWindow(request, windowOf, ask) {
  const {projectId, fields} = applyRequest(request);
  const window = windowOf(projectId);
  if (!window) throw notOpen(projectId);
  const answer = await ask(window, {projectId, fields});
  if (!answer?.ok) throw new Error(answer?.error ?? 'The window refused the fields.');
  return {via: 'window', fields: Array.isArray(answer.fields) ? answer.fields.map(String) : Object.keys(fields)};
}

module.exports = {NOT_OPEN, applyRequest, notOpen, applyInWindow};
