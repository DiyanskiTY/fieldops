import type { Shifts } from '../locations/shifts.js';
import {
  drive,
  pathBetween,
  positionAlong,
  type Drive,
  type LatLng,
  type RouteBook,
} from './simulator-route.js';

/*
 * The demo's simulated technicians (ADR 14): each is on shift all day and does rounds: drives along
 * the roads to the open jobs the dispatcher gave them today, by window, a few minutes at each, back
 * to their spot at the depot for a break, then the next round. So the map is alive whenever a
 * visitor looks, and a job given, moved or taken back shows in the next stop. They never change a
 * job's status: a visitor working the board or the app is never overruled. Driven by tick(),
 * every few seconds (runSimulator), on the clock it is given, so the tests move time by hand.
 */

/** A job a simulated technician drives to. */
export interface JobStop extends LatLng {
  jobId: number;
  windowStart: Date;
}

/** The technician's open jobs today, read again whenever they are ready for the next one. */
export interface SimulatedJobs {
  openJobsToday(technicianId: number): Promise<JobStop[]>;
}

export interface SimulatorDeps {
  shifts: Shifts;
  jobs: SimulatedJobs;
  technicianIds: readonly number[];
  routes: RouteBook;
  /** Where they start the day and go back to. */
  depot: LatLng;
  /** Town driving: about 30 km/h by default. */
  speedMps?: number;
  /** 0 ≤ x < 1, for how long each visit takes (Math.random by default). */
  random?: () => number;
  /** Their jobs could not be read: they stay put and try again at the next tick. */
  onPlanFailed: (technicianId: number, error: unknown) => void;
}

export interface Simulator {
  /** Moves every simulated technician on to `now` and tells the dashboards where they are. */
  tick(now: Date): Promise<void>;
}

const MINUTE_MS = 60_000;
/** A visit takes 4 to 8 minutes; with nothing to do, the next look at the jobs is a minute later. */
const VISIT_MS = { min: 4 * MINUTE_MS, max: 8 * MINUTE_MS };
/** The break at the depot between two rounds. */
const BREAK_MS = { min: 10 * MINUTE_MS, max: 20 * MINUTE_MS };
const IDLE_MS = MINUTE_MS;
/** About 28 m between parking spots at the depot: each technician is a marker of their own. */
const PARKING_STEP_DEG = 0.00025;
/** They leave the depot this far apart at the start, so they do not drive as one marker. */
const STAGGER_MS = 2 * MINUTE_MS;

/** What a technician is doing: on the way somewhere, or there until a time. */
type Activity =
  | { kind: 'driving'; drive: Drive; travelled: number; jobId: number | null }
  | { kind: 'staying'; at: LatLng; until: number };

interface Technician {
  id: number;
  activity: Activity;
  /** Their spot at the depot. */
  parking: LatLng;
  /** Jobs visited in this round. */
  visited: Set<number>;
}

export function createSimulator({
  shifts,
  jobs,
  technicianIds,
  routes,
  depot,
  speedMps = 8.3,
  random = Math.random,
  onPlanFailed,
}: SimulatorDeps): Simulator {
  let last: number | null = null;
  const technicians: Technician[] = technicianIds.map((id, index) => ({
    id,
    activity: { kind: 'staying', at: depot, until: 0 },
    parking: { lat: depot.lat + index * PARKING_STEP_DEG, lng: depot.lng },
    visited: new Set(),
  }));

  const positionOf = (activity: Activity): LatLng =>
    activity.kind === 'driving' ? positionAlong(activity.drive, activity.travelled) : activity.at;

  const sameSpot = (a: LatLng, b: LatLng) => a.lat === b.lat && a.lng === b.lng;
  const between = ({ min, max }: { min: number; max: number }) => min + random() * (max - min);

  /**
   * On the way from here to there, by road where the routes have one. A parking spot is the
   * depot's, a few metres off it: it takes the depot's roads, with the short step to the spot.
   */
  function driveTo(technician: Technician, to: LatLng, jobId: number | null): Activity {
    const from = positionOf(technician.activity);
    const place = (spot: LatLng) => (sameSpot(spot, technician.parking) ? depot : spot);
    const way = [from, ...pathBetween(place(from), place(to), routes).path, to]
      .map(({ lat, lng }) => ({ lat, lng }))
      .filter((point, i, all) => {
        const previous = all[i - 1];
        return previous === undefined || !sameSpot(point, previous);
      });
    return { kind: 'driving', drive: drive(way), travelled: 0, jobId };
  }

  /** Where to go once a stay is over: the round's next job by window, else back to the depot for a break. */
  async function next(technician: Technician, now: number): Promise<Activity> {
    const here = positionOf(technician.activity);
    const open = await jobs.openJobsToday(technician.id);
    const job = open
      .filter((stop) => !technician.visited.has(stop.jobId))
      .sort((a, b) => a.windowStart.getTime() - b.windowStart.getTime())[0];
    if (job) return driveTo(technician, job, job.jobId);
    if (!sameSpot(here, technician.parking)) return driveTo(technician, technician.parking, null);
    // At the depot with the round done: a break, then the same day's jobs again.
    technician.visited.clear();
    const rest = open.length === 0 ? IDLE_MS : between(BREAK_MS);
    return { kind: 'staying', at: technician.parking, until: now + rest };
  }

  async function move(technician: Technician, now: number, elapsed: number): Promise<void> {
    const { activity } = technician;
    if (activity.kind === 'driving') {
      const travelled = activity.travelled + (speedMps * elapsed) / 1000;
      if (travelled < activity.drive.length) {
        technician.activity = { ...activity, travelled };
        return;
      }
      if (activity.jobId !== null) technician.visited.add(activity.jobId);
      const visit = between(VISIT_MS);
      const arrived = positionAlong(activity.drive, activity.drive.length);
      technician.activity = {
        kind: 'staying',
        at: arrived,
        until: activity.jobId === null ? now + IDLE_MS : now + visit,
      };
      return;
    }
    if (now < activity.until) return;
    try {
      technician.activity = await next(technician, now);
    } catch (error) {
      onPlanFailed(technician.id, error);
    }
  }

  return {
    async tick(now) {
      const time = now.getTime();
      const elapsed = last === null ? 0 : Math.max(0, time - last);
      if (last === null) {
        technicians.forEach((technician, index) => {
          technician.activity = {
            kind: 'staying',
            at: technician.parking,
            until: time + index * STAGGER_MS,
          };
        });
      }
      last = time;
      await Promise.all(
        technicians.map(async (technician) => {
          await move(technician, time, elapsed);
          // Starting a shift that is on changes nothing; after an API restart it starts it again.
          shifts.start(technician.id);
          shifts.report(technician.id, { ...positionOf(technician.activity), accuracy: 10 });
        }),
      );
    },
  };
}
