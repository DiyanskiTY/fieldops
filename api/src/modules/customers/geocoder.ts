import type { GeocoderKind, Viewbox } from '../../config.js';

export type { Viewbox };
import { APP_VERSION } from '../../version.js';

export interface Coordinates {
  lat: number;
  lng: number;
}

/**
 * Turns a street address into coordinates. Resolves null when the address is not found;
 * rejects with GeocoderUnavailableError when the service cannot be reached.
 */
export interface Geocoder {
  locate(address: string): Promise<Coordinates | null>;
}

export class GeocoderUnavailableError extends Error {
  override readonly name = 'GeocoderUnavailableError';
}

/** For GEOCODER=off: nothing is ever found, so the dashboard asks for a point on the map. */
export const noGeocoder: Geocoder = { locate: () => Promise.resolve(null) };

interface NominatimPlace {
  lat: string;
  lon: string;
}

const MIN_INTERVAL_MS = 1100; // Nominatim's usage policy: at most one request per second.

/**
 * Street-type words before a street name ("ul. ", "бул. ", "улица "), in Bulgarian and in
 * Latin letters. OpenStreetMap names streets without them, and Nominatim finds nothing for
 * "ul. General Gurko 54" while it finds the house for "General Gurko 54".
 */
const STREET_TYPE =
  /(^|,\s*)(?:ul|ulitsa|ул|улица|bul|bulevard|blvd|бул|булевард)\.?\s+(?=\p{L})/giu;

/** The address as Nominatim finds it best: without street-type words. */
export const searchText = (address: string) => address.replace(STREET_TYPE, '$1');

const TIMEOUT_MS = 5000;

/**
 * OpenStreetMap's Nominatim. Requests are spaced at least a second apart and carry an
 * identifying User-Agent, as its usage policy asks. Searches are limited to Bulgaria.
 */
export interface NominatimOptions {
  baseUrl: string;
  /** The service area: only addresses inside it are found. Null searches all of Bulgaria. */
  viewbox: Viewbox | null;
}

export function createNominatimGeocoder(
  { baseUrl, viewbox }: NominatimOptions,
  fetchFn: typeof fetch = fetch,
): Geocoder {
  let queue: Promise<unknown> = Promise.resolve();
  let lastRequestAt = 0;

  async function request(address: string): Promise<Coordinates | null> {
    const wait = lastRequestAt + MIN_INTERVAL_MS - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    lastRequestAt = Date.now();

    const url = new URL('/search', baseUrl);
    const params = new URLSearchParams({
      q: searchText(address),
      format: 'jsonv2',
      limit: '1',
      countrycodes: 'bg',
    });
    if (viewbox) {
      const { west, south, east, north } = viewbox;
      params.set('viewbox', `${west},${north},${east},${south}`);
      params.set('bounded', '1');
    }
    url.search = params.toString();
    let places: unknown;
    try {
      const response = await fetchFn(url, {
        headers: { 'User-Agent': `FieldOps/${APP_VERSION} (+https://palovtech.com)` },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) throw new Error(`Nominatim answered ${response.status}`);
      places = await response.json();
    } catch (error) {
      throw new GeocoderUnavailableError('The address lookup service is not available', {
        cause: error,
      });
    }
    const [first] = Array.isArray(places) ? (places as NominatimPlace[]) : [];
    if (!first) return null;
    const coordinates = { lat: Number(first.lat), lng: Number(first.lon) };
    return Number.isFinite(coordinates.lat) && Number.isFinite(coordinates.lng)
      ? coordinates
      : null;
  }

  return {
    locate(address) {
      const result = queue.then(() => request(address));
      queue = result.catch(() => undefined);
      return result;
    },
  };
}

export function createGeocoder(config: {
  kind: GeocoderKind;
  nominatimUrl: string;
  viewbox: Viewbox | null;
}): Geocoder {
  return config.kind === 'nominatim'
    ? createNominatimGeocoder({ baseUrl: config.nominatimUrl, viewbox: config.viewbox })
    : noGeocoder;
}
