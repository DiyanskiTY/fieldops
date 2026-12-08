import { writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { z } from 'zod';
import { DEMO_CUSTOMERS, DEMO_DEPOT } from '../../db/seeds/demo-data.js';
import { ROUTES_FILE } from './run-simulator.js';
import type { LatLng } from './simulator-route.js';

/*
 * npm run simulator:routes: asks the public OSRM router (router.project-osrm.org, OpenStreetMap's
 * roads) once for the road between every two of the demo's places (the depot and each customer)
 * and writes them to simulator-routes.json, which is committed. Run it again after changing the
 * demo's places. One request a second, as the public server asks.
 */

const OSRM = 'https://router.project-osrm.org/route/v1/driving';
const USER_AGENT = 'FieldOps-demo-route-builder/1.0';

/** The part of OSRM's answer used: the first route's line, as [lng, lat] points. */
const OsrmAnswer = z.object({
  code: z.literal('Ok'),
  routes: z
    .array(
      z.object({
        geometry: z.object({ coordinates: z.array(z.tuple([z.number(), z.number()])).min(2) }),
      }),
    )
    .min(1),
});

const round = (degrees: number) => Math.round(degrees * 1e6) / 1e6;

async function road(from: LatLng, to: LatLng): Promise<[number, number][]> {
  const url = `${OSRM}/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson`;
  const response = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
  if (!response.ok) throw new Error(`OSRM answered ${response.status} for ${url}`);
  // OSRM starts and ends on the nearest road: the path runs from the place itself to the other.
  const [route] = OsrmAnswer.parse(await response.json()).routes;
  const lngLat = route?.geometry.coordinates ?? [];
  const path: [number, number][] = [
    [from.lat, from.lng],
    ...lngLat.map(([lng, lat]): [number, number] => [round(lat), round(lng)]),
    [to.lat, to.lng],
  ];
  return path.filter((p, i) => i === 0 || p[0] !== path[i - 1]?.[0] || p[1] !== path[i - 1]?.[1]);
}

const places: LatLng[] = [DEMO_DEPOT, ...DEMO_CUSTOMERS];
const routes: [number, number][][] = [];
for (const [i, from] of places.entries()) {
  for (const to of places.slice(i + 1)) {
    routes.push(await road(from, to));
    process.stdout.write('.');
    await sleep(1_100);
  }
}
const lines = routes.map((route) => `    ${JSON.stringify(route)}`).join(',\n');
writeFileSync(
  ROUTES_FILE,
  `{\n  "source": "Roads © OpenStreetMap contributors (ODbL), routed by OSRM; made by npm run simulator:routes",\n  "routes": [\n${lines}\n  ]\n}\n`,
);
process.stdout.write(`\nWrote ${routes.length} routes to ${ROUTES_FILE}\n`);
