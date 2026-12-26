/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {useCallback, useEffect, useState} from 'react';
import {Surroundings} from '../../types/surroundings';
import {streetViewBridge} from '../../app/streetViewBridge';
import {loadPanorama, lookUpAddress, StreetViewPanorama} from './panorama';

export type StreetViewState =
  | {status: 'off'}
  | {status: 'looking'}
  | {status: 'none'; reason: string}
  /** Found, and not downloaded: a view that only reports on it asked for no more. */
  | {status: 'found'; date: string | null}
  | {status: 'loading'; date: string | null}
  | {status: 'ready'; panorama: StreetViewPanorama}
  | {status: 'error'; message: string};

export interface UseStreetViewResult {
  /** Whether this build can show Street View at all: the desktop app, or a browser with a Street View web bridge set. */
  available: boolean;
  state: StreetViewState;
  /** Tries again after a failure. */
  retry: () => void;
}

const message = (error: unknown) =>
  (error instanceof Error ? error.message : String(error)).replace(
    /^Error invoking remote method '[^']+': (Error: )?/,
    '',
  );

/**
 * The Street View panorama for the surroundings, when they ask for one.
 * Downloads at most once per address and session, however many views use it.
 * With `download` off it only looks the address up, which is free.
 */
export function useStreetView(
  surroundings: Pick<Surroundings, 'streetView' | 'address'>,
  {download = true, enabled = true}: {download?: boolean; enabled?: boolean} = {},
): UseStreetViewResult {
  const available = Boolean(streetViewBridge());
  const address = surroundings.address.trim();
  const wanted = enabled && available && surroundings.streetView && address !== '';

  const [state, setState] = useState<StreetViewState>({status: 'off'});
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  useEffect(() => {
    if (!wanted) {
      setState({status: 'off'});
      return undefined;
    }
    let live = true;
    setState({status: 'looking'});
    lookUpAddress(address)
      .then((found) => {
        if (!live) return undefined;
        if (!found.found) {
          setState({status: 'none', reason: found.reason});
          return undefined;
        }
        if (!download) {
          setState({status: 'found', date: found.date});
          return undefined;
        }
        setState({status: 'loading', date: found.date});
        return loadPanorama(found.panoId).then((panorama) => {
          if (live) setState({status: 'ready', panorama});
        });
      })
      .catch((error) => {
        if (live) setState({status: 'error', message: message(error)});
      });
    return () => {
      live = false;
    };
  }, [wanted, address, download, attempt]);

  return {available, state, retry};
}
