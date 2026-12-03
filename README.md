# Workforce

Multi-tenant SaaS for companies with field workforces: projects, GPS attendance, leave, inventory and payroll.

- Plan: [docs/PROJECT_PLAN.md](docs/PROJECT_PLAN.md)
- Decisions: [docs/DECISIONS.md](docs/DECISIONS.md)
- Rules for AI assistants: [CLAUDE.md](CLAUDE.md)

## Structure

```
apps/
  web/          Next.js dashboard (port 3000)
  api/          Hono REST API, /api/v1 (port 8787)
  worker/       Background jobs (placeholder)
packages/
  validators/   Shared Zod schemas
  db/           Drizzle schema (placeholder)
  api-client/   Generated typed API client (placeholder)
  ui/           Shared React components (placeholder)
  config/       Shared TypeScript, ESLint and Prettier presets
docker/         Local service config
docs/           Plan and decision log
```

## Requirements

- Node 24 (`nvm use`)
- pnpm 12 (`corepack enable`, or `npm i -g pnpm@12.25.1`)
- Docker (for Postgres + PostGIS, Valkey and MinIO)

## Getting started

```bash
pnpm install
cp .env.example .env            # local defaults
cp .env.example apps/web/.env.local
pnpm db:up                      # start local services
pnpm db:migrate                 # create the tables
pnpm dev                        # API on :8787, web on :3000
```

Check it works:

```bash
curl http://localhost:8787/api/v1/health    # {"status":"ok","time":"..."}
docker compose exec db psql -U app -d workforce -c "SELECT postgis_version();"
```

Then open http://localhost:3000. It should show **API: ok**.

## Scripts

| Command                       | What it does                                        |
| ----------------------------- | --------------------------------------------------- |
| `pnpm dev`                    | Run all apps in watch mode                          |
| `pnpm build`                  | Build all apps and packages                         |
| `pnpm typecheck`              | Type-check everything                               |
| `pnpm lint`                   | Lint everything                                     |
| `pnpm format`                 | Format with Prettier                                |
| `pnpm format:check`           | Check formatting without changing files (CI)        |
| `pnpm test`                   | Run tests (Vitest)                                  |
| `pnpm api:generate`           | Regenerate the API client from the OpenAPI document |
| `pnpm db:up` / `pnpm db:down` | Start / stop local services                         |
| `pnpm db:generate`            | Create a migration from schema changes              |
| `pnpm db:migrate`             | Apply migrations to `DATABASE_URL`                  |

MinIO console: http://localhost:9001 (user `minio`, password `minio12345`).
