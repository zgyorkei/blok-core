/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {createContext, useContext} from 'react';
import {ClimatePlace} from '../../types/climate';

/**
 * Where the building is on the map, as the address was looked up for the
 * climate (useClimate): for the sun on a day and at an hour. None in the web
 * viewer, which never has the address.
 */
export interface PlaceState {
  place: ClimatePlace | null;
  /** The address is being looked up. */
  loading: boolean;
  /** An address is set, found or not. */
  address: boolean;
  /** Why it was not found, in a sentence. */
  error: string | null;
}

export const PlaceContext = createContext<PlaceState>({place: null, loading: false, address: false, error: null});

export const usePlace = (): PlaceState => useContext(PlaceContext);
