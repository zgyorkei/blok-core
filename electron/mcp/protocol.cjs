/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The Model Context Protocol, as far as a server of tools needs it: JSON-RPC
 * 2.0 messages, one a line, over a pair of streams (stdin and stdout when an
 * assistant starts the app with --mcp). It answers initialize, ping,
 * tools/list and tools/call; reports a long call's progress where the call
 * asked for it (notifications/progress), and stops one the client cancels
 * (notifications/cancelled). Written out rather than taken from the SDK: the
 * app ships no more than it uses.
 *
 * A tool is {name, title, description, inputSchema, annotations, run(args, call)}.
 * `call` gives it progress(done, total, message) and the signal its
 * cancellation aborts. What it returns becomes the result's text (JSON,
 * unless a string) and, for clients of 2025-06-18, its structured content;
 * {content: [...]} is passed as it is, for an image. What it throws is the
 * call's error, said as a result with isError, as the protocol asks.
 */

'use strict';

const readline = require('node:readline');

const VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];

/** A tool's own mistake in the arguments, said as an invalid-params error. */
class InvalidArguments extends Error {}

function serve({input, output, tools, server, instructions, log = () => {}}) {
  const byName = new Map(tools.map((tool) => [tool.name, tool]));
  const running = new Map();
  let version = VERSIONS[0];
  const send = (message) => output.write(`${JSON.stringify({jsonrpc: '2.0', ...message})}\n`);
  const reply = (id, result) => send({id, result});
  const fail = (id, code, message, data) => send({id, error: {code, message, ...(data === undefined ? {} : {data})}});

  async function callTool(id, params) {
    const tool = byName.get(params?.name);
    if (!tool) return fail(id, -32602, `There is no tool called ${params?.name}.`);
    const args = params.arguments && typeof params.arguments === 'object' ? params.arguments : {};
    const token = params._meta?.progressToken;
    const controller = new AbortController();
    running.set(id, controller);
    const call = {
      signal: controller.signal,
      progress(done, total, message) {
        if (token === undefined || controller.signal.aborted) return;
        send({method: 'notifications/progress', params: {progressToken: token, progress: done, ...(total ? {total} : {}), ...(message ? {message: String(message).slice(0, 300)} : {})}});
      },
    };
    try {
      const value = await tool.run(args, call);
      if (controller.signal.aborted) return;
      if (value && Array.isArray(value.content)) return reply(id, value);
      const text = typeof value === 'string' ? value : JSON.stringify(value, null, 1);
      reply(id, {content: [{type: 'text', text}], ...(value && typeof value === 'object' && version >= '2025-06-18' ? {structuredContent: value} : {})});
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof InvalidArguments) return fail(id, -32602, error.message);
      const message = error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(error);
      log(`tool ${tool.name} failed: ${message}`);
      reply(id, {content: [{type: 'text', text: message}], isError: true});
    } finally {
      running.delete(id);
    }
  }

  function handle(message) {
    const {id, method, params} = message;
    const isRequest = id !== undefined && id !== null;
    switch (method) {
      case 'initialize': {
        const asked = params?.protocolVersion;
        version = VERSIONS.includes(asked) ? asked : VERSIONS[0];
        return reply(id, {protocolVersion: version, capabilities: {tools: {listChanged: false}}, serverInfo: server, ...(instructions ? {instructions} : {})});
      }
      case 'ping':
        return reply(id, {});
      case 'tools/list':
        return reply(id, {
          tools: tools.map(({name, title, description, inputSchema, annotations}) => ({
            name,
            ...(title && version >= '2025-06-18' ? {title} : {}),
            description,
            inputSchema,
            ...(annotations && version >= '2025-03-26' ? {annotations: {...(title ? {title} : {}), ...annotations}} : {}),
          })),
        });
      case 'tools/call':
        return void callTool(id, params);
      case 'notifications/cancelled':
        running.get(params?.requestId)?.abort();
        return undefined;
      case 'notifications/initialized':
      case 'notifications/roots/list_changed':
        return undefined;
      default:
        if (isRequest) fail(id, -32601, `${method} is not something this server does.`);
        return undefined;
    }
  }

  const lines = readline.createInterface({input, crlfDelay: Infinity});
  lines.on('line', (line) => {
    if (!line.trim()) return;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      return send({id: null, error: {code: -32700, message: 'That is not JSON.'}});
    }
    // A batch, as 2025-03-26 allowed: each in turn.
    for (const entry of Array.isArray(message) ? message : [message]) {
      if (!entry || entry.jsonrpc !== '2.0') {
        if (entry?.id !== undefined) fail(entry.id, -32600, 'Not a JSON-RPC 2.0 message.');
        continue;
      }
      if (entry.method) handle(entry);
    }
  });
  return {
    closed: new Promise((resolve) => lines.on('close', resolve)),
    /** For a tool's own messages to the client, not used yet. */
    notify: (method, params) => send({method, params}),
  };
}

module.exports = {serve, InvalidArguments, VERSIONS};
