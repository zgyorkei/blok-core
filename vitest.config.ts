/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// The model's rules need no browser: plain Node.
import {defineConfig} from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});
