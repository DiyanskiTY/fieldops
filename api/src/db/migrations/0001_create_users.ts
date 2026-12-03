import type { Knex } from 'knex';
import { USER_ROLES } from '../types.js';

// Migrations are frozen once released: never edit one, add a new migration instead.

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('users', (t) => {
    t.increments('id');
    t.string('name', 120).notNullable();
    t.string('email', 255).notNullable().unique({ indexName: 'users_email_unique' });
    t.string('password_hash', 255).notNullable();
    t.enu('role', USER_ROLES).notNullable();
    t.boolean('active').notNullable().defaultTo(true);
    t.dateTime('created_at').notNullable().defaultTo(knex.fn.now());
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTable('users');
}
