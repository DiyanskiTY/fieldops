/*
 * Driving along roads, for the demo's simulated technicians: road paths between known places,
 * and where a drive along one has got to. Pure.
 */

export interface LatLng {
  lat: number;
  lng: number;
}

/** Road paths by the places they join, one direction each (the other way is the reverse). */
export type RouteBook = ReadonlyMap<string, readonly LatLng[]>;

/** A path to drive, measured once. */
export interface Drive {
  path: readonly LatLng[];
  /** Metres from the start to each point of the path. */
  at: readonly number[];
  /** Metres from the start to the end. */
  length: number;
}

const EARTH_RADIUS_M = 6_371_000;
const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** Great-circle distance (haversine). */
export function distanceMetres(a: LatLng, b: LatLng): number {
  const dLat = radians(b.lat - a.lat);
  const dLng = radians(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

export function drive(path: readonly LatLng[]): Drive {
  const at = [0];
  for (let i = 1; i < path.length; i++) {
    const from = path[i - 1];
    const to = path[i];
    at.push((at[i - 1] ?? 0) + (from && to ? distanceMetres(from, to) : 0));
  }
  return { path, at, length: at.at(-1) ?? 0 };
}

/** Where the drive is after `metres` (at the end once past it). */
export function positionAlong({ path, at }: Drive, metres: number): LatLng {
  const end = path.at(-1);
  if (!end) throw new Error('A drive needs at least one point');
  const leg = at.findIndex((start, i) => metres < (at[i + 1] ?? -Infinity) && metres >= start);
  const from = path[leg];
  const to = path[leg + 1];
  const legStart = at[leg];
  const legEnd = at[leg + 1];
  if (leg < 0 || !from || !to || legStart === undefined || legEnd === undefined) return end;
  const share = (metres - legStart) / (legEnd - legStart);
  return {
    lat: from.lat + (to.lat - from.lat) * share,
    lng: from.lng + (to.lng - from.lng) * share,
  };
}

/** A place to about a metre: coordinates read back from the database are rounded. */
const placeKey = ({ lat, lng }: LatLng) => `${lat.toFixed(5)},${lng.toFixed(5)}`;
const routeKey = (from: LatLng, to: LatLng) => `${placeKey(from)}>${placeKey(to)}`;

/** The book of a routes file: each path joins its first point and its last. */
export function routeBook({ routes }: { routes: readonly (readonly LatLng[])[] }): RouteBook {
  const book = new Map<string, readonly LatLng[]>();
  for (const path of routes) {
    const first = path[0];
    const last = path.at(-1);
    if (first && last) book.set(routeKey(first, last), path);
  }
  return book;
}

/**
 * The road from one place to another when the book has it, either way; otherwise a straight
 * line (a place added after the routes were made, such as a customer a demo visitor created).
 */
export function pathBetween(
  from: LatLng,
  to: LatLng,
  book: RouteBook,
): { path: readonly LatLng[]; byRoad: boolean } {
  const road = book.get(routeKey(from, to));
  if (road) return { path: road, byRoad: true };
  const back = book.get(routeKey(to, from));
  if (back) return { path: [...back].reverse(), byRoad: true };
  return { path: [from, to], byRoad: false };
}
