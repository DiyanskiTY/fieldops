import { describe, expect, it } from 'vitest';
import {
  distanceMetres,
  drive,
  pathBetween,
  positionAlong,
  routeBook,
  type LatLng,
} from '../../src/modules/simulator/simulator-route.js';

const DEPOT: LatLng = { lat: 42.412334, lng: 25.638974 };
const BAKERY: LatLng = { lat: 42.424626, lng: 25.6305583 };
const ROAD: LatLng[] = [DEPOT, { lat: 42.4185, lng: 25.6389 }, BAKERY];

describe('distanceMetres', () => {
  it('measures along the earth: a degree of latitude is about 111 km', () => {
    expect(distanceMetres({ lat: 0, lng: 0 }, { lat: 1, lng: 0 })).toBeCloseTo(111_195, -1);
    expect(distanceMetres(DEPOT, DEPOT)).toBe(0);
  });
});

describe('a drive along a path', () => {
  const twoLegs = drive([
    { lat: 0, lng: 0 },
    { lat: 0.001, lng: 0 },
    { lat: 0.001, lng: 0.001 },
  ]);

  it('knows its length', () => {
    expect(twoLegs.length).toBeCloseTo(111.2 + 111.2, 0);
  });

  it('is at the start, part way along a leg, at a corner and at the end', () => {
    expect(positionAlong(twoLegs, 0)).toEqual({ lat: 0, lng: 0 });
    const half = positionAlong(twoLegs, twoLegs.length / 4);
    expect(half.lat).toBeCloseTo(0.0005, 6);
    expect(half.lng).toBe(0);
    expect(positionAlong(twoLegs, twoLegs.length / 2).lat).toBeCloseTo(0.001, 6);
    expect(positionAlong(twoLegs, twoLegs.length)).toEqual({ lat: 0.001, lng: 0.001 });
  });

  it('stays at the end once driven past it', () => {
    expect(positionAlong(twoLegs, twoLegs.length * 3)).toEqual({ lat: 0.001, lng: 0.001 });
  });
});

describe('pathBetween', () => {
  const book = routeBook({ routes: [ROAD] });

  it('follows the road between two places it has a route for, either way', () => {
    expect(pathBetween(DEPOT, BAKERY, book)).toEqual({ path: ROAD, byRoad: true });
    expect(pathBetween(BAKERY, DEPOT, book)).toEqual({ path: [...ROAD].reverse(), byRoad: true });
  });

  it('matches places to a few metres: the database rounds coordinates', () => {
    const stored = { lat: 42.4246261, lng: 25.6305579 };
    expect(pathBetween(DEPOT, stored, book).byRoad).toBe(true);
  });

  it('drives in a straight line to a place it has no road for (a customer added later)', () => {
    const elsewhere = { lat: 42.43, lng: 25.65 };
    expect(pathBetween(DEPOT, elsewhere, book)).toEqual({
      path: [DEPOT, elsewhere],
      byRoad: false,
    });
  });
});
