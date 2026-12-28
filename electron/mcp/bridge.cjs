/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * How the MCP server reaches the app when it is open: a named pipe the app
 * listens on (a socket file outside Windows), named with a token that is
 * kept in the data folder, where only this user can read it
 * (mcp-bridge.json). A change to a project goes through it, so the window
 * that has the project open shows it and saves it, rather than its next
 * autosave putting back the file as it was. A window saves its project only
 * once its user has been still for a while, so before a tool reads a project's
 * file it asks the app to have the window write it (`project.flush`). With the
 * app closed, there is nothing to reach, and the server changes the file itself.
 *
 * One request a line, JSON both ways: {id, token, op, ...} and {id, ok, result | error}. An error thrown with a
 * string `code` (project.apply's 'not-open', mcp/apply.cjs) is answered with it, and the caller's error carries it.
 *
 * The app's requests: hello, project.change (an item's add, update or removal), project.flush (save now) and
 * project.apply (fields an app's part keeps, taken and saved by the window that has the project open).
 */

'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const readline = require('node:readline');
const {appIdentity, hasAppIdentity} = require('../identity.cjs');

const FILE = 'mcp-bridge.json';

/** The pipe's name: the app's MCP name (the library's where none is registered, a test) and a tag of the folder and the token. */
function pipeName(dir, token) {
  const tag = crypto.createHash('sha256').update(`${dir}|${token}`).digest('hex').slice(0, 24);
  const name = hasAppIdentity() ? appIdentity().mcpName : 'blok-core';
  return process.platform === 'win32' ? `\\\\.\\pipe\\${name}-${tag}` : path.join(dir, `.mcp-${tag}.sock`);
}

/** The app's side: listens, and hands each request to `onRequest(op, request)`, answering with what it returns. */
function listen(dir, onRequest, log = () => {}) {
  const token = crypto.randomBytes(24).toString('hex');
  const pipe = pipeName(dir, token);
  if (process.platform !== 'win32') fs.rmSync(pipe, {force: true});
  const server = net.createServer((socket) => {
    const lines = readline.createInterface({input: socket, crlfDelay: Infinity});
    lines.on('line', async (line) => {
      let request;
      try {
        request = JSON.parse(line);
      } catch {
        return socket.destroy();
      }
      // A caller without the token is shut out at once.
      const given = Buffer.from(String(request?.token ?? ''));
      const expected = Buffer.from(token);
      if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return socket.destroy();
      try {
        const result = await onRequest(String(request.op), request);
        socket.write(`${JSON.stringify({id: request.id, ok: true, result: result ?? null})}\n`);
      } catch (error) {
        const code = typeof error?.code === 'string' ? {code: error.code} : {};
        socket.write(`${JSON.stringify({id: request.id, ok: false, error: error instanceof Error ? error.message : String(error), ...code})}\n`);
      }
    });
    socket.on('error', () => {});
  });
  server.on('error', (error) => log(`The assistants' bridge could not listen: ${error.message}`));
  server.listen(pipe, () => {
    fs.mkdirSync(dir, {recursive: true});
    fs.writeFileSync(path.join(dir, FILE), JSON.stringify({pipe, token, pid: process.pid}), {mode: 0o600});
  });
  return {
    close() {
      server.close();
      try {
        const kept = JSON.parse(fs.readFileSync(path.join(dir, FILE), 'utf8'));
        if (kept.token === token) fs.rmSync(path.join(dir, FILE), {force: true});
      } catch {
        /* already gone */
      }
    },
  };
}

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
};

/**
 * The MCP server's side: the open app, or null when it is not running. Each
 * request opens the pipe, asks, and closes it, so an app closed meanwhile is
 * noticed on the next one.
 */
function reach(dir) {
  let kept;
  try {
    kept = JSON.parse(fs.readFileSync(path.join(dir, FILE), 'utf8'));
  } catch {
    return null;
  }
  if (!kept?.pipe || !kept.token || !alive(kept.pid)) return null;
  return {
    request(op, payload = {}, timeoutMs = 30000) {
      return new Promise((resolve, reject) => {
        const id = crypto.randomUUID();
        const socket = net.connect(kept.pipe);
        const timer = setTimeout(() => {
          socket.destroy();
          reject(new Error('The app did not answer in time.'));
        }, timeoutMs);
        socket.on('error', (error) => {
          clearTimeout(timer);
          reject(Object.assign(new Error(`The app could not be reached: ${error.message}`), {unreachable: true}));
        });
        readline.createInterface({input: socket}).on('line', (line) => {
          clearTimeout(timer);
          socket.end();
          let answer;
          try {
            answer = JSON.parse(line);
          } catch {
            return reject(new Error('The app answered something unreadable.'));
          }
          if (answer.ok) resolve(answer.result);
          else reject(Object.assign(new Error(answer.error), typeof answer.code === 'string' ? {code: answer.code} : {}));
        });
        socket.on('connect', () => socket.write(`${JSON.stringify({...payload, id, token: kept.token, op})}\n`));
      });
    },
  };
}

module.exports = {listen, reach, pipeName};
