import { rm } from 'node:fs/promises';
import path from 'node:path';
import type { Knex } from 'knex';
import sharp from 'sharp';
import { insertedId } from '../../lib/db-errors.js';
import {
  claimUploadDir,
  createFileStore,
  FILE_KINDS,
  newFileRef,
  storedPath,
} from '../../modules/files/file-store.js';
import { hashPassword } from '../../lib/password.js';
import { addDays, zonedDay, zonedTime } from '../../lib/zoned-time.js';
import { TRANSITIONS } from '../../modules/workflow/workflow.js';
import type { JobAction, JobEventKind, JobStatus, UserRole } from '../types.js';
import {
  DEMO_CUSTOMERS,
  DEMO_DISPATCHER,
  DEMO_JOBS,
  DEMO_TECHNICIANS,
  DEMO_TIME_ZONE,
} from './demo-data.js';

/** Every table, children first, so they can be emptied in this order. */
const TABLES = ['devices', 'job_reports', 'job_photos', 'job_events', 'jobs', 'customers', 'users'];

/** The status changes that bring a new job to each status, in order. */
const HISTORY: Record<JobStatus, readonly JobAction[]> = {
  new: [],
  assigned: ['assign'],
  en_route: ['assign', 'start'],
  in_progress: ['assign', 'start', 'arrive'],
  done: ['assign', 'start', 'arrive', 'complete'],
  cancelled: ['cancel'],
};

/** Minutes from the window start at which each step happened. */
const STEP_OFFSET_MINUTES: Record<JobAction | 'create', number> = {
  create: -180,
  assign: -170,
  unassign: -165,
  cancel: -60,
  start: -25,
  arrive: 0,
  complete: 70,
};

export interface DemoSeedOptions {
  demoPassword: string;
  /** Where the job files go; the seed empties its photos, signatures and reports first. */
  uploadDir: string;
  /** The database being loaded: the upload folder must be its own (claimUploadDir). */
  database: string;
  /** "Today" for the demo: jobs are placed on the day before, this day and the day after. */
  now?: Date;
}

export interface DemoSeedSummary {
  users: number;
  customers: number;
  jobs: number;
  reports: number;
}

/** A made-up signature: a stroke whose shape differs per job, as a transparent PNG. */
function demoSignature(seed: number): Promise<Buffer> {
  const y = (n: number) => 40 + ((seed * 37 + n * 53) % 120);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="200"><path d="M30 ${y(1)} C 160 ${y(2)}, 220 ${y(3)}, 300 ${y(4)} S 470 ${y(5)}, 570 ${y(6)}" stroke="#1a1a2e" stroke-width="5" fill="none" stroke-linecap="round"/></svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

/** The entry at an index the demo data refers to; a wrong index is a bug in demo-data.ts. */
function pick<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`Demo data refers to a missing entry ${index}`);
  return item;
}

const emailFor = (name: string) =>
  `${name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.|\.$/g, '')}@example.com`;

/**
 * Empties every table and loads the demo company. Deterministic apart from the dates. Nothing
 * is dated after `now`: a step that would lie in the future is dated `now` instead.
 */
export async function runDemoSeed(db: Knex, options: DemoSeedOptions): Promise<DemoSeedSummary> {
  const passwordHash = await hashPassword(options.demoPassword);
  // Before anything is emptied: the folder may hold another database's files.
  claimUploadDir(options.uploadDir, options.database);
  const files = createFileStore(options.uploadDir);
  await Promise.all(
    FILE_KINDS.map((kind) =>
      rm(path.join(options.uploadDir, kind), { recursive: true, force: true }),
    ),
  );
  let reports = 0;
  const now = options.now ?? new Date();
  const today = zonedDay(now, DEMO_TIME_ZONE);

  await db.transaction(async (trx) => {
    for (const table of TABLES) await trx(table).del();

    const addUser = async (user: { name: string; email: string }, role: UserRole) =>
      insertedId(await trx('users').insert({ ...user, password_hash: passwordHash, role }));
    const dispatcherId = await addUser(DEMO_DISPATCHER, 'dispatcher');
    const technicianIds: number[] = [];
    for (const technician of DEMO_TECHNICIANS) {
      technicianIds.push(await addUser(technician, 'technician'));
    }

    const customerIds: number[] = [];
    for (const customer of DEMO_CUSTOMERS) {
      customerIds.push(
        insertedId(await trx('customers').insert({ ...customer, email: emailFor(customer.name) })),
      );
    }

    for (const job of DEMO_JOBS) {
      const start = zonedTime(addDays(today, job.day), job.hour, 0, DEMO_TIME_ZONE);
      const at = (step: JobAction | 'create') =>
        new Date(Math.min(start.getTime() + STEP_OFFSET_MINUTES[step] * 60_000, now.getTime()));
      const technicianId = job.technician === null ? null : pick(technicianIds, job.technician);
      const steps = HISTORY[job.status];
      const actorFor = (by: UserRole) => {
        if (by === 'dispatcher') return dispatcherId;
        if (technicianId === null) {
          throw new Error(`Demo job "${job.title}" needs a technician to be ${job.status}`);
        }
        return technicianId;
      };

      const jobId = insertedId(
        await trx('jobs').insert({
          customer_id: pick(customerIds, job.customer),
          technician_id: technicianId,
          title: job.title,
          description: job.description,
          window_start: start,
          window_end: new Date(start.getTime() + 2 * 60 * 60_000),
          priority: job.priority,
          status: job.status,
          created_by: dispatcherId,
          created_at: at('create'),
          updated_at: at(steps.at(-1) ?? 'create'),
        }),
      );

      const event = (
        kind: JobEventKind,
        from: JobStatus | null,
        to: JobStatus,
        userId: number,
      ) => ({
        job_id: jobId,
        kind,
        from_status: from,
        to_status: to,
        user_id: userId,
        technician_id: kind === 'assign' ? technicianId : null,
        created_at: at(kind === 'create' ? 'create' : kind),
      });
      const events = [event('create', null, 'new', dispatcherId)];
      let status: JobStatus = 'new';
      for (const action of steps) {
        const { to, by } = TRANSITIONS[action];
        events.push(event(action, status, to, actorFor(by)));
        status = to;
      }
      await trx('job_events').insert(events);

      if (job.status === 'done') {
        // Signed and emailed at completion; the PDF is made by the reports sweep (seed.ts).
        const signature = newFileRef('signatures', jobId, 'png');
        await files.save(signature, await demoSignature(jobId));
        await trx('job_reports').insert({
          job_id: jobId,
          notes: job.notes ?? null,
          signer_name: pick(DEMO_CUSTOMERS, job.customer).name,
          signature_path: storedPath(signature),
          completed_at: at('complete'),
          emailed_at: at('complete'),
        });
        reports++;
      }
    }
  });

  return {
    users: 1 + DEMO_TECHNICIANS.length,
    customers: DEMO_CUSTOMERS.length,
    jobs: DEMO_JOBS.length,
    reports,
  };
}
