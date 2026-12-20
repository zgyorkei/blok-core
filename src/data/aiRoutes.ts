/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * BLOK.CLAUDE-ROUTE: what the settings view says of the AI routes (electron/ai/appAi.cjs's config): what each task
 * is, and what is here of Claude Code.
 */

import {AiRoutes} from '../types/items';

/** What the tasks asked through Claude Code are called. */
export const TASK_LABELS: Record<string, string> = {
  'size-recipe': "Learning where a shop's product pages give the size",
  'scan-reading': "Reading a scanned plan's text (the AI vision model)",
  design: "Writing a designed item's parts description (the item designer)",
  // AICP.AI-KEYS: what else asks for an own key (the passphrase prompt names it).
  'room-image': "Making a room's picture (Gemini)",
  'street-view': 'Street View',
};

export const taskLabel = (task: string): string => TASK_LABELS[task] ?? task;

/** Whether the calls Claude can answer go through Claude Code now: the setting on, the program here and signed in. */
export const claudeCodeInUse = (routes: AiRoutes): boolean => routes.useClaudeCode && routes.claudeCode.program && routes.claudeCode.signIn;

/** What is here of Claude Code, in a sentence. */
export function claudeCodeState(routes: AiRoutes): string {
  if (!routes.claudeCode.program) return 'Claude Code is not installed on this computer (no claude on PATH), so these calls go to your own keys, in their order.';
  if (!routes.claudeCode.signIn) return 'Claude Code is installed but not signed in on this computer (run claude and sign in), so these calls go to your own keys, in their order.';
  return routes.useClaudeCode
    ? 'Claude Code is installed and signed in on this computer: these calls go through it first.'
    : 'Claude Code is installed and signed in on this computer, and is not used while this is off.';
}
