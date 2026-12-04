import type { Knex } from 'knex';
import * as createUsers from './0001_create_users.js';
import * as createCustomers from './0002_create_customers.js';
import * as createJobs from './0003_create_jobs.js';
import * as createJobEvents from './0004_create_job_events.js';
import * as createJobPhotos from './0005_create_job_photos.js';
import * as createJobReports from './0006_create_job_reports.js';
import * as createDevices from './0007_create_devices.js';
import * as addCustomersLocatedBy from './0008_add_customers_located_by.js';
import * as addJobsSite from './0009_add_jobs_site.js';

/**
 * All migrations, in the order they run; new ones are appended. A static list instead of a
 * directory scan: identical under tsx and in dist/, and the stored names have no extension.
 */
export const MIGRATIONS: readonly (readonly [name: string, migration: Knex.Migration])[] = [
  ['0001_create_users', createUsers],
  ['0002_create_customers', createCustomers],
  ['0003_create_jobs', createJobs],
  ['0004_create_job_events', createJobEvents],
  ['0005_create_job_photos', createJobPhotos],
  ['0006_create_job_reports', createJobReports],
  ['0007_create_devices', createDevices],
  ['0008_add_customers_located_by', addCustomersLocatedBy],
  ['0009_add_jobs_site', addJobsSite],
];

const migrationSource: Knex.MigrationSource<string> = {
  getMigrations: () => Promise.resolve(MIGRATIONS.map(([name]) => name)),
  getMigrationName: (name) => name,
  getMigration: (name) => {
    const entry = MIGRATIONS.find(([candidate]) => candidate === name);
    return entry
      ? Promise.resolve(entry[1])
      : Promise.reject(new Error(`Unknown migration "${name}"`));
  },
};

/** Pass to db.migrate.latest() / rollback() / list(). */
export const migratorConfig: Knex.MigratorConfig = {
  migrationSource,
  tableName: 'knex_migrations',
};
