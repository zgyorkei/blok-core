/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// A picture from another origin needs crossOrigin='anonymous' (the hosted page and
// desktop-kit's local service); the desktop app's app://local, a blob:, a data:, a
// relative and a same-origin address need none.
import {describe, expect, it} from 'vitest';

import {crossOriginFor} from './crossOriginFor';

const HOSTED = 'https://blokai.gykovacszoltan.hu';
const SERVICE = 'http://127.0.0.1:47380/services/blender-jobs/jobs/1/still.png';

describe('crossOriginFor', () => {
  it('asks for anonymous when the hosted page loads from the local service', () => {
    expect(crossOriginFor(SERVICE, HOSTED)).toBe('anonymous');
  });

  it('asks for anonymous for any other absolute http or https origin', () => {
    expect(crossOriginFor('https://cdn.example.com/a.png', HOSTED)).toBe('anonymous');
    expect(crossOriginFor('http://blokai.gykovacszoltan.hu/a.png', HOSTED)).toBe('anonymous');
    expect(crossOriginFor('https://blokai.gykovacszoltan.hu:8443/a.png', HOSTED)).toBe('anonymous');
  });

  it('leaves the desktop app alone: app://local has no CORS headers', () => {
    expect(crossOriginFor('app://local/services/blender-jobs/jobs/1/still.png', 'app://local')).toBeUndefined();
    expect(crossOriginFor('app://local/x.png', HOSTED)).toBeUndefined();
    expect(crossOriginFor(SERVICE, 'app://local')).toBe('anonymous');
  });

  it('leaves a blob: and a data: address alone', () => {
    expect(crossOriginFor('blob:https://blokai.gykovacszoltan.hu/3f2a', HOSTED)).toBeUndefined();
    expect(crossOriginFor('data:image/png;base64,AAAA', HOSTED)).toBeUndefined();
  });

  it('leaves a relative address alone', () => {
    expect(crossOriginFor('/services/blok-plans/plan-jobs/1/walls.png', HOSTED)).toBeUndefined();
    expect(crossOriginFor('plan-jobs/1/walls.png', HOSTED)).toBeUndefined();
    expect(crossOriginFor('', HOSTED)).toBeUndefined();
  });

  it('leaves a same-origin address alone', () => {
    expect(crossOriginFor('https://blokai.gykovacszoltan.hu/services/blok-plans/a.png', HOSTED)).toBeUndefined();
    expect(crossOriginFor('http://127.0.0.1:47380/services/x/a.png', 'http://127.0.0.1:47380')).toBeUndefined();
  });

  it('leaves no address and a page without an origin alone', () => {
    expect(crossOriginFor(undefined, HOSTED)).toBeUndefined();
    expect(crossOriginFor(null, HOSTED)).toBeUndefined();
    expect(crossOriginFor(SERVICE, undefined)).toBeUndefined();
  });

  it('takes the page origin from the running page by default', () => {
    const had = Object.getOwnPropertyDescriptor(globalThis, 'location');
    Object.defineProperty(globalThis, 'location', {value: {origin: HOSTED}, configurable: true, writable: true});
    try {
      expect(crossOriginFor(SERVICE)).toBe('anonymous');
      expect(crossOriginFor('/a.png')).toBeUndefined();
    } finally {
      if (had) Object.defineProperty(globalThis, 'location', had);
      else delete (globalThis as {location?: unknown}).location;
    }
  });
});
