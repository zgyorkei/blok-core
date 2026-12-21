/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// BLOK.WEB.COLLECT-LINK.CORE: the Items panel's "Add from product URL" field, drawn to plain markup. Without a bridge
// it says the desktop app is required; with a web bridge set in a browser it is the link field as on the desktop, and
// what keeps the page from the collector service is said under it; in the desktop app the web bridge is never used.
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {checkWebItemsBridge, setWebItemsBridge, type ItemsBridge, type WebItemsBridge} from '../../app/itemsBridge';
import type {CollectedProduct} from '../../types/items';
import type {UseFlooringResult} from '../hooks/useFlooring';
import type {UseItemsResult} from '../hooks/useItems';
import {ItemsPanel} from './ItemsPanel';

const NOT_RUNNING = 'The collector service is not running on this computer.';
const LINK_PLACEHOLDER = 'https://www.ikea.com/hu/hu/p/...';

const registry = {items: [], selected: null, selectedId: null, selectedIds: []} as unknown as UseItemsResult;
const flooring = {all: () => []} as unknown as UseFlooringResult;

const draw = () =>
  renderToStaticMarkup(
    createElement(ItemsPanel, {
      registry,
      flooring,
      focusRoomId: null,
      onFocusRoom: () => undefined,
      ceilings: {height: 2.7, byRoom: {}},
      mode: 'domestic',
    }),
  );

const memoryStorage = () => {
  const kept = new Map<string, string>();
  return {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
    clear: () => kept.clear(),
    key: (index: number) => [...kept.keys()][index] ?? null,
    get length() {
      return kept.size;
    },
  };
};

const web = (missing: string | null): WebItemsBridge => ({
  collect: async () => ({}) as CollectedProduct,
  mediaUrl: (file) => file,
  missing: async () => missing,
});

/** The URL field's input: its placeholder and whether it is disabled. */
const urlField = (html: string) => {
  const input = html.match(/<input type="url"[^>]*>/)?.[0] ?? '';
  return {placeholder: input.match(/placeholder="([^"]*)"/)?.[1], disabled: /\sdisabled=""/.test(input)};
};

afterEach(() => {
  setWebItemsBridge(null);
  vi.unstubAllGlobals();
});

describe('ItemsPanel, adding from a product link', () => {
  it('without a bridge, says the desktop app is required', () => {
    vi.stubGlobal('window', {localStorage: memoryStorage()});
    const html = draw();
    expect(urlField(html)).toEqual({placeholder: 'Desktop app required', disabled: true});
    expect(html).toContain('it only runs in the desktop app');
    expect(html).not.toContain('data-testid="collector-missing"');
  });

  it('with a web bridge in a browser, shows the link field and no desktop note', () => {
    vi.stubGlobal('window', {localStorage: memoryStorage()});
    setWebItemsBridge(web(null));
    const html = draw();
    expect(urlField(html)).toEqual({placeholder: LINK_PLACEHOLDER, disabled: false});
    expect(html).not.toContain('Desktop app required');
    expect(html).not.toContain('it only runs in the desktop app');
    expect(html).not.toContain('data-testid="collector-missing"');
  });

  it('with a web bridge whose collector cannot be reached, says what keeps the page from it', async () => {
    vi.stubGlobal('window', {localStorage: memoryStorage()});
    setWebItemsBridge(web(NOT_RUNNING));
    // Asked before drawing: a static drawing runs no effect, so the panel's own ask would come too late.
    await checkWebItemsBridge();
    const html = draw();
    expect(urlField(html)).toEqual({placeholder: LINK_PLACEHOLDER, disabled: false});
    expect(html).toContain('data-testid="collector-missing"');
    expect(html).toContain(`${NOT_RUNNING} Until then, use manual entry below.`);
    expect(html).not.toContain('it only runs in the desktop app');
  });

  it('in the desktop app, its own bridge is used and the web bridge says nothing', async () => {
    const items: ItemsBridge = {collect: async () => ({}) as CollectedProduct, mediaUrl: (file) => file};
    vi.stubGlobal('window', {localStorage: memoryStorage(), desktop: {items}});
    setWebItemsBridge(web(NOT_RUNNING));
    await checkWebItemsBridge();
    const html = draw();
    expect(urlField(html)).toEqual({placeholder: LINK_PLACEHOLDER, disabled: false});
    expect(html).not.toContain('data-testid="collector-missing"');
    expect(html).not.toContain(NOT_RUNNING);
  });
});
