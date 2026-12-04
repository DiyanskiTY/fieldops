import type { Knex } from 'knex';
import { LOCATED_BY } from '../types.js';

/**
 * A job's own address, for work somewhere else than at the customer's address. All four
 * columns are set, or all are null: then the job is at the customer's address.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable('jobs', (t) => {
    t.string('site_address', 255).nullable().after('status');
    t.decimal('site_lat', 9, 7).nullable().after('site_address');
    t.decimal('site_lng', 10, 7).nullable().after('site_lat');
    t.enu('site_located_by', LOCATED_BY).nullable().after('site_lng');
  });
  await knex.raw(`
    ALTER TABLE jobs ADD CONSTRAINT jobs_site_all_or_none CHECK (
      (site_address IS NULL AND site_lat IS NULL AND site_lng IS NULL AND site_located_by IS NULL)
      OR (site_address IS NOT NULL AND site_lat IS NOT NULL AND site_lng IS NOT NULL
        AND site_located_by IS NOT NULL)
    )
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw('ALTER TABLE jobs DROP CONSTRAINT jobs_site_all_or_none');
  await knex.schema.alterTable('jobs', (t) => {
    t.dropColumn('site_located_by');
    t.dropColumn('site_lng');
    t.dropColumn('site_lat');
    t.dropColumn('site_address');
  });
}
