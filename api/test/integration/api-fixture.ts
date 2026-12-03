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
  close(): Promise<void>;
}

/**
 * The real app on the test database, freshly migrated and loaded with the demo data. The
 * login limit is raised so tests can sign in as often as they need.
 */
export async function startApiFixture(overrides: Partial<AppDeps> = {}): Promise<ApiFixture> {
  const config = loadTestConfig();
  const db = createDb(config);
  try {
    await db.migrate.latest(migratorConfig);
    await runDemoSeed(db, { demoPassword: DEMO_PASSWORD, now: SEED_NOW });
  } catch (error) {
    await db.destroy();
    throw error;
  }
  const app = createApp({
    config,
    db,
    logger: createLogger(config),
    geocoder: fakeGeocoder(),
    loginRateLimit: { limit: 10_000 },
    ...overrides,
  });
  return { app, db, config, close: () => db.destroy() };
}

/**
 * Another app on the fixture's database, with different dependencies, without loading the
 * demo data again (which would give the users new ids and void the tokens of the first app).
 */
export function appWith(fixture: ApiFixture, overrides: Partial<AppDeps>): Express {
  return createApp({
    config: fixture.config,
    db: fixture.db,
    logger: createLogger(fixture.config),
    geocoder: fakeGeocoder(),
    loginRateLimit: { limit: 10_000 },
    ...overrides,
  });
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
