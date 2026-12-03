import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Knex } from 'knex';
import { createDb } from '../../src/db/knex.js';
import { migratorConfig } from '../../src/db/migrations/index.js';
import { runDemoSeed } from '../../src/db/seeds/demo-seed.js';
import { DEMO_PASSWORD } from './api-fixture.js';
import { loadTestConfig } from './test-db.js';

let db: Knex;
beforeAll(async () => {
  db = createDb(loadTestConfig());
  await db.migrate.latest(migratorConfig);
});
afterAll(async () => {
  await db.destroy();
});

const latest = async (table: string, column: string) => {
  const [row] = await db(table).max<{ at: Date }[]>({ at: column });
  return row?.at;
};

describe('demo seed', () => {
  it('puts nothing in the future, even when it runs early in the morning', async () => {
    const now = new Date('2026-03-10T05:00:00Z'); // 07:00 in Sofia, before the first job
    await runDemoSeed(db, { demoPassword: DEMO_PASSWORD, now });
    for (const [table, column] of [
      ['job_events', 'created_at'],
      ['jobs', 'created_at'],
      ['jobs', 'updated_at'],
    ] as const) {
      expect((await latest(table, column))!.getTime(), `${table}.${column}`).toBeLessThanOrEqual(
        now.getTime(),
      );
    }
  });

  it('gives every customer a valid email address', async () => {
    await runDemoSeed(db, { demoPassword: DEMO_PASSWORD });
    const emails = await db('customers').pluck<string[]>('email');
    expect(emails.every((email) => /^[a-z0-9]+(\.[a-z0-9]+)*@example\.com$/.test(email))).toBe(
      true,
    );
  });
});
