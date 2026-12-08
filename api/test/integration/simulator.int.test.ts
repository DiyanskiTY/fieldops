import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEMO_CUSTOMERS, DEMO_DEPOT } from '../../src/db/seeds/demo-data.js';
import {
  loadRouteBook,
  simulatedJobs,
  technicianIds,
} from '../../src/modules/simulator/run-simulator.js';
import { pathBetween } from '../../src/modules/simulator/simulator-route.js';
import {
  closeApiFixture,
  SEED_NOW,
  startApiFixture,
  TECH_EMAILS,
  type ApiFixture,
} from './api-fixture.js';

let fx: ApiFixture;
let ids: Map<string, number>;

beforeAll(async () => {
  fx = await startApiFixture();
  const rows = await fx.db('users').select<{ id: number; email: string }[]>('id', 'email');
  ids = new Map(rows.map((row) => [row.email, row.id]));
});
afterAll(async () => {
  await closeApiFixture(fx);
});

const idOf = (email: string) => {
  const id = ids.get(email);
  if (id === undefined) throw new Error(`No user ${email}`);
  return id;
};

describe('the simulator in the API', () => {
  it('finds the simulated technicians by email, and leaves out anyone else', async () => {
    const found = await technicianIds(fx.db, [
      TECH_EMAILS[1],
      'nobody@fieldops.local',
      'dispatcher@fieldops.local',
    ]);
    expect(found).toEqual({
      ids: [idOf(TECH_EMAILS[1])],
      missing: ['nobody@fieldops.local', 'dispatcher@fieldops.local'],
    });
  });

  it("reads a technician's open jobs today, at each job's site", async () => {
    const jobs = simulatedJobs(fx.db, 'Europe/Sofia', () => SEED_NOW);
    const stops = await jobs.openJobsToday(idOf(TECH_EMAILS[1]));
    // tech2 today: the hotel (in progress) and the pharmacy (assigned); tomorrow's job is not today.
    expect(stops.map(({ lat, lng }) => ({ lat, lng }))).toEqual(
      [DEMO_CUSTOMERS[1], DEMO_CUSTOMERS[4]].map((c) => ({ lat: c?.lat, lng: c?.lng })),
    );
    expect(stops.every((stop) => stop.windowStart instanceof Date)).toBe(true);
  });

  it('leaves out finished jobs', async () => {
    const jobs = simulatedJobs(fx.db, 'Europe/Sofia', () => SEED_NOW);
    // tech1 today: the bakery is done, the house on Hristo Botev is assigned.
    const stops = await jobs.openJobsToday(idOf(TECH_EMAILS[0]));
    expect(stops.map(({ lat }) => lat)).toEqual([DEMO_CUSTOMERS[3]?.lat]);
  });

  it('drives along the roads of the committed routes between the depot and every demo customer', () => {
    const book = loadRouteBook();
    for (const customer of DEMO_CUSTOMERS) {
      expect(pathBetween(DEMO_DEPOT, customer, book).byRoad, customer.name).toBe(true);
      expect(
        pathBetween(customer, DEMO_CUSTOMERS[0] ?? customer, book).byRoad ||
          customer === DEMO_CUSTOMERS[0],
      ).toBe(true);
    }
  });
});
