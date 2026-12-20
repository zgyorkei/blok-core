/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// AICP.AI-KEYS: the own keys in Settings (AiKeysSettings.tsx) and the passphrase prompt (AiKeysPrompt.tsx), drawn
// from a state to plain markup. A key field is always empty and says only where its key comes from; the state the
// page is given holds no key, and the drawing adds none.
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it} from 'vitest';
import {AiKeyField, AiKeysState} from '../../types/items';
import {AiKeysPromptView} from '../AiKeysPrompt';
import {AiKeysView, AiKeysViewProps, entryStateText, listedEntries, moved, secretPlaceholder, without} from './AiKeysSettings';

const field = (o: Partial<AiKeyField> & {name: string}): AiKeyField => ({
  label: o.name,
  secret: false,
  required: true,
  placeholder: null,
  choices: null,
  variables: [],
  variable: null,
  source: null,
  set: false,
  value: null,
  ends: null,
  ...o,
});

const STATE: AiKeysState = {
  envPrefix: 'AICP',
  file: {exists: true, unlocked: true},
  notNow: false,
  order: ['anthropic', 'gemini'],
  entries: [
    {
      id: 'gemini',
      label: 'Gemini',
      route: true,
      state: 'ready',
      lacking: null,
      keyNote: 'A key from Google AI Studio.',
      dataNote: 'On the free tier what is sent may be used for training.',
      fields: [
        field({name: 'apiKey', label: 'API key', secret: true, source: 'variable', variable: 'GEMINI_API_KEY', variables: ['AICP_GEMINI_API_KEY', 'GEMINI_API_KEY'], set: true}),
      ],
    },
    {
      id: 'anthropic',
      label: 'Anthropic API',
      route: true,
      state: 'ready',
      lacking: null,
      keyNote: 'A Console key.',
      dataNote: 'Anthropic does not train on API data by default.',
      fields: [
        field({name: 'apiKey', label: 'API key', secret: true, source: 'file', set: true, ends: 'K9Q2', variables: ['AICP_ANTHROPIC_API_KEY']}),
        field({name: 'model', label: 'Model', required: false, source: 'settings', value: 'claude-sonnet-4-5', set: true}),
      ],
    },
    {
      id: 'street-view',
      label: 'Street View (Google Maps Platform)',
      route: false,
      state: 'not-set',
      lacking: null,
      keyNote: 'A Google Maps Platform key.',
      dataNote: 'Google learns the addresses looked up.',
      fields: [field({name: 'apiKey', label: 'Key', secret: true, placeholder: 'paste a Google Maps Platform key', variables: ['AICP_GOOGLE_MAPS_API_KEY', 'GOOGLE_MAPS_API_KEY']})],
    },
  ],
};

const nothing = () => {};
const draw = (o: Partial<AiKeysViewProps> = {}) =>
  renderToStaticMarkup(
    createElement(AiKeysView, {
      state: STATE,
      useClaudeCode: true,
      passphrase: '',
      drafts: {},
      tests: {},
      busy: false,
      message: null,
      confirmingDeleteAll: false,
      onPassphrase: nothing,
      onUnlock: nothing,
      onLock: nothing,
      onDeleteAll: nothing,
      onCancelDeleteAll: nothing,
      onDraft: nothing,
      onSave: nothing,
      onTest: nothing,
      onDelete: nothing,
      onMove: nothing,
      ...o,
    }),
  );

/** The markup's tag with a test id. */
const tagOf = (html: string, testId: string) => html.match(new RegExp(`<[a-z]+[^>]*data-testid="${testId}"[^>]*>`))?.[0] ?? '';

describe('the own keys in Settings (AiKeysSettings.tsx)', () => {
  it('lists the routes in their order, then the keys that are not routes, and moves one', () => {
    expect(listedEntries(STATE).map((entry) => entry.id)).toEqual(['anthropic', 'gemini', 'street-view']);
    expect(moved(['a', 'b', 'c'], 'b', -1)).toEqual(['b', 'a', 'c']);
    expect(moved(['a', 'b', 'c'], 'c', 1)).toEqual(['a', 'b', 'c']);
    expect(moved(['a', 'b', 'c'], 'x', 1)).toEqual(['a', 'b', 'c']);
  });

  it('drops one entry from a record of drafts or test results, on a copy', () => {
    const drafts = {gemini: {apiKey: 'typed'}, anthropic: {apiKey: 'other'}};
    expect(without(drafts, 'gemini')).toEqual({anthropic: {apiKey: 'other'}});
    expect(drafts).toEqual({gemini: {apiKey: 'typed'}, anthropic: {apiKey: 'other'}});
    expect(without(drafts, 'missing')).toEqual(drafts);
    expect(without({}, 'gemini')).toEqual({});
  });

  it('says an entry\'s state and where its key comes from, never the key', () => {
    expect(STATE.entries.map(entryStateText)).toEqual(['Ready', 'Ready', 'Not set']);
    expect(entryStateText({...STATE.entries[1], state: 'locked'})).toBe('Saved, locked');
    expect(entryStateText({...STATE.entries[1], state: 'incomplete', lacking: 'endpoint and deployment'})).toBe('Lacks endpoint and deployment');
    expect(secretPlaceholder(STATE.entries[0].fields[0])).toBe('from GEMINI_API_KEY (the variable wins)');
    expect(secretPlaceholder(STATE.entries[1].fields[0])).toBe('saved, ends K9Q2: type a new one to replace it');
    expect(secretPlaceholder({...STATE.entries[1].fields[0], ends: null})).toBe('saved: unlock the keys to replace it');
    expect(secretPlaceholder(STATE.entries[2].fields[0])).toBe('paste a Google Maps Platform key');
  });

  it('draws every key field empty, as a password field, and each service\'s note on client data', () => {
    const html = draw();
    const secrets = html.match(/<input type="password"[^>]*>/g) ?? [];
    // The three key fields; the passphrase field is not drawn while the file is open.
    expect(secrets).toHaveLength(3);
    for (const input of secrets) expect(input).toContain('value=""');
    expect(tagOf(html, 'ai-key-anthropic-apiKey')).toContain('placeholder="saved, ends K9Q2: type a new one to replace it"');
    expect(tagOf(html, 'ai-key-anthropic-model')).toContain('value="claude-sonnet-4-5"');
    expect(html).toContain('Anthropic does not train on API data by default.');
    expect(html).toContain('data-testid="ai-key-data-note-street-view"');
    expect(html).toContain('data-testid="ai-keys-lock-now"');
    expect(html).not.toContain('data-testid="ai-keys-passphrase"');
    expect(html).toContain('AICP_...');
  });

  it('numbers the order after Claude Code\'s sign-in while it is on', () => {
    expect(draw()).toMatch(/data-testid="ai-keys-order-anthropic"><span class="w-28">2\. Anthropic API/);
    expect(draw({useClaudeCode: false})).toMatch(/data-testid="ai-keys-order-anthropic"><span class="w-28">1\. Anthropic API/);
  });

  it('asks for the passphrase while the file is locked or not made yet', () => {
    const locked = draw({state: {...STATE, file: {exists: true, unlocked: false}, notNow: true}});
    expect(locked).toContain('data-testid="ai-keys-locked"');
    expect(locked).toContain('&quot;Not now&quot; was chosen');
    expect(tagOf(locked, 'ai-keys-unlock')).toContain('disabled=""');
    expect(locked).toMatch(/data-testid="ai-keys-unlock">.*Unlock<\/button>/);
    expect(locked).toContain('Forgot the passphrase?');

    const none = draw({state: {...STATE, file: {exists: false, unlocked: false}}, passphrase: 'typed so far'});
    expect(none).toContain('data-testid="ai-keys-none"');
    expect(none).toMatch(/data-testid="ai-keys-unlock">.*Make the file<\/button>/);
    expect(tagOf(none, 'ai-keys-unlock')).not.toContain('disabled=""');
    expect(none).not.toContain('data-testid="ai-keys-delete-all"');
  });

  it('shows a Test button\'s answer and a message', () => {
    const html = draw({tests: {gemini: {ok: true, message: 'The key works.'}, anthropic: 'testing'}, message: 'That passphrase does not open the keys\' file.'});
    expect(html).toMatch(/data-testid="ai-key-test-result-gemini">The key works\./);
    expect(html).toMatch(/data-testid="ai-key-test-result-anthropic">Testing\.\.\./);
    expect(html).toContain('data-testid="ai-keys-message">That passphrase does not open the keys&#x27; file.');
  });
});

describe('the passphrase prompt (AiKeysPrompt.tsx)', () => {
  it('says what wants which key, and offers Unlock and Not now', () => {
    const html = renderToStaticMarkup(
      createElement(AiKeysPromptView, {
        wanted: {task: 'street-view', route: 'street-view', label: 'Street View (Google Maps Platform)'},
        passphrase: '',
        busy: false,
        error: null,
        onPassphrase: nothing,
        onUnlock: nothing,
        onNotNow: nothing,
      }),
    );
    expect(html).toMatch(/data-testid="ai-keys-prompt-what">Street View wants the Street View \(Google Maps Platform\) key/);
    expect(html).toContain('Not now: sign-in and variables only');
    expect(tagOf(html, 'ai-keys-prompt-unlock')).toContain('disabled=""');
    expect(tagOf(html, 'ai-keys-prompt-passphrase')).toContain('value=""');
  });
});
