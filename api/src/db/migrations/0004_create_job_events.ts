import type { Knex } from 'knex';
import { JOB_EVENT_KINDS, JOB_STATUSES } from '../types.js';

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('job_events', (t) => {
    t.increments('id');
    t.integer('job_id').unsigned().notNullable().references('jobs.id').onDelete('CASCADE');
    t.enu('kind', JOB_EVENT_KINDS).notNullable();
    t.enu('from_status', JOB_STATUSES).nullable();
    t.enu('to_status', JOB_STATUSES).notNullable();
    t.integer('user_id').unsigned().notNullable().references('users.id');
    t.integer('technician_id').unsigned().nullable().references('users.id');
    t.string('note', 500).nullable();
    // The client's id for the change (a UUID): a retried request finds it and applies once.
    t.string('client_op_id', 64).nullable().unique({ indexName: 'job_events_client_op_unique' });
    t.dateTime('created_at', { precision: 3 })
      .notNullable()
      .defaultTo(knex.raw('CURRENT_TIMESTAMP(3)'));
    t.index(['job_id', 'id'], 'job_events_job_index');
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTable('job_events');
}
