import type { LocatedBy } from '../../db/types.js';
import { HttpError, validationError } from '../../lib/http-error.js';
import { GeocoderUnavailableError, type Coordinates, type Geocoder } from './geocoder.js';

/** Where an address is on the map, and how that was found. */
export interface Placed extends Coordinates {
  locatedBy: LocatedBy;
}

/** The request's names for the address and its point, for the error messages. */
export interface AddressFields {
  /** e.g. "address" */
  address: string;
  /** e.g. "lat and lng" */
  point: string;
}

/**
 * Puts an address on the map: at the point set on the map when one was sent, else where the
 * address is looked up. A customer's address and a job's own address are placed the same way.
 * 400 on the address field when the lookup cannot find it, 503 when the lookup is down: the
 * client can send the point instead.
 */
export async function placeAddress(
  geocoder: Geocoder,
  address: string,
  point: Partial<Coordinates>,
  fields: AddressFields,
): Promise<Placed> {
  if (point.lat !== undefined && point.lng !== undefined) {
    return { lat: point.lat, lng: point.lng, locatedBy: 'map' };
  }
  let found: Coordinates | null;
  try {
    found = await geocoder.locate(address);
  } catch (error) {
    if (error instanceof GeocoderUnavailableError) {
      throw new HttpError(
        503,
        'UPSTREAM_UNAVAILABLE',
        `${error.message}; send ${fields.point} instead`,
      );
    }
    throw error;
  }
  if (!found) {
    throw validationError([
      { field: fields.address, message: `could not be found on the map; send ${fields.point}` },
    ]);
  }
  return { ...found, locatedBy: 'address' };
}
