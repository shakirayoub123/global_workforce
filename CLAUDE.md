# CLAUDE.md — rules for AI assistants

Multi-tenant Workforce Management SaaS (projects, GPS attendance, leave, inventory, payroll). Roles: Super Admin, Company Admin, Manager, Worker.

## Before every task

- Read `docs/PROJECT_PLAN.md` before any task and follow its phase and sprint order. Don't build features from a later phase or sprint early.
- Check `docs/DECISIONS.md` for decisions already made.

## Architecture rules

- **API-first.** All business logic lives in `apps/api/src/modules/<module>/service.ts`. Routes (`routes.ts`) stay thin: parse input, call the service, return output.
- The Next.js app (`apps/web`) only displays data and calls the API. No business logic in server actions, route handlers or components. The mobile app (Expo, later) will use the same API and shared packages.
- Every API route lives under `/api/v1`, uses Zod schemas from `@workforce/validators`, and returns errors as `{ code, message, details? }`.
- Every business table will have `company_id`, `created_at`, `updated_at` and `deleted_at`. Store money as integer paise (`bigint`), never floats. Store timestamps in UTC.

## Dependencies

- Add no new dependency without stating why.
- Only MIT, BSD or Apache licences. No AGPL libraries in the product.
- Pin exact versions (no `^` or `~`). No canary or beta releases.

## Scope

- Don't change files outside the current task's scope.
- After each task, update `docs/DECISIONS.md` if a decision was made, and list the changed files.

## Code conventions

- Package names use the `@workforce/` scope; internal dependencies use `workspace:*`.
- Every app and package extends the presets in `packages/config` (TypeScript, ESLint, Prettier).
- Node code (`apps/api`, `apps/worker`, `packages/*`) runs with Node's built-in type stripping: relative imports use the `.ts` extension, and no `enum`, `namespace` or constructor parameter properties (`erasableSyntaxOnly`).
- Next.js 16 has breaking changes from older versions. Check the bundled docs in `apps/web/node_modules/next/dist/docs/` before writing Next.js code.

## Commands

```bash
pnpm install      # install
pnpm dev          # API :8787, web :3000, package watchers
pnpm build        # build everything
pnpm typecheck    # tsc in every package
pnpm lint         # ESLint in every package
pnpm format       # Prettier
pnpm db:up        # start Postgres+PostGIS, Valkey, MinIO (Docker)
pnpm db:down      # stop them
```

Before finishing a task, `pnpm typecheck`, `pnpm lint` and `pnpm build` must pass with zero errors.
