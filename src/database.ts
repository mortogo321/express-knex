import { fileURLToPath } from 'node:url';
import knex, { type Knex } from 'knex';
import { HttpError } from './http-error.ts';

export interface User {
  id: number;
  username: string;
  password_hash: string;
}

export interface Session {
  /** Hash of the token. Only the user has the token. */
  id: string;
  user_id: number;
  expires_at: Date;
}

export interface Product {
  id: number;
  user_id: number;
  sku: string;
  name: string;
  /** A text, because a number could lose cents */
  price: string;
  photo_type: string | null;
}

declare module 'knex/types/tables.js' {
  interface Tables {
    users: Knex.CompositeTableType<User, Omit<User, 'id'>>;
    sessions: Session;
    products: Knex.CompositeTableType<
      Product,
      Omit<Product, 'id' | 'photo_type'>,
      Partial<Omit<Product, 'id'>>
    >;
  }
}

export function connect(databaseUrl: string) {
  const connection = new URL(databaseUrl);
  // Otherwise, dates depend on the time zone of the computer
  connection.searchParams.set('timezone', 'Z');
  return knex({
    client: 'mysql2',
    connection: connection.href,
    pool: { min: 0 },
    migrations: {
      directory: fileURLToPath(new URL('../migrations', import.meta.url)),
      loadExtensions: ['.ts'],
    },
  });
}

/** For .catch(): tells the user that a value is taken */
export const onDuplicate = (message: string) => (error: { code?: string }) => {
  throw error.code === 'ER_DUP_ENTRY' ? new HttpError(409, message) : error;
};
