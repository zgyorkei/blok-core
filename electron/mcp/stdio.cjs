/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * What an assistant starts: the app's own executable run as Node
 * (ELECTRON_RUN_AS_NODE=1) on its launcher, which starts the app as its MCP
 * server (`--mcp`) and passes the protocol through. Electron writes a line
 * of its own to stdout as it starts on Windows, before any of the app's code
 * runs, and a client takes every line for a message; here only the server's
 * messages go through. Its input goes to the server as it comes; its own
 * output to stderr, which a client keeps in its log.
 *
 * The launcher is the app's own file (BLOK.AI's electron/mcp/stdio.cjs), so an
 * assistant set up before stays pointed at a file that is there; it calls
 * launch() with the app's folder:
 *
 *   require('blok-core/electron/mcp/stdio.cjs').launch({root: path.join(__dirname, '..', '..'), name: 'BLOK.AI'});
 */

'use strict';

const readline = require('node:readline');
const {spawn} = require('node:child_process');

/**
 * Starts the app at `root` as its MCP server and passes its protocol through.
 * `packaged` is whether the launcher runs from inside the installed app's
 * archive, where the executable runs its own app; from a repository the folder
 * is named. `name` is said when it cannot be started.
 */
function launch({root, packaged = /[\\/]app\.asar([\\/]|$)/.test(root), name = 'The app'}) {
  const env = {...process.env};
  delete env.ELECTRON_RUN_AS_NODE;
  const server = spawn(process.execPath, packaged ? ['--mcp'] : [root, '--mcp'], {env, stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true});

  process.stdin.pipe(server.stdin);
  readline.createInterface({input: server.stdout, crlfDelay: Infinity}).on('line', (line) => {
    if (line.startsWith('{') || line.startsWith('[')) process.stdout.write(`${line}\n`);
    else if (line.trim()) process.stderr.write(`${line}\n`);
  });
  server.on('error', (error) => {
    process.stderr.write(`${name} could not be started as an MCP server: ${error.message}\n`);
    process.exit(1);
  });
  server.on('exit', (code) => process.exit(code ?? 0));
  process.stdin.on('end', () => server.stdin.end());
  return server;
}

module.exports = {launch};
