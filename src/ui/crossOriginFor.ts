/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The hosted BLOK.AI page loads its pictures from desktop-kit's local service
 * (http://127.0.0.1:47380/services/<module>/...), another origin. desktop-kit's
 * host turns away a request that carries no Origin header when the browser marks
 * it cross-site, and a plain <img> or new Image() sends none: a picture from
 * another origin needs crossOrigin='anonymous' (an <img> attribute is set before
 * src; for new Image(), set img.crossOrigin before img.src). The same request
 * then also keeps a canvas readable after drawImage.
 *
 * It is not set for everything: in the desktop app the same helpers answer
 * app://local/... addresses whose protocol handler sends no CORS headers, so
 * crossOrigin there would break every picture; a blob: or data: address and a
 * relative one (the page's own origin) need none, and on the local app (the same
 * origin) it is harmless but pointless.
 */

/** The crossOrigin a picture at this address needs on this page: 'anonymous' for an absolute http(s) address of another origin, else undefined (leave it unset). */
export function crossOriginFor(
  url: string | null | undefined,
  pageOrigin: string | undefined = globalThis.location?.origin,
): 'anonymous' | undefined {
  if (!url || !pageOrigin) return undefined;
  let address: URL;
  try {
    address = new URL(url);
  } catch {
    return undefined; // a relative address: the page's own origin
  }
  if (address.protocol !== 'http:' && address.protocol !== 'https:') return undefined;
  return address.origin === pageOrigin ? undefined : 'anonymous';
}
