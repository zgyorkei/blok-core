/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// The model's rules and the Electron side's modules (electron faked, test/electron) need no browser: plain Node.
import {defineConfig} from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    environment: 'node',
    // The browser globals three's loaders need that Node lacks (test/setup/progressEvent.ts).
    setupFiles: ['test/setup/progressEvent.ts'],
  },
});
