/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// The MCP server's protocol (electron/mcp/protocol.cjs) over a pair of streams, as a client speaks it: initialize,
// the tool list, a call's progress, a tool's failure, a call cancelled. The tools on a project are an app's (its
// categories and registrations), so their specs are the app's own.
import {createRequire} from 'node:module';
import {PassThrough} from 'node:stream';
import {describe, expect, it} from 'vitest';

const require = createRequire(import.meta.url);
const {serve} = require('../../electron/mcp/protocol.cjs') as typeof import('../../electron/mcp/protocol.cjs');

// A JSON-RPC message, as far as the spec reads one: a reply carries a result or an error, a notification a method.
type Message = {
  id?: number | null;
  method: string;
  params: unknown;
  result: {protocolVersion: string; tools: {name: string; annotations: unknown}[]; structuredContent: unknown; content: {text: string}[]};
  error: {code: number};
};
// What a tool's run is handed: a way to report progress and the signal that the client cancelled.
type Call = {progress: (done: number, total: number, message: string) => void; signal: {aborted: boolean}};

/** A client on a pair of streams: requests answered by id, notifications kept. */
function connect(tools: unknown[]) {
  const input = new PassThrough();
  const output = new PassThrough();
  serve({input, output, tools, server: {name: 'blok-core', version: 'test'}, instructions: 'Test.'});
  const waiting = new Map<number, (message: Message) => void>();
  const notes: Message[] = [];
  let buffer = '';
  output.on('data', (chunk) => {
    buffer += String(chunk);
    let at;
    while ((at = buffer.indexOf('\n')) >= 0) {
      const message = JSON.parse(buffer.slice(0, at)) as Message;
      buffer = buffer.slice(at + 1);
      if (message.id !== undefined && message.id !== null) waiting.get(message.id)?.(message);
      else notes.push(message);
    }
  });
  let id = 0;
  const request = (method: string, params?: object) =>
    new Promise<Message>((resolve) => {
      waiting.set(++id, resolve);
      input.write(`${JSON.stringify({jsonrpc: '2.0', id, method, params})}\n`);
    });
  const notify = (method: string, params?: object) => input.write(`${JSON.stringify({jsonrpc: '2.0', method, params})}\n`);
  return {request, notify, notes, lastId: () => id};
}

describe('the protocol', () => {
  const slow = {
    name: 'slow',
    description: 'Counts to three, slowly.',
    inputSchema: {type: 'object'},
    annotations: {readOnlyHint: true},
    run: async (_args: object, call: Call) => {
      for (let n = 1; n <= 3; n++) {
        call.progress(n, 3, `step ${n}`);
        await new Promise((r) => setTimeout(r, 30));
        if (call.signal.aborted) throw new Error('stopped');
      }
      return {counted: 3};
    },
  };
  const broken = {name: 'broken', description: 'Fails.', inputSchema: {type: 'object'}, run: () => Promise.reject(new Error('It broke.'))};

  it('answers initialize with the version asked for, if it speaks it, and lists its tools', async () => {
    const client = connect([slow, broken]);
    const init = await client.request('initialize', {protocolVersion: '2025-03-26', capabilities: {}, clientInfo: {name: 't', version: '1'}});
    expect(init.result).toMatchObject({protocolVersion: '2025-03-26', capabilities: {tools: {listChanged: false}}, serverInfo: {name: 'blok-core'}, instructions: 'Test.'});
    expect((await client.request('initialize', {protocolVersion: '1999-01-01'})).result.protocolVersion).toBe('2025-06-18');
    const list = await client.request('tools/list');
    expect(list.result.tools.map((t: {name: string}) => t.name)).toEqual(['slow', 'broken']);
    expect(list.result.tools[0].annotations).toEqual({readOnlyHint: true});
    expect((await client.request('ping')).result).toEqual({});
    expect((await client.request('resources/list')).error.code).toBe(-32601);
  });

  it('reports a call\'s progress where it was asked for, and a tool\'s failure as a result', async () => {
    const client = connect([slow, broken]);
    await client.request('initialize', {protocolVersion: '2025-06-18'});
    const done = await client.request('tools/call', {name: 'slow', arguments: {}, _meta: {progressToken: 'tok'}});
    expect(done.result.structuredContent).toEqual({counted: 3});
    expect(JSON.parse(done.result.content[0].text)).toEqual({counted: 3});
    expect(client.notes.filter((n) => n.method === 'notifications/progress').map((n) => n.params)).toEqual([
      {progressToken: 'tok', progress: 1, total: 3, message: 'step 1'},
      {progressToken: 'tok', progress: 2, total: 3, message: 'step 2'},
      {progressToken: 'tok', progress: 3, total: 3, message: 'step 3'},
    ]);
    expect((await client.request('tools/call', {name: 'broken', arguments: {}})).result).toEqual({content: [{type: 'text', text: 'It broke.'}], isError: true});
    expect((await client.request('tools/call', {name: 'nothing'})).error.code).toBe(-32602);
  });

  it('stops a call the client cancels, and does not answer it', async () => {
    const client = connect([slow]);
    await client.request('initialize', {protocolVersion: '2025-06-18'});
    let answered = false;
    void client.request('tools/call', {name: 'slow', arguments: {}, _meta: {progressToken: 1}}).then(() => (answered = true));
    const callId = client.lastId();
    await new Promise((r) => setTimeout(r, 40));
    client.notify('notifications/cancelled', {requestId: callId, reason: 'enough'});
    await new Promise((r) => setTimeout(r, 120));
    expect(answered).toBe(false);
    expect((await client.request('ping')).result).toEqual({});
  });
});
