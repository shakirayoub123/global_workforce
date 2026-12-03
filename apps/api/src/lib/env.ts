import { z } from 'zod';

/** Development-only fallbacks, matching .env.example. Production must set real values (checked below). */
const DEV_DATABASE_URL = 'postgres://app:app@localhost:5432/workforce';
const DEV_AUTH_SECRET = 'dev-only-secret-change-me-in-production-0000';

/**
 * Environment variables the API reads, validated once at startup.
 * Add a variable here (and to .env.example) when a step starts using it.
 */
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(8787),
  /** Web app origin, allowed by CORS and trusted by Better Auth. */
  APP_URL: z.url().default('http://localhost:3000'),
  /** Public URL of this API (Better Auth base URL). */
  API_URL: z.url().default('http://localhost:8787'),
  /** Postgres connection string. The pool connects lazily, on the first query. */
  DATABASE_URL: z.string().min(1).default(DEV_DATABASE_URL),
  /** Signs and encrypts session cookies and tokens. At least 32 characters. */
  BETTER_AUTH_SECRET: z.string().min(32).default(DEV_AUTH_SECRET),
});

export type Env = z.infer<typeof envSchema>;

/** Variables that have development defaults but must be set explicitly in production. */
const requiredInProduction = ['APP_URL', 'API_URL', 'DATABASE_URL', 'BETTER_AUTH_SECRET'] as const;

function loadEnv(): Env {
  const result = envSchema.safeParse(process.env);
  if (!result.success) {
    console.error('Invalid environment variables:\n' + z.prettifyError(result.error));
    process.exit(1);
  }
  if (result.data.NODE_ENV === 'production') {
    const missing = requiredInProduction.filter((key) => !process.env[key]);
    if (missing.length > 0 || result.data.BETTER_AUTH_SECRET === DEV_AUTH_SECRET) {
      console.error(
        `Production needs these environment variables set (not the dev defaults): ${requiredInProduction.join(', ')}`,
      );
      process.exit(1);
    }
  }
  return result.data;
}

export const env = loadEnv();
