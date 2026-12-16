/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The Vite plugin that records which npm packages the renderer bundle is made
 * of (build/vite-licenses.mjs). Typed without Vite itself, which blok-core does
 * not depend on; the shape fits Vite's Plugin.
 */
export interface ThirdPartyLicencesPlugin {
  name: string;
  apply: 'build';
  generateBundle(options: unknown, bundle: Record<string, unknown>): void;
}

export function thirdPartyLicences(): ThirdPartyLicencesPlugin;
