import { sql } from 'drizzle-orm';
import type { Db, Tx } from './client.ts';
import { isUuid } from './ids.ts';

/** Database role every tenant-scoped transaction switches to (see migration 0000). */
export const TENANT_ROLE = 'workforce_tenant';

/**
 * Run `fn` in a transaction scoped to one company. Inside it, Postgres Row Level
 * Security only shows and accepts rows of `companyId`, even if a query forgets
 * a `where company_id = ...`. Both settings end with the transaction.
 */
export async function withTenant<T>(
  db: Db,
  companyId: string,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  if (!isUuid(companyId)) {
    throw new Error('withTenant: companyId must be a UUID');
  }
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.company_id', ${companyId}, true)`);
    await tx.execute(sql.raw(`set local role ${TENANT_ROLE}`));
    return fn(tx);
  });
}
