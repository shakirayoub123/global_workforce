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

## API conventions (`apps/api`)

- Create routers with `createRouter()` from `src/lib/create-router.ts` and define routes with `createRoute()` so they appear in the OpenAPI document.
- Mount each module at its full path in `src/app.ts`: `app.route('/api/v1/<module>', routes)`.
- Put request and response schemas in `@workforce/validators` (plain Zod). Name them with `.meta({ id: 'Name' })`.
- Add `...errorResponses(...)` from `src/lib/openapi.ts` to every route's `responses`.
- For expected failures, throw `ApiError(status, code, message, details?)` from `src/lib/errors.ts`. Never return a different error shape.
- Read environment variables only through `env` from `src/lib/env.ts`; add new ones to its schema and to `.env.example`.
- After changing any route or schema, run `pnpm api:generate` and commit `packages/api-client/openapi.json` and `src/schema.ts`.
- Web and mobile apps call the API only through `@workforce/api-client`.
- Tests sit next to the code as `*.test.ts` (Vitest) and call `app.request()`.
- Routes that need a signed-in user: `createRouter<AuthedEnv>()`, `router.use('*', requireAuth)` and `security: authSecurity` (from `src/middleware/auth.ts`); read the user from `c.var.user`. Better Auth's own endpoints are at `/api/v1/auth/*` (configured in `src/lib/auth.ts`). Worker sign-in (`POST /api/v1/auth/pin-login`) is a Better Auth plugin in `src/modules/pin-login/`; hash and check PINs only with `src/lib/pin.ts` (Argon2id, built into Node).
- Company-scoped routes (almost every business route): `createRouter<TenantEnv>()`, `router.use('*', requireAuth, requireTenant)` and `request: { headers: tenantHeadersSchema }`. The client picks the company with the `X-Company-Id` header (ids come from `GET /api/v1/me`). Services take `c.var.tenant.companyId` and run their queries in `withTenant(db, companyId, (tx) => ...)`; for role rules add `middleware: [requireRole('admin', ...)] as const` (`src/middleware/rbac.ts`) to the route, or check `c.var.tenant.role` in the service.
- Several routers mounted at the same path (e.g. public + company-scoped routes of one module): put middleware on each route (`middleware: [requireAuth, requireTenant] as const`), not `router.use('*')`, which would also run for the other routers under that path.

## Web conventions (`apps/web`)

- The browser calls the API only through the same-origin proxy (`/api/v1/*`, rewritten in `next.config.ts`). Client components use `api` from `@/lib/api`; server components use `getServerApi()` / `getMe()` from `@/lib/api-server` (never import that file into a client component).
- Signed-in pages go under `src/app/(app)/`, whose layout checks the session with `getMe()` and sends users without a company to `/onboarding` (in `src/app/(onboarding)/`). Login and sign-up pages go under `src/app/(auth)/`.
- The current company comes from `getCurrentMembership()` (server; reads the `wf_company` cookie that the company switcher sets). Pass its `companyId` as the `x-company-id` header param on company-scoped calls. Hide nav items by role with `roles` in `components/app/nav.ts`; the API still enforces access.
- UI components come from shadcn (`pnpm exec shadcn add <name>` in `apps/web`).

## Database conventions (`packages/db`)

- Define tables in `packages/db/src/schema/` with Drizzle. Use the helpers in `_shared.ts`: `id()`, `...timestamps`, `tenantPolicy(t.companyId)` and `geography({ type })`.
- Every business table: `companyId` FK to `companies`, `...timestamps`, an index starting with `companyId`, and `tenantPolicy(t.companyId)`. A test fails if any table lacks RLS.
- Money: `bigint` in paise. Time: `timestamp({ withTimezone: true })`. Never hard-delete business rows; set `deletedAt`.
- After changing the schema, run `pnpm db:generate` and commit everything in `packages/db/drizzle/`. Never edit a migration that has already been merged. Hand-written SQL goes in a custom migration (`pnpm --filter @workforce/db exec drizzle-kit generate --custom --name=<name>`).
- Anything a company's user triggers runs inside `withTenant(db, companyId, (tx) => ...)`. Use `db` directly only for system work (auth flows, jobs, super admin), and say so in a comment.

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
pnpm db:local setup|start|stop|status  # Windows without Docker: portable Postgres + PostGIS
pnpm db:generate  # create a migration from schema changes (packages/db/drizzle)
pnpm db:migrate   # apply migrations to DATABASE_URL
pnpm db:seed      # dev only: demo company + admin (prints a generated password)
pnpm test         # Vitest
pnpm api:generate # export OpenAPI spec + regenerate @workforce/api-client
pnpm format:check # what CI runs; fails on unformatted files
```

Before finishing a task, `pnpm format:check`, `pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm build` must pass with zero errors. CI (`.github/workflows/ci.yml`) runs the same checks plus the PostGIS check on every push.
