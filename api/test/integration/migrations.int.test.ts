import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Knex } from 'knex';
import { createDb } from '../../src/db/knex.js';
import { MIGRATIONS, migratorConfig } from '../../src/db/migrations/index.js';
import { loadTestConfig } from './test-db.js';

const TABLES = ['users', 'customers', 'jobs', 'job_events', 'job_photos', 'job_reports', 'devices'];

let db: Knex;
beforeAll(() => {
  db = createDb(loadTestConfig());
});
afterAll(async () => {
  await db.destroy();
});

async function tables(): Promise<string[]> {
  const rows = await db('information_schema.tables')
    .whereRaw('table_schema = DATABASE()')
    .select<{ name: string }[]>('table_name as name');
  return rows.map((row) => row.name).filter((name) => !name.startsWith('knex_'));
}

describe('migrations', () => {
  it('roll all the way back and forward again', async () => {
    await db.migrate.latest(migratorConfig);
    expect((await tables()).sort()).toEqual([...TABLES].sort());

    await db.migrate.rollback(migratorConfig, true);
    expect(await tables()).toEqual([]);

    const [, applied] = (await db.migrate.latest(migratorConfig)) as [number, string[]];
    expect(applied).toEqual(MIGRATIONS.map(([name]) => name));
    expect((await tables()).sort()).toEqual([...TABLES].sort());
  });
});
