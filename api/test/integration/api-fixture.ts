import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Express } from 'express';
import type { Knex } from 'knex';
import request from 'supertest';
import { expect } from 'vitest';
import { createApp, type AppDeps } from '../../src/app.js';
import type { Config } from '../../src/config.js';
import type { UserRole } from '../../src/db/types.js';
import { createDb } from '../../src/db/knex.js';
import { migratorConfig } from '../../src/db/migrations/index.js';
import { runDemoSeed } from '../../src/db/seeds/demo-seed.js';
import { createLogger } from '../../src/logger.js';
import type { Coordinates, Geocoder } from '../../src/modules/customers/geocoder.js';
import type { AuthUser } from '../../src/modules/auth/require-auth.js';
import { createLocationTracker } from '../../src/modules/locations/location-tracker.js';
import { createReports, type Reports } from '../../src/modules/reports/reports.js';
import {
  recordingMailer,
  recordingPushSender,
  type RecordingMailer,
  type RecordingPushSender,
} from '../support/fakes.js';
import { loadTestConfig } from './test-db.js';

export const DEMO_PASSWORD = 'demo1234';
export const DISPATCHER_EMAIL = 'dispatcher@fieldops.local';
export const TECH_EMAILS = [
  'tech1@fieldops.local',
  'tech2@fieldops.local',
  'tech3@fieldops.local',
] as const;
/** "Today" for the seeded jobs, so every run sees the same dates. */
export const SEED_NOW = new Date('2026-03-10T10:00:00Z');

/** Addresses the fake geocoder knows; anything else is "not found". */
export const KNOWN_ADDRESSES: Record<string, Coordinates> = {
  'ul. Test 1, Stara Zagora': { lat: 42.42, lng: 25.63 },
  'ul. Test 2, Stara Zagora': { lat: 42.43, lng: 25.64 },
};

/** A geocoder from a fixed table; `calls` records what it was asked. */
export function fakeGeocoder(): Geocoder & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    locate(address) {
      calls.push(address);
      return Promise.resolve(KNOWN_ADDRESSES[address] ?? null);
    },
  };
}

export interface ApiFixture {
  app: Express;
  db: Knex;
  config: Config;
  /** What the app was built with (fakes for the outside services). */
  deps: AppDeps;
  mailer: RecordingMailer;
  /** The app's reports, which send through the mailer above. */
  reports: Reports;
  push: RecordingPushSender;
  /** The temporary UPLOAD_DIR, removed by close(). */
  uploadDir: string;
  close(): Promise<void>;
}

/**
 * The real app on the test database, freshly migrated and loaded with the demo data, with
 * files in a temporary UPLOAD_DIR and fakes for email and push. The login limit is raised so
 * tests can sign in as often as they need.
 */
export async function startApiFixture(overrides: Partial<AppDeps> = {}): Promise<ApiFixture> {
  const uploadDir = await mkdtemp(path.join(tmpdir(), 'fieldops-int-'));
  const config = loadTestConfig({ uploadDir });
  const db = createDb(config);
  try {
    await db.migrate.latest(migratorConfig);
    await runDemoSeed(db, {
      demoPassword: DEMO_PASSWORD,
      now: SEED_NOW,
      uploadDir,
      database: config.db.database,
    });
  } catch (error) {
    await db.destroy();
    await rm(uploadDir, { recursive: true, force: true });
    throw error;
  }
  const logger = createLogger(config);
  const mailer = recordingMailer();
  const reports = createReports({ db, config, logger, mailer });
  const push = recordingPushSender();
  const deps: AppDeps = {
    config,
    db,
    logger,
    geocoder: fakeGeocoder(),
    loginRateLimit: { limit: 10_000 },
    reports,
    pushSender: push,
    locations: createLocationTracker(),
    ...overrides,
  };
  return {
    app: createApp(deps),
    db,
    config,
    deps,
    mailer,
    reports,
    push,
    uploadDir,
    async close() {
      await db.destroy();
      await rm(uploadDir, { recursive: true, force: true });
    },
  };
}

/**
 * Another app on the fixture's database and files, with some dependencies replaced, without
 * loading the demo data again (which would give the users new ids and void the tokens of the
 * first app).
 */
export function appWith(fixture: ApiFixture, overrides: Partial<AppDeps>): Express {
  return createApp({ ...fixture.deps, ...overrides });
}

/** A job of the fixture's first customer that the technician has started and arrived at. */
export async function inProgressJob(
  fixture: ApiFixture,
  dispatcher: SignedIn,
  technician: SignedIn,
  title = 'Job in progress',
): Promise<{ id: number; customerEmail: string | null }> {
  const customer = await fixture
    .db('customers')
    .orderBy('id')
    .first<{ id: number; email: string | null }>();
  const created = await request(fixture.app).post('/api/jobs').set(dispatcher.auth).send({
    customerId: customer.id,
    title,
    windowStart: '2026-03-10T09:00:00Z',
    windowEnd: '2026-03-10T11:00:00Z',
  });
  expect(created.status, 'create the job').toBe(201);
  const id = (created.body as { id: number }).id;
  const steps: [SignedIn, object][] = [
    [dispatcher, { action: 'assign', technicianId: technician.user.id }],
    [technician, { action: 'start' }],
    [technician, { action: 'arrive' }],
  ];
  for (const [who, body] of steps) {
    const res = await request(fixture.app).post(`/api/jobs/${id}/actions`).set(who.auth).send(body);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  }
  return { id, customerEmail: customer.email };
}

/** For afterAll: closes the fixture if beforeAll got as far as starting it. */
export async function closeApiFixture(fixture: ApiFixture | undefined): Promise<void> {
  await fixture?.close();
}

export interface SignedIn {
  auth: { Authorization: string };
  user: AuthUser;
}

/** Signs in through the API. */
export async function signIn(app: Express, email: string): Promise<SignedIn> {
  const res = await request(app).post('/api/auth/login').send({ email, password: DEMO_PASSWORD });
  expect(res.status, `login of ${email} in the test fixture`).toBe(200);
  const body = res.body as { accessToken: string; user: AuthUser };
  return { auth: { Authorization: `Bearer ${body.accessToken}` }, user: body.user };
}

/** The id of a seeded user. */
export async function userId(db: Knex, email: string): Promise<number> {
  const row = await db('users').where({ email }).first<{ id: number } | undefined>();
  if (!row) throw new Error(`No user ${email}`);
  return row.id;
}

/** A seeded job, by title. */
export async function jobByTitle(
  db: Knex,
  title: string,
): Promise<{ id: number; technician_id: number | null }> {
  const row = await db('jobs')
    .where({ title })
    .first<{ id: number; technician_id: number | null } | undefined>();
  if (!row) throw new Error(`No job "${title}"`);
  return row;
}

export async function eventCount(db: Knex, jobId: number): Promise<number> {
  const [row] = await db('job_events').where({ job_id: jobId }).count<{ n: number }[]>({ n: '*' });
  return Number(row?.n ?? 0);
}

export type { UserRole };
