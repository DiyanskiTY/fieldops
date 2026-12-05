import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Knex } from 'knex';
import { createDb } from '../../src/db/knex.js';
import { migratorConfig } from '../../src/db/migrations/index.js';
import { runDemoSeed } from '../../src/db/seeds/demo-seed.js';
import { claimUploadDir } from '../../src/modules/files/file-store.js';
import { DEMO_PASSWORD } from './api-fixture.js';
import { loadTestConfig } from './test-db.js';

let db: Knex;
let uploadDir: string;
const { database } = loadTestConfig().db;
beforeAll(async () => {
  uploadDir = await mkdtemp(path.join(tmpdir(), 'fieldops-seed-'));
  db = createDb(loadTestConfig());
  await db.migrate.latest(migratorConfig);
});
afterAll(async () => {
  await db.destroy();
  await rm(uploadDir, { recursive: true, force: true });
});

const latest = async (table: string, column: string) => {
  const [row] = await db(table).max<{ at: Date }[]>({ at: column });
  return row?.at;
};

describe('demo seed', () => {
  it('leaves the files of another database alone', async () => {
    const theirs = await mkdtemp(path.join(tmpdir(), 'fieldops-theirs-'));
    try {
      claimUploadDir(theirs, 'someone_else');
      const report = path.join(theirs, 'reports', '44', 'report.pdf');
      await mkdir(path.dirname(report), { recursive: true });
      await writeFile(report, 'a report of theirs');
      await expect(
        runDemoSeed(db, { demoPassword: DEMO_PASSWORD, uploadDir: theirs, database }),
      ).rejects.toThrow('holds the files of database someone_else');
      await access(report);
    } finally {
      await rm(theirs, { recursive: true, force: true });
    }
  });

  it('puts nothing in the future, even when it runs early in the morning', async () => {
    const now = new Date('2026-03-10T05:00:00Z'); // 07:00 in Sofia, before the first job
    await runDemoSeed(db, { demoPassword: DEMO_PASSWORD, now, uploadDir, database });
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
    await runDemoSeed(db, { demoPassword: DEMO_PASSWORD, uploadDir, database });
    const emails = await db('customers').pluck<string[]>('email');
    expect(emails.every((email) => /^[a-z0-9]+(\.[a-z0-9]+)*@example\.com$/.test(email))).toBe(
      true,
    );
  });

  it('gives every done job a signed report, and no other job one', async () => {
    const summary = await runDemoSeed(db, { demoPassword: DEMO_PASSWORD, uploadDir, database });
    const rows = await db('job_reports as r')
      .join('jobs as j', 'j.id', 'r.job_id')
      .select<{ status: string; signature_path: string; emailed_at: Date | null }[]>(
        'j.status',
        'r.signature_path',
        'r.emailed_at',
      );
    const done = await db('jobs').where({ status: 'done' }).count<{ n: number }[]>({ n: '*' });
    expect(rows).toHaveLength(Number(done[0]?.n));
    expect(summary.reports).toBe(rows.length);
    for (const row of rows) {
      expect(row.status).toBe('done');
      expect(row.emailed_at).not.toBeNull();
      await access(path.join(uploadDir, ...row.signature_path.split('/')));
    }
  });
});
