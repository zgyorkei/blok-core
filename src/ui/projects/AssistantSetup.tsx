/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Connecting an assistant: the app's services offered to Claude, or any
 * other MCP client, as tools (electron/mcp/). Shows what to put in the
 * client's settings to start this copy of the app as its server, with the
 * paths of this installation, and what it can then do. In a browser with a
 * web bridge (mcpBridge), the server is the one a service on this computer
 * offers, and the words say so.
 */

import React, {useEffect, useState} from 'react';
import {Bot, Check, Copy, X} from 'lucide-react';
import {appIdentity} from '../../app/identity';
import {mcpBridge, usingWebMcpBridge, type McpSetup} from '../../app/mcpBridge';

const quote = (value: string) => (/[\s"]/.test(value) ? `"${value.replace(/"/g, '\\"')}"` : value);

/** Claude Code's command: each variable as an --env of its own (quoted where it has a space), none where there is none. */
const claudeCodeCommand =(name: string, setup: McpSetup): string =>
  ['claude mcp add', name, ...Object.entries(setup.env).map(([key, value]) => `--env ${quote(`${key}=${value}`)}`), '--', ...[setup.command, ...setup.args].map(quote)].join(' ');

export const AssistantSetup: React.FC<{onClose: () => void}> = ({onClose}) => {
  const app = appIdentity();
  const web = usingWebMcpBridge();
  const [setup, setSetup] = useState<McpSetup | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  useEffect(() => {
    mcpBridge()
      ?.setup()
      .then(setSetup)
      .catch((error: unknown) => setFailed(error instanceof Error ? error.message : String(error)));
  }, []);

  const desktopConfig = setup ? JSON.stringify({mcpServers: {[app.mcpName]: {command: setup.command, args: setup.args, env: setup.env}}}, null, 2) : '';
  const codeCommand = setup ? claudeCodeCommand(app.mcpName, setup) : '';
  const copy = async (label: string, value: string) => {
    await navigator.clipboard.writeText(value);
    setCopied(label);
    setTimeout(() => setCopied(null), 1500);
  };

  const block = (label: string, value: string, testId: string) => (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px] text-slate-400">
        <span>{label}</span>
        <button onClick={() => { void copy(label, value); }} className="flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200" data-testid={`${testId}-copy`}>
          {copied === label ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
          {copied === label ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="text-[10.5px] leading-snug bg-slate-950 border border-slate-800 rounded-lg p-2.5 text-slate-200 whitespace-pre-wrap break-all" data-testid={testId}>
        {value}
      </pre>
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4" role="dialog" aria-label="Connect an assistant" data-testid="assistant-setup">
      <div className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-start justify-between gap-3 p-4 border-b border-slate-800">
          <div>
            <h3 className="font-bold text-white text-base flex items-center gap-2">
              <Bot className="w-4 h-4 text-sky-300" /> Connect an assistant
            </h3>
            <p className="text-[11px] text-slate-400">
              {app.name} offers its services to Claude, or any assistant that speaks the Model Context Protocol (MCP), as tools: floor plans from drawings, products
              looked for at your vendors and compared, 3D models and renders, and your projects.{' '}
              {web
                ? "The assistant starts the app's assistant server itself, with Node, without a window, on this computer; the local service hands its changes to this window."
                : 'The assistant starts the app itself, without a window, on this computer.'}
            </p>
          </div>
          <button onClick={onClose} className="p-1 rounded text-slate-500 hover:text-white" title="Close">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4 text-[12px] text-slate-300">
          {!setup ? (
            web && failed ? (
              <p className="text-amber-200" data-testid="assistant-setup-error">
                {failed}
              </p>
            ) : (
              <p className="text-slate-400">{web ? 'Asking the local service how an assistant starts the server…' : 'Assistants connect to the desktop app.'}</p>
            )
          ) : (
            <>
              {block('Claude Desktop: add to claude_desktop_config.json (Settings, Developer, Edit Config), then restart it', desktopConfig, 'assistant-desktop-config')}
              {block('Claude Code: run once in a terminal', codeCommand, 'assistant-code-command')}
              {!setup.packaged && (
                <p className="text-[11px] text-amber-200">
                  {web
                    ? "The paths are this PC's copy of the app, the one the local service runs: `npm run build` has to have been run there."
                    : "This is a development copy: the paths are the repository's, and `npm run build` has to have been run."}
                </p>
              )}
              <div className="space-y-1 text-[11px] text-slate-400">
                <p>
                  <span className="text-slate-200">What it can do.</span> Read a project&apos;s rooms, items and costs; add, change and remove items, from a product page,
                  an offer or by hand. Read architect&apos;s PDFs and derive a plan into a new project. Look for an exact model at your vendors and compare their prices,
                  net and gross; add vendors and import their catalogues. Read a product page, fetch its 3D model, write a room&apos;s render prompts and render it with
                  the image key set here.
                </p>
                {web ? (
                  <p>
                    <span className="text-slate-200">While this window has a project open and the local service runs,</span> an assistant&apos;s changes to it are made
                    here, so you see them and they are saved with the rest; otherwise they go to the project&apos;s file. Everything stays in the app&apos;s data folder
                    ({setup.dataFolder}). A render is billed to the image key set in this PC&apos;s environment.
                  </p>
                ) : (
                  <p>
                    <span className="text-slate-200">While this window is open,</span> its changes to an open project are made here, so you see them and they are saved
                    with the rest; with the app closed, they go to the project&apos;s file. Everything stays in the app&apos;s data folder ({setup.dataFolder}). A render is
                    billed to the image key set in the app.
                  </p>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
