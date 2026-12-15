/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {RenderUsage} from '../types/items';

const count = (tokens: number) => tokens.toLocaleString('en-GB');

const split = (byKind: Record<string, number>) => {
  const parts = Object.entries(byKind).filter(([, tokens]) => tokens > 0);
  return parts.length > 1 ? ` (${parts.map(([kind, tokens]) => `${kind} ${count(tokens)}`).join(', ')})` : '';
};

/**
 * "gemini-2.5-flash-image · 2,126 in (text 868, image 1,258) · 1,290 out
 * tokens", as reported by the provider for the render just made.
 */
export function describeRenderUsage(usage: RenderUsage | null | undefined, model?: string): string | null {
  if (!usage) return null;
  const parts = [
    ...(model ? [model] : []),
    `${count(usage.input)} in${split(usage.inputByKind)}`,
    `${count(usage.output)} out${usage.thinking ? ` + ${count(usage.thinking)} thinking` : ''} tokens`,
  ];
  return parts.join(' · ');
}
