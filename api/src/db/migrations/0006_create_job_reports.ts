import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('job_reports', (t) => {
    t.integer('job_id').unsigned().primary().references('jobs.id').onDelete('CASCADE');
    t.text('notes').nullable();
    t.string('signer_name', 120).notNullable();
    t.string('signature_path', 255).notNullable();
    t.string('pdf_path', 255).nullable();
    t.dateTime('completed_at').notNullable();
    t.dateTime('emailed_at').nullable();
    t.string('email_error', 500).nullable();
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTable('job_reports');
}
