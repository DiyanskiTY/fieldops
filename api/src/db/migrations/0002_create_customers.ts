import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('customers', (t) => {
    t.increments('id');
    t.string('name', 160).notNullable();
    t.string('phone', 40).nullable();
    t.string('email', 255).nullable();
    t.string('address', 255).notNullable();
    // WGS84, about 1 cm precision.
    t.decimal('lat', 9, 7).notNullable();
    t.decimal('lng', 10, 7).notNullable();
    t.dateTime('created_at').notNullable().defaultTo(knex.fn.now());
    t.dateTime('updated_at')
      .notNullable()
      .defaultTo(knex.raw('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP'));
    t.index(['name'], 'customers_name_index');
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTable('customers');
}
