import {
  map as leafletMap,
  tileLayer,
  type LatLngExpression,
  type Layer,
  type Map as LeafletMap,
  type MapOptions,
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
  options: MapOptions = {},
): LeafletMap {
  const map = leafletMap(element, { ...options, center, zoom });
  tileLayer(TILE_URL, { attribution: TILE_ATTRIBUTION, maxZoom: 19 }).addTo(map);
  return map;
}

/**
 * Keeps one layer on the map per item, by the item's id: removes the layers of items that are
 * gone, updates the ones it has, and adds a layer for each new item. `layers` is the caller's
 * record of what is on the map, kept up to date here.
 */
export function syncLayers<T extends { id: number }, L extends Layer>(
  map: LeafletMap,
  layers: Map<number, L>,
  items: readonly T[],
  draw: { create: (item: T) => L; update: (layer: L, item: T) => void },
): void {
  const ids = new Set(items.map((item) => item.id));
  for (const [id, layer] of layers) {
    if (!ids.has(id)) {
      layer.remove();
      layers.delete(id);
    }
  }
  for (const item of items) {
    const layer = layers.get(item.id);
    if (layer) draw.update(layer, item);
    else layers.set(item.id, draw.create(item).addTo(map));
  }
}
