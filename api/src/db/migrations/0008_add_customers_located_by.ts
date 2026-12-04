import type { Knex } from 'knex';
import { LOCATED_BY } from '../types.js';

/** How a customer's lat and lng were found, so that the dashboard can show and change it. */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable('customers', (t) => {
    t.enu('located_by', LOCATED_BY).notNullable().defaultTo('address').after('lng');
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable('customers', (t) => {
    t.dropColumn('located_by');
  });
}
