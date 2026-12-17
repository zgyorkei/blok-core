/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// BLOKCORE.ITEMMODE-SWITCH: the main process registers the same identity file as the page (electron/identity.cjs),
// so it refuses an `itemModes` the page would refuse, and passes a good one through unchanged.
import {createRequire} from 'node:module';
import {beforeEach, describe, expect, it} from 'vitest';

const require = createRequire(import.meta.url);
const IDENTITY = require.resolve('../../electron/identity.cjs');

interface IdentityApi {
  registerAppIdentity(app: object): {itemModes?: string[]; legacy: {folders: string[]}};
  appIdentity(): {name: string; itemModes?: string[]};
}

const SHED = {name: 'SHED.IO', appId: 'io.shed.app', dataFolder: 'shed-io', title: 'SHED.IO', mcpName: 'shed-io'};

describe('the desktop identity (electron/identity.cjs) and itemModes', () => {
  let identity: IdentityApi;
  beforeEach(() => {
    delete require.cache[IDENTITY];
    identity = require(IDENTITY) as IdentityApi;
  });

  it('registers an identity without itemModes, as before', () => {
    const registered = identity.registerAppIdentity(SHED);
    expect(registered.itemModes).toBeUndefined();
    expect(identity.appIdentity().name).toBe('SHED.IO');
  });

  it.each([[['industrial']], [['domestic']], [['domestic', 'industrial']]])('passes itemModes %j through', (itemModes) => {
    expect(identity.registerAppIdentity({...SHED, itemModes}).itemModes).toEqual(itemModes);
    expect(identity.appIdentity().itemModes).toEqual(itemModes);
  });

  it.each([[[]], [['commercial']], [['industrial', 'office']], ['industrial'], [null]])('refuses itemModes %j', (itemModes) => {
    expect(() => identity.registerAppIdentity({...SHED, itemModes})).toThrow(/itemModes lists 'domestic', 'industrial' or both/);
  });
});
