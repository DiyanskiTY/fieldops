import type { Knex } from 'knex';
import { JOB_PRIORITIES, JOB_STATUSES } from '../types.js';

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('jobs', (t) => {
    t.increments('id');
    t.integer('customer_id').unsigned().notNullable().references('customers.id');
    t.integer('technician_id').unsigned().nullable().references('users.id');
    t.string('title', 160).notNullable();
    t.text('description').nullable();
    t.dateTime('window_start').notNullable();
    t.dateTime('window_end').notNullable();
    t.enu('priority', JOB_PRIORITIES).notNullable().defaultTo('normal');
    t.enu('status', JOB_STATUSES).notNullable().defaultTo('new');
    t.integer('created_by').unsigned().notNullable().references('users.id');
    t.dateTime('created_at').notNullable().defaultTo(knex.fn.now());
    // Millisecond precision: clients send it back as expectedUpdatedAt to detect that the
    // job changed since they loaded it (the app's offline changes above all).
    t.dateTime('updated_at', { precision: 3 })
      .notNullable()
      .defaultTo(knex.raw('CURRENT_TIMESTAMP(3)'));
    t.index(['window_start'], 'jobs_window_start_index');
    t.index(['technician_id', 'window_start'], 'jobs_technician_window_index');
    t.index(['status'], 'jobs_status_index');
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTable('jobs');
}
