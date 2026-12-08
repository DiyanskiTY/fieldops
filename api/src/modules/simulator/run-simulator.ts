import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Knex } from 'knex';
import { z } from 'zod';
import { API_ROOT } from '../../config.js';
import { addDays, zonedDay, zonedTime } from '../../lib/zoned-time.js';
import type { Logger } from '../../logger.js';
import { activeUsers } from '../auth/users.js';
import type { Shifts } from '../locations/shifts.js';
import { routeBook, type LatLng, type RouteBook } from './simulator-route.js';
import { createSimulator, type JobStop, type SimulatedJobs } from './simulator.js';

/** The committed road paths between the demo's places (npm run simulator:routes makes it). */
export const ROUTES_FILE = path.join(API_ROOT, 'simulator-routes.json');

const point = z.tuple([z.number(), z.number()]).transform(([lat, lng]) => ({ lat, lng }));
const RoutesFile = z.object({ routes: z.array(z.array(point).min(2)) });

/** How often the simulated technicians move on and report where they are. */
const TICK_MS = 5_000;

export function loadRouteBook(file = ROUTES_FILE): RouteBook {
  return routeBook(RoutesFile.parse(JSON.parse(readFileSync(file, 'utf8'))));
}

/** The active technicians among `emails`, and the emails that are not one. */
export async function technicianIds(
  db: Knex,
  emails: readonly string[],
): Promise<{ ids: number[]; missing: string[] }> {
  const rows = await activeUsers(db)
    .whereIn('email', [...emails])
    .andWhere({ role: 'technician' })
    .select('id', 'email');
  const found = new Map(rows.map((row) => [row.email, row.id]));
  return {
    ids: emails.flatMap((email) => found.get(email) ?? []),
    missing: emails.filter((email) => !found.has(email)),
  };
}

/** Open jobs whose window starts today (in the company's time zone), at each job's site. */
export function simulatedJobs(db: Knex, timeZone: string, now = () => new Date()): SimulatedJobs {
  return {
    async openJobsToday(technicianId) {
      const day = zonedDay(now(), timeZone);
      const rows = await db('jobs')
        .join('customers', 'customers.id', 'jobs.customer_id')
        .where('jobs.technician_id', technicianId)
        .whereIn('jobs.status', ['assigned', 'en_route', 'in_progress'])
        .andWhere('jobs.window_start', '>=', zonedTime(day, 0, 0, timeZone))
        .andWhere('jobs.window_start', '<', zonedTime(addDays(day, 1), 0, 0, timeZone))
        .orderBy('jobs.window_start')
        .select<{ id: number; window_start: Date; lat: number; lng: number }[]>(
          'jobs.id',
          'jobs.window_start',
          db.raw('COALESCE(jobs.site_lat, customers.lat) AS lat'),
          db.raw('COALESCE(jobs.site_lng, customers.lng) AS lng'),
        );
      return rows.map((row): JobStop => ({
        jobId: row.id,
        windowStart: row.window_start,
        lat: Number(row.lat),
        lng: Number(row.lng),
      }));
    },
  };
}

export interface RunSimulatorDeps {
  db: Knex;
  shifts: Shifts;
  logger: Logger;
  timeZone: string;
  /** Emails of the technicians to move (SIMULATED_TECHNICIANS). */
  emails: readonly string[];
  depot: LatLng;
}

/**
 * Starts the simulated technicians (the public demo, or a developer who wants the map to move).
 * Resolves with a function that stops them.
 */
export async function runSimulator(deps: RunSimulatorDeps): Promise<() => void> {
  const { db, shifts, logger, timeZone, emails, depot } = deps;
  const { ids, missing } = await technicianIds(db, emails);
  if (missing.length > 0) {
    logger.warn({ missing }, 'SIMULATED_TECHNICIANS names people who are not active technicians');
  }
  const simulator = createSimulator({
    shifts,
    jobs: simulatedJobs(db, timeZone),
    technicianIds: ids,
    routes: loadRouteBook(),
    depot,
    onPlanFailed: (technicianId, error) =>
      logger.warn({ err: error, technicianId }, 'A simulated technician could not read their jobs'),
  });
  let running = false;
  const timer = setInterval(() => {
    // A slow database must not pile ticks up.
    if (running) return;
    running = true;
    simulator
      .tick(new Date())
      .catch((error: unknown) => logger.error({ err: error }, 'The simulator failed a tick'))
      .finally(() => (running = false));
  }, TICK_MS);
  logger.info({ technicians: ids.length }, 'Simulated technicians are on the road');
  return () => clearInterval(timer);
}
