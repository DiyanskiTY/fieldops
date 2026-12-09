import { describe, expect, it } from 'vitest';
import type { Reading, Shifts } from '../../src/modules/locations/shifts.js';
import {
  createSimulator,
  type JobStop,
  type SimulatedJobs,
} from '../../src/modules/simulator/simulator.js';
import { routeBook, type LatLng } from '../../src/modules/simulator/simulator-route.js';

const DEPOT: LatLng = { lat: 42.412334, lng: 25.638974 };
const BAKERY: LatLng = { lat: 42.424626, lng: 25.6305583 };
const HOTEL: LatLng = { lat: 42.4226624, lng: 25.6259066 };
const ROAD: LatLng[] = [DEPOT, { lat: 42.4185, lng: 25.6389 }, BAKERY];

const SECOND = 1000;
const MINUTE = 60 * SECOND;

/** Records what the simulator does to the shifts, as the dashboards would see it. */
function recordingShifts() {
  const started: number[] = [];
  const positions = new Map<number, Reading[]>();
  const shifts: Shifts = {
    start: (id) => void (started.includes(id) || started.push(id)),
    stop: () => undefined,
    report: (id, reading) => void positions.set(id, [...(positions.get(id) ?? []), reading]),
    onShift: (id) => started.includes(id),
  };
  const last = (id: number) => positions.get(id)?.at(-1);
  return { shifts, started, positions, last };
}

/** Each technician's open jobs today, as the test changes them. */
function jobsOf(byTechnician: Record<number, JobStop[]>): SimulatedJobs & {
  byTechnician: Record<number, JobStop[]>;
} {
  return {
    byTechnician,
    openJobsToday: (technicianId) => Promise.resolve(byTechnician[technicianId] ?? []),
  };
}

const stop = (jobId: number, at: LatLng, hour: number): JobStop => ({
  jobId,
  ...at,
  windowStart: new Date(Date.UTC(2026, 11, 8, hour - 2)),
});

/** A simulator on a clock the test moves, 10 m/s, and the shortest wait at each job. */
function simulator(jobs: SimulatedJobs, technicianIds = [2, 3]) {
  const recorded = recordingShifts();
  const failures: number[] = [];
  const sim = createSimulator({
    shifts: recorded.shifts,
    jobs,
    technicianIds,
    routes: routeBook({ routes: [ROAD] }),
    depot: DEPOT,
    speedMps: 10,
    random: () => 0,
    onPlanFailed: (technicianId) => failures.push(technicianId),
  });
  let now = Date.UTC(2026, 11, 8, 8);
  const run = async (ms: number, every = 5 * SECOND) => {
    for (let passed = 0; passed < ms; passed += every) {
      now += every;
      await sim.tick(new Date(now));
    }
  };
  return { ...recorded, failures, sim, tick: () => sim.tick(new Date(now)), run };
}

const near = (a: Reading | undefined, b: LatLng) =>
  a !== undefined && Math.abs(a.lat - b.lat) < 1e-6 && Math.abs(a.lng - b.lng) < 1e-6;

describe('simulator', () => {
  it('puts each listed technician on shift at the depot, and no one else', async () => {
    const { started, last, positions, tick } = simulator(jobsOf({}), [2, 3]);
    await tick();
    expect([...started].sort()).toEqual([2, 3]);
    expect(near(last(2), DEPOT)).toBe(true);
    expect(positions.has(4)).toBe(false);
  });

  it('parks each technician on a spot of their own, and they leave one after another', async () => {
    const jobs = jobsOf({ 2: [stop(11, BAKERY, 9)], 3: [stop(12, BAKERY, 9)] });
    const { last, positions, tick, run } = simulator(jobs, [2, 3]);
    await tick();
    const parked = positions.get(3)?.[0];
    expect(parked && !near(parked, DEPOT)).toBe(true);

    await run(MINUTE);
    expect(near(last(2), DEPOT)).toBe(false);
    expect(parked && near(last(3), parked)).toBe(true);
    await run(2 * MINUTE);
    expect(parked && near(last(3), parked)).toBe(false);
  });

  it('drives to the first job by window along the road, and stays there a while', async () => {
    const jobs = jobsOf({ 2: [stop(12, HOTEL, 14), stop(11, BAKERY, 9)] });
    const { last, positions, tick, run } = simulator(jobs, [2]);
    await tick();

    await run(60 * SECOND);
    const onTheWay = last(2);
    expect(near(onTheWay, DEPOT) || near(onTheWay, BAKERY)).toBe(false);
    // Along the road's first leg: the road goes north first, so the longitude has barely moved.
    expect(onTheWay?.lng).toBeCloseTo(DEPOT.lng, 3);

    // About 1.7 km of road at 10 m/s: there in under 3 minutes.
    await run(3 * MINUTE);
    expect(near(last(2), BAKERY)).toBe(true);
    const arrived = positions.get(2)?.length ?? 0;
    await run(2 * MINUTE);
    expect(
      positions
        .get(2)
        ?.slice(arrived)
        .every((p) => near(p, BAKERY)),
    ).toBe(true);
  });

  it("drives the depot's roads from a parking spot off the depot, and back to that spot", async () => {
    // Technician 3 parks about 28 m north of the depot and leaves 2 minutes after technician 2.
    const jobs = jobsOf({ 3: [stop(11, BAKERY, 9)] });
    const { last, positions, tick, run } = simulator(jobs, [2, 3]);
    await tick();
    const parked = positions.get(3)?.[0];

    await run(2 * MINUTE + 60 * SECOND);
    const onTheWay = last(3);
    expect(parked && (near(onTheWay, parked) || near(onTheWay, BAKERY))).toBe(false);
    // On the road north out of the depot, not on a straight line across town to the bakery.
    expect(onTheWay?.lng).toBeCloseTo(DEPOT.lng, 3);

    // There by about 3 minutes, 4 minutes on site, then back along the road to its own spot.
    await run(4 * MINUTE);
    expect(near(last(3), BAKERY)).toBe(true);
    await run(3 * MINUTE + 30 * SECOND);
    expect(last(3)?.lng).toBeCloseTo(DEPOT.lng, 3);
    await run(2 * MINUTE);
    expect(parked && near(last(3), parked)).toBe(true);
  });

  it('goes on to the next job after the wait, then back to the depot', async () => {
    const jobs = jobsOf({ 2: [stop(11, BAKERY, 9), stop(12, HOTEL, 14)] });
    const { last, tick, run } = simulator(jobs, [2]);
    await tick();
    // About 1.7 km of road at 10 m/s, then 4 minutes at the bakery.
    await run(4 * MINUTE);
    expect(near(last(2), BAKERY)).toBe(true);

    await run(4 * MINUTE);
    expect(near(last(2), HOTEL)).toBe(true);

    // Back about 6 minutes later, for a break of at least 10.
    await run(8 * MINUTE);
    expect(near(last(2), DEPOT)).toBe(true);
  });

  it('picks up a job the dispatcher gives the technician later', async () => {
    const jobs = jobsOf({});
    const { last, tick, run } = simulator(jobs, [2]);
    await tick();
    await run(5 * MINUTE);
    expect(near(last(2), DEPOT)).toBe(true);

    jobs.byTechnician[2] = [stop(11, BAKERY, 9)];
    await run(5 * MINUTE);
    expect(near(last(2), BAKERY)).toBe(true);
  });

  it('after a round and a break at the depot, does the round again, all day', async () => {
    const jobs = jobsOf({ 2: [stop(11, BAKERY, 9)] });
    const { last, tick, run } = simulator(jobs, [2]);
    await tick();
    // There by about 3 minutes, 4 minutes on site, back by about 10, then at least 10 minutes' break.
    await run(12 * MINUTE);
    expect(near(last(2), DEPOT)).toBe(true);

    await run(12 * MINUTE);
    expect(near(last(2), BAKERY)).toBe(true);
  });

  it('stays put when the jobs cannot be read, and says so', async () => {
    const jobs = jobsOf({ 2: [stop(11, BAKERY, 9)] });
    const { last, failures, tick, run } = simulator(jobs, [2]);
    await tick();
    await run(12 * MINUTE);

    jobs.openJobsToday = () => Promise.reject(new Error('database down'));
    await run(10 * MINUTE);
    expect(near(last(2), DEPOT)).toBe(true);
    expect(failures.length).toBeGreaterThan(0);
  });
});
