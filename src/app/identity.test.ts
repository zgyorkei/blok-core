/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {describe, expect, it} from 'vitest';
import {appIdentity, AppIdentity, hasAppIdentity, registerAppIdentity} from './identity';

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

describe('app identity registry (the contract an app fills)', () => {
  it('tells an app that registered none so, by name of the call to make', () => {
    expect(hasAppIdentity()).toBe(false);
    expect(() => appIdentity()).toThrow(/registerAppIdentity/);
  });

  it('gives back the identity registered, every field', () => {
    registerAppIdentity(SHED);
    expect(hasAppIdentity()).toBe(true);
    expect(appIdentity()).toEqual(SHED);
  });

  it('replaces an identity registered again', () => {
    registerAppIdentity({...SHED, title: 'SHED.IO beta', port: 3101});
    expect(appIdentity().title).toBe('SHED.IO beta');
    expect(appIdentity().port).toBe(3101);
  });

  it('is plain data: it survives JSON, as the main process would read it', () => {
    expect(JSON.parse(JSON.stringify(appIdentity()))).toEqual(appIdentity());
  });
});
