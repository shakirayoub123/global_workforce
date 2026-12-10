import { defineConfig } from 'drizzle-kit';

// Load the repo-root .env when present (DATABASE_URL); CI sets it directly.
try {
  process.loadEnvFile('../../.env');
} catch {
  // no .env file
}

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema/index.ts',
  out: './drizzle',
  casing: 'snake_case',
  dbCredentials: {
    url: process.env.DATABASE_URL ?? 'postgres://app:app@localhost:5432/workforce',
  },
  // PostGIS owns spatial_ref_sys and other objects; don't treat them as ours.
  extensionsFilters: ['postgis'],
  strict: true,
  verbose: true,
});
