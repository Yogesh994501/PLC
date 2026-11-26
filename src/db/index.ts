import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

export type DbInstance = NodePgDatabase<typeof schema>;

declare global {
  var _postgresPool: Pool | undefined;
  var _postgresDb: DbInstance | undefined;
}

/**
 * Thrown when cloud PostgreSQL persistence is requested without database env vars configured.
 */
export class DatabaseNotConfiguredError extends Error {
  constructor(message = 'PostgreSQL is not configured (set SQL_HOST, SQL_USER, SQL_DB_NAME).') {
    super(message);
    this.name = 'DatabaseNotConfiguredError';
  }
}

export function isDatabaseConfigured(): boolean {
  return Boolean(
    process.env.SQL_HOST?.trim() &&
      process.env.SQL_USER?.trim() &&
      process.env.SQL_DB_NAME?.trim()
  );
}

/**
 * Returns a shared Drizzle instance lazily instantiated on first access when configured.
 */
export function getDb(): DbInstance {
  if (!isDatabaseConfigured()) {
    throw new DatabaseNotConfiguredError();
  }

  if (!global._postgresPool) {
    global._postgresPool = new Pool({
      host: process.env.SQL_HOST,
      user: process.env.SQL_USER,
      password: process.env.SQL_PASSWORD,
      database: process.env.SQL_DB_NAME,
      max: 10,
      connectionTimeoutMillis: 15000,
    });

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }

  if (!global._postgresDb) {
    global._postgresDb = drizzle(global._postgresPool, { schema });
  }

  return global._postgresDb;
}

/**
 * Drains the shared PostgreSQL connection pool cleanly on server shutdown.
 */
export async function closeDbPool(): Promise<void> {
  const pool = global._postgresPool;
  global._postgresPool = undefined;
  global._postgresDb = undefined;
  if (pool) {
    await pool.end();
  }
}
