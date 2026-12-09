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
  /**
   * Where uploaded files go. `s3`: any S3-compatible store (Cloudflare R2, MinIO).
   * `local`: files on this machine's disk, served by the API itself (development and
   * tests only; refused in production).
   */
  STORAGE_DRIVER: z.enum(['s3', 'local']).default('local'),
  /** Folder for the `local` driver, relative to the API's working directory. */
  STORAGE_LOCAL_DIR: z.string().min(1).default('.storage'),
  /** S3 driver: endpoint without the bucket, e.g. https://<account>.r2.cloudflarestorage.com */
  S3_ENDPOINT: z.url().optional(),
  /** S3 driver: signing region. R2 uses `auto`; MinIO uses `us-east-1`. */
  S3_REGION: z.string().min(1).default('us-east-1'),
  S3_ACCESS_KEY: z.string().min(1).optional(),
  S3_SECRET_KEY: z.string().min(1).optional(),
  S3_BUCKET: z.string().min(1).optional(),
  /**
   * Run the hourly attendance roll-up (attendance days for the last 3 days) inside this
   * API process. Set `false` on all but one instance, or when a separate worker runs it.
   */
  ATTENDANCE_JOB: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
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
  if (result.data.STORAGE_DRIVER === 's3') {
    const s3Keys = ['S3_ENDPOINT', 'S3_ACCESS_KEY', 'S3_SECRET_KEY', 'S3_BUCKET'] as const;
    const missing = s3Keys.filter((key) => !result.data[key]);
    if (missing.length > 0) {
      console.error(`STORAGE_DRIVER=s3 needs: ${missing.join(', ')}`);
      process.exit(1);
    }
  }
  if (result.data.NODE_ENV === 'production' && result.data.STORAGE_DRIVER !== 's3') {
    console.error('Production needs STORAGE_DRIVER=s3 (the local driver is for development only).');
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
