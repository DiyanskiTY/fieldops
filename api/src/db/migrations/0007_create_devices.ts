import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('devices', (t) => {
    // FCM registration tokens are long; one phone can belong to one user at a time.
    t.string('fcm_token', 512).primary();
    t.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE');
    t.dateTime('updated_at').notNullable().defaultTo(knex.fn.now());
    t.index(['user_id'], 'devices_user_index');
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTable('devices');
}
