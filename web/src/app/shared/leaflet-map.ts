import {
  map as leafletMap,
  tileLayer,
  type LatLngExpression,
  type Map as LeafletMap,
} from 'leaflet';

/*
 * One way to make a Leaflet map, for the dispatcher's map and the point picker. OpenStreetMap's
 * free tiles are fine for a low-traffic demo; a real deployment needs a paid tile provider
 * (the spec's rule), which is a change of TILE_URL here.
 */

export const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
export const TILE_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

/** The demo company's town, Stara Zagora: where a map starts when it has nothing to show. */
export const DEFAULT_CENTER: LatLngExpression = [42.4257, 25.6345];
export const DEFAULT_ZOOM = 13;

export function createMap(
  element: HTMLElement,
  center = DEFAULT_CENTER,
  zoom = DEFAULT_ZOOM,
): LeafletMap {
  const map = leafletMap(element, { center, zoom });
  tileLayer(TILE_URL, { attribution: TILE_ATTRIBUTION, maxZoom: 19 }).addTo(map);
  return map;
}
