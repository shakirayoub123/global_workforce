/**
 * Development seed: one company (14-day trial) with one admin who can sign in.
 *   pnpm db:seed
 * Optional .env settings: SEED_ADMIN_NAME, SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD, SEED_COMPANY_NAME.
 * Without SEED_ADMIN_PASSWORD a random password is generated and printed once.
 * Safe to re-run: existing rows are kept (an existing user's password is not changed).
 * System work, so it uses `db` directly (no tenant context). Refuses to run in production.
 */
import { randomBytes } from 'node:crypto';
import { and, companies, eq, memberships, sql, users } from '@workforce/db';
import { auth } from '../lib/auth.ts';
import { db, pool } from '../lib/db.ts';
import { env } from '../lib/env.ts';

if (env.NODE_ENV === 'production') {
  console.error('db:seed is for development only.');
  process.exit(1);
}

const name = process.env.SEED_ADMIN_NAME ?? 'Demo Admin';
const email = (process.env.SEED_ADMIN_EMAIL ?? 'admin@acme.test').toLowerCase();
const companyName = process.env.SEED_COMPANY_NAME ?? 'Acme Builders';
const slug = companyName
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-|-$/g, '');

async function main() {
  let password: string | null = null;

  let [user] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(sql`lower(${users.email})`, email));
  if (!user) {
    password = process.env.SEED_ADMIN_PASSWORD ?? randomBytes(9).toString('base64url');
    // Through Better Auth, so the password is hashed and the account row is created.
    const result = await auth.api.signUpEmail({ body: { name, email, password } });
    user = { id: result.user.id };
  }

  let [company] = await db
    .select({ id: companies.id })
    .from(companies)
    .where(eq(companies.slug, slug));
  if (!company) {
    [company] = await db
      .insert(companies)
      .values({
        name: companyName,
        slug,
        status: 'trial',
        trialEndsAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
      })
      .returning({ id: companies.id });
  }

  const [membership] = await db
    .select({ id: memberships.id })
    .from(memberships)
    .where(and(eq(memberships.companyId, company!.id), eq(memberships.userId, user.id)));
  if (!membership) {
    await db.insert(memberships).values({ companyId: company!.id, userId: user.id, role: 'admin' });
  }

  console.log('\nSeed complete');
  console.log(`  Company:  ${companyName} (trial, 14 days)`);
  console.log(`  Admin:    ${name}`);
  console.log(`  Email:    ${email}`);
  console.log(
    password
      ? `  Password: ${password}${process.env.SEED_ADMIN_PASSWORD ? '' : '   <- generated; save it now'}`
      : '  Password: unchanged (this user already existed)',
  );
}

try {
  await main();
} finally {
  await pool.end();
}
