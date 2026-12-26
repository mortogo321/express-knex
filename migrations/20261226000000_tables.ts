import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.schema
    .createTable('users', (table) => {
      table.increments();
      table.string('username', 30).notNullable().unique();
      table.string('password_hash').notNullable();
    })
    .createTable('sessions', (table) => {
      table.string('id', 64).primary();
      table.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE');
      table.datetime('expires_at').notNullable().index();
    })
    .createTable('products', (table) => {
      table.increments();
      table.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE');
      table.string('sku', 40).notNullable();
      table.string('name', 200).notNullable();
      table.decimal('price', 10, 2).notNullable();
      table.string('photo_type', 20);
      table.unique(['user_id', 'sku']);
    });
}

export async function down(db: Knex) {
  await db.schema.dropTable('products').dropTable('sessions').dropTable('users');
}
