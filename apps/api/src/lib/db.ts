import { createDb, type Db } from '@workforce/db';
import { env } from './env.ts';

const connection: ReturnType<typeof createDb> = createDb(env.DATABASE_URL);

/**
 * The API's database. Queries straight on `db` bypass Row Level Security:
 * use them only for system work (auth flows, jobs, super admin) and say so in a comment.
 * Anything a company's user triggers goes through `withTenant(db, companyId, (tx) => ...)`.
 */
export const db: Db = connection.db;

/** The underlying pg pool (connects lazily, on the first query). */
export const pool = connection.pool;
