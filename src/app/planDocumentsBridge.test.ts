/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// AICP.CHROME.PLAN-DOCS: which bridge a new project from plan documents goes through. In the desktop app it is
// `window.desktop.planDocuments` (none where the desktop has none), its pictures on app://local/plan-jobs/ and a kept document
// opened by `window.desktop.projects.openDocument`; in a browser the web bridge an app set; nothing without either. The page
// is a browser here when `window` is stubbed without `desktop`.
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {
  planDocumentOpener,
  planDocumentsBridge,
  planPictureUrl,
  setWebPlanDocumentsBridge,
  usingWebPlanDocumentsBridge,
  type PlanDocumentsBridge,
  type WebPlanDocumentsBridge,
} from './planDocumentsBridge';

const never = (): Promise<never> => Promise.reject(new Error('not in this spec'));

const bridge = (): PlanDocumentsBridge => ({
  pick: () => Promise.resolve({canceled: true, documents: []}),
  prepare: never,
  findWalls: never,
  readers: () => Promise.resolve([]),
  read: never,
  trial: never,
  dropPrepared: () => Promise.resolve(),
  derive: never,
  cancel: () => Promise.resolve(),
  commit: never,
  onProgress: () => () => {},
});

const web = (openDocument?: WebPlanDocumentsBridge['openDocument']): WebPlanDocumentsBridge => ({
  ...bridge(),
  picture: (id, file) => `/services/blok-plans/plan-jobs/${id}/${file}`,
  ...(openDocument ? {openDocument} : {}),
});

afterEach(() => {
  setWebPlanDocumentsBridge(null);
  vi.unstubAllGlobals();
});

describe('planDocumentsBridge', () => {
  it('is none in a browser without a web bridge, and in plain Node', () => {
    expect(planDocumentsBridge()).toBeUndefined();
    expect(usingWebPlanDocumentsBridge()).toBe(false);
    vi.stubGlobal('window', {});
    expect(planDocumentsBridge()).toBeUndefined();
    expect(usingWebPlanDocumentsBridge()).toBe(false);
  });

  it('is the web bridge in a browser that set one, and none again once it is taken away', () => {
    vi.stubGlobal('window', {});
    const own = web();
    setWebPlanDocumentsBridge(own);
    expect(planDocumentsBridge()).toBe(own);
    expect(usingWebPlanDocumentsBridge()).toBe(true);
    setWebPlanDocumentsBridge(null);
    expect(planDocumentsBridge()).toBeUndefined();
  });

  it("is the desktop app's own in the desktop app, never the web one", () => {
    const own = bridge();
    setWebPlanDocumentsBridge(web());
    vi.stubGlobal('window', {desktop: {planDocuments: own}});
    expect(planDocumentsBridge()).toBe(own);
    expect(usingWebPlanDocumentsBridge()).toBe(false);
  });

  it('is none in a desktop app without one, even with a web bridge set', () => {
    setWebPlanDocumentsBridge(web());
    vi.stubGlobal('window', {desktop: {}});
    expect(planDocumentsBridge()).toBeUndefined();
    expect(usingWebPlanDocumentsBridge()).toBe(false);
  });
});

describe('planPictureUrl', () => {
  it("is the desktop app's app://local address in the desktop app, even with a web bridge set", () => {
    setWebPlanDocumentsBridge(web());
    vi.stubGlobal('window', {desktop: {planDocuments: bridge()}});
    expect(planPictureUrl('prep-1', 'walls.png')).toBe('app://local/plan-jobs/prep-1/walls.png');
  });

  it("is the web bridge's address in a browser that set one", () => {
    vi.stubGlobal('window', {});
    setWebPlanDocumentsBridge(web());
    expect(planPictureUrl('prep-1', 'walls-edited.png')).toBe('/services/blok-plans/plan-jobs/prep-1/walls-edited.png');
  });
});

describe('planDocumentOpener', () => {
  it("is the desktop app's openDocument in the desktop app, and none where it has none", () => {
    const open = (): Promise<void> => Promise.resolve();
    setWebPlanDocumentsBridge(web(() => Promise.resolve()));
    vi.stubGlobal('window', {desktop: {projects: {openDocument: open}}});
    expect(planDocumentOpener()).toBe(open);
    vi.stubGlobal('window', {desktop: {}});
    expect(planDocumentOpener()).toBeUndefined();
  });

  it("is the web bridge's in a browser, and none where it gives none", () => {
    vi.stubGlobal('window', {});
    expect(planDocumentOpener()).toBeUndefined();
    const open = (): Promise<void> => Promise.resolve();
    setWebPlanDocumentsBridge(web(open));
    expect(planDocumentOpener()).toBe(open);
    setWebPlanDocumentsBridge(web());
    expect(planDocumentOpener()).toBeUndefined();
  });
});

describe('the one place', () => {
  it('is where the page reads the plan documents bridge, its pictures and the Open button from', () => {
    const ui = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'ui');
    const read = (file: string): string => readFileSync(path.join(ui, file), 'utf8');
    for (const file of [
      path.join('projects', 'NewFromPlanDocuments.tsx'),
      path.join('projects', 'ProjectList.tsx'),
      path.join('projects', 'prepare', 'PreparePage.tsx'),
    ]) {
      const text = read(file);
      expect(text, file).not.toMatch(/desktop\?\.planDocuments|desktop\.planDocuments/);
      expect(text, file).toMatch(/planDocumentsBridge\(\)/);
    }
    const prepare = read(path.join('projects', 'prepare', 'PreparePage.tsx'));
    expect(prepare).not.toMatch(/app:\/\/local\/plan-jobs/);
    expect(prepare).toMatch(/planPictureUrl\(/);
    const source = read(path.join('plan', 'DerivedPlanSource.tsx'));
    expect(source).not.toMatch(/desktop\?\.projects\?\.openDocument/);
    expect(source).toMatch(/planDocumentOpener\(\)/);
  });
});
