import { circleMarker, type CircleMarker, type Map as LeafletMap } from 'leaflet';

import { createMap, syncLayers } from './leaflet-map';

interface Dot {
  id: number;
  lat: number;
}

describe('syncLayers', () => {
  let map: LeafletMap;
  let layers: Map<number, CircleMarker>;
  const draw = {
    create: (dot: Dot) => circleMarker([dot.lat, 25.63]),
    update: (layer: CircleMarker, dot: Dot) => layer.setLatLng([dot.lat, 25.63]),
  };

  beforeEach(() => {
    map = createMap(document.createElement('div'));
    layers = new Map();
  });

  afterEach(() => map.remove());

  it('adds a layer per new item, moves the ones it has, and removes the rest', () => {
    syncLayers(
      map,
      layers,
      [
        { id: 1, lat: 42.41 },
        { id: 2, lat: 42.42 },
      ],
      draw,
    );
    const first = layers.get(1)!;
    const second = layers.get(2)!;
    expect(map.hasLayer(first) && map.hasLayer(second)).toBe(true);

    syncLayers(
      map,
      layers,
      [
        { id: 1, lat: 42.43 },
        { id: 3, lat: 42.44 },
      ],
      draw,
    );
    expect(layers.get(1)).toBe(first);
    expect(first.getLatLng().lat).toBe(42.43);
    expect(map.hasLayer(second)).toBe(false);
    expect([...layers.keys()]).toEqual([1, 3]);
    expect(map.hasLayer(layers.get(3)!)).toBe(true);

    syncLayers(map, layers, [], draw);
    expect(layers.size).toBe(0);
    expect(map.hasLayer(first)).toBe(false);
  });
});
