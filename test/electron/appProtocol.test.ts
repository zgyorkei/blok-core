/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// BLOK.AXO.3D-MODELS: in the desktop app while developed, the page is on the dev server (http://localhost:3000) and
// its media on app://local/media/, so three.js read a piece's 3D model across origins. Chromium refused every such
// read ("Cross origin requests are only supported for protocol schemes: ... http, https"), the loader's error was
// swallowed, and the axonometric and the walkthrough drew the shapes with 3D models selected. These specs pin the
// cure: the scheme is CORS-enabled, and while developed every app:// answer lets the dev page's origin read it.
import fs from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {afterAll, describe, expect, it} from 'vitest';

const require = createRequire(import.meta.url);

type Handler = (request: Request) => Promise<Response>;
interface Shell {
  APP_SCHEME_PRIVILEGES: Record<string, boolean>;
  appProtocolHandler: (options: {
    routes?: {prefix: string; serve: (rest: string) => Promise<string | null> | string | null}[];
    mediaDir: () => string;
    distDir: string;
    allowOrigin?: string | null;
  }) => Handler;
  originOf: (address: string) => string | null;
}
const shell = require('../../electron/shell.cjs') as Shell;

const scratch = path.resolve('.checks', 'app-protocol-spec');
const media = path.join(scratch, 'media');
const dist = path.join(scratch, 'dist');
fs.rmSync(scratch, {recursive: true, force: true});
fs.mkdirSync(media, {recursive: true});
fs.mkdirSync(dist, {recursive: true});
// The first bytes of a binary glTF: its magic, 'glTF'.
const MODEL = Buffer.from([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0]);
fs.writeFileSync(path.join(media, 'sofa-model-1.glb'), MODEL);
fs.writeFileSync(path.join(scratch, 'job.json'), '{"ok":true}');
fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html><title>BLOK</title>');

afterAll(() => fs.rmSync(scratch, {recursive: true, force: true}));

const DEV_ORIGIN = 'http://localhost:3000';
const handlerFor = (allowOrigin: string | null) =>
  shell.appProtocolHandler({
    routes: [{prefix: 'plan-jobs/', serve: (rest) => (rest === 'job.json' ? path.join(scratch, 'job.json') : null)}],
    mediaDir: () => media,
    distDir: dist,
    allowOrigin,
  });
const get = (handler: Handler, address: string) => handler(new Request(address, {headers: {origin: DEV_ORIGIN}}));

describe('the app:// scheme', () => {
  it('is CORS-enabled, so the dev page may read it across origins, and keeps its other privileges', () => {
    expect(shell.APP_SCHEME_PRIVILEGES).toEqual({standard: true, secure: true, supportFetchAPI: true, corsEnabled: true});
  });

  it('takes the dev page’s origin from its address', () => {
    expect(shell.originOf('http://localhost:3000')).toBe(DEV_ORIGIN);
    expect(shell.originOf('http://localhost:3000/some/route?x=1')).toBe(DEV_ORIGIN);
    expect(shell.originOf('not a url')).toBeNull();
  });
});

describe('a piece’s 3D model on app://local/media/, while developed', () => {
  const handler = handlerFor(DEV_ORIGIN);

  it('is served whole, as a binary glTF the dev page’s origin may read', async () => {
    const response = await get(handler, 'app://local/media/sofa-model-1.glb');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('model/gltf-binary');
    expect(response.headers.get('access-control-allow-origin')).toBe(DEV_ORIGIN);
    expect(Buffer.from(await response.arrayBuffer())).toEqual(MODEL);
  });

  it('when missing, answers 404 the page can read, rather than a CORS error', async () => {
    const response = await get(handler, 'app://local/media/gone-model-2.glb');
    expect(response.status).toBe(404);
    expect(response.headers.get('access-control-allow-origin')).toBe(DEV_ORIGIN);
  });

  it('cannot be climbed out of: a path out of the media folder never reaches a file beside it', async () => {
    const response = await get(handler, 'app://local/media/..%2F..%2Fjob.json');
    expect(response.headers.get('content-type')).toBe('text/html');
    expect(await response.text()).toContain('<title>BLOK</title>');
  });

  it('a module’s route and the page’s own files may be read by the dev page too', async () => {
    const job = await get(handler, 'app://local/plan-jobs/job.json');
    expect(job.status).toBe(200);
    expect(job.headers.get('access-control-allow-origin')).toBe(DEV_ORIGIN);
    expect(await job.json()).toEqual({ok: true});
    const page = await get(handler, 'app://local/some/app/route');
    expect(page.status).toBe(200);
    expect(page.headers.get('content-type')).toBe('text/html');
    expect(page.headers.get('content-security-policy')).toContain("default-src 'self'");
    expect(page.headers.get('access-control-allow-origin')).toBe(DEV_ORIGIN);
  });
});

describe('the packaged app, its page on app://local itself', () => {
  const handler = handlerFor(null);

  it('serves the model, its own origin’s, and lets no other origin read it', async () => {
    const response = await get(handler, 'app://local/media/sofa-model-1.glb');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('model/gltf-binary');
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('answers a missing model and a missing route as before', async () => {
    expect((await get(handler, 'app://local/media/gone-model-2.glb')).status).toBe(404);
    expect((await get(handler, 'app://local/plan-jobs/none.json')).status).toBe(404);
    expect((await get(handler, 'app://local/')).headers.get('content-type')).toBe('text/html');
  });
});
