/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {beforeEach, describe, expect, it, vi} from 'vitest';
import type {AppIdentity} from './identity';

/** A sample app's identity: a garden planner. */
const SHED: AppIdentity = {
  name: 'SHED.IO',
  appId: 'io.shed.app',
  dataFolder: 'shed-io',
  icon: 'shed.svg',
  title: 'SHED.IO',
  mcpName: 'shed-io',
  port: 3100,
  tagline: 'Garden Planner',
};

// Each test imports the registry afresh, with nothing registered.
const fresh = () => import('./identity');

describe('app identity registry (the contract an app fills)', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('tells an app that registered none so, by name of the call to make', async () => {
    const {appIdentity, hasAppIdentity} = await fresh();
    expect(hasAppIdentity()).toBe(false);
    expect(() => appIdentity()).toThrow('No app identity is registered (registerAppIdentity from blok-core/app/identity).');
  });

  it('gives back the identity registered, every field', async () => {
    const {appIdentity, hasAppIdentity, registerAppIdentity} = await fresh();
    registerAppIdentity(SHED);
    expect(hasAppIdentity()).toBe(true);
    expect(appIdentity()).toEqual(SHED);
  });

  it('replaces an identity registered again', async () => {
    const {appIdentity, registerAppIdentity} = await fresh();
    registerAppIdentity(SHED);
    registerAppIdentity({...SHED, title: 'SHED.IO beta', port: 3101});
    expect(appIdentity().title).toBe('SHED.IO beta');
    expect(appIdentity().port).toBe(3101);
  });

  it('is plain data: it survives JSON, as the main process would read it', async () => {
    const {appIdentity, registerAppIdentity} = await fresh();
    registerAppIdentity(SHED);
    expect(JSON.parse(JSON.stringify(appIdentity()))).toEqual(SHED);
  });
});
