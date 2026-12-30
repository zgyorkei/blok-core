/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Loaded before every spec file (vitest.config.ts, setupFiles). Node has no `ProgressEvent`, a browser global, and
// three's FileLoader raises one for each chunk of a body it reads as it streams in (a fetched file, a data: URL), so
// the loader's promise rejected with "ProgressEvent is not defined" and a spec that loads a model through it never
// saw the model (BLOK.CORE.TEST.PROGRESSEVENT). The page and the desktop app's window have the real one; this is only
// the stand-in the tests' Node lacks, with the fields the loader sets.
if (typeof globalThis.ProgressEvent === 'undefined') {
  class ProgressEventStandIn extends Event {
    readonly lengthComputable: boolean;
    readonly loaded: number;
    readonly total: number;

    constructor(type: string, init: ProgressEventInit = {}) {
      super(type, init);
      this.lengthComputable = init.lengthComputable ?? false;
      this.loaded = init.loaded ?? 0;
      this.total = init.total ?? 0;
    }
  }
  Object.defineProperty(globalThis, 'ProgressEvent', {value: ProgressEventStandIn, writable: true, configurable: true});
}
