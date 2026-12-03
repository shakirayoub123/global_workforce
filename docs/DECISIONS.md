# Architecture decision log

Newest first. Each entry: date, decision, why, and what it affects. Add an entry whenever a task makes a decision that isn't already in `docs/PROJECT_PLAN.md`.

---

## 2026-12-03 — Sprint S1, Step 4: Workers and PIN login

### D-070 Argon2id from Node itself, not a library

The plan asks for argon2-hashed PINs. Node ≥ 24.7 has `crypto.argon2` built in (the repo requires Node 24; CI uses 24.x via `.nvmrc`), so no dependency was added. That avoids native packages like `argon2` / `@node-rs/argon2`. `src/lib/pin.ts` uses Argon2id with OWASP's minimum parameters (19 MiB, 2 passes, 1 lane, 16-byte salt, 32-byte tag), stores the standard PHC string, and compares in constant time. An unknown employee code still runs one dummy verification, so it takes as long as a wrong PIN.

### D-071 PIN login is a Better Auth plugin at `/api/v1/auth/pin-login`

This is the plan's `POST /auth/pin-login`. As a plugin endpoint it creates exactly the session email sign-in creates (`internalAdapter.createSession` + `setSessionCookie`): a cookie for the web, `set-auth-token` for mobile, and the same sign-out and `requireAuth`. The PIN rules live in `modules/pin-login/service.ts` (system queries on `db`, since nobody is signed in yet); the plugin only turns the result into a session. The body is `{ companyCode, employeeCode, pin }`, where the company code is the company's slug; both codes are case-insensitive. Like Better Auth's own routes, it isn't in the OpenAPI document; the web calls it with `pinSignIn()` in `lib/auth-client.ts`.

### D-072 Lockout and rate limit (plan §11)

`memberships` gains `pin_failed_attempts` and `pin_locked_at` (migration `0006`). Five wrong PINs in a row lock the PIN (403 `PIN_LOCKED`), and even the right PIN is refused until an admin sets a new one, which also unlocks it. A correct PIN resets the count. The counter is saved in the same transaction that reads the row (`FOR UPDATE`); the error is thrown after commit, so the count isn't rolled back. Unknown company, unknown code and wrong PIN all return the same 401 `INVALID_CREDENTIALS`. `MEMBER_DISABLED` and `COMPANY_INACTIVE` are reported only after a correct PIN. The plugin also sets a Better Auth rate limit of 10 PIN logins per minute per IP. Better Auth enables rate limits only in production and keeps them in memory per process; moving them to Valkey and checking the client IP behind the web proxy are follow-ups for staging.

### D-073 Workers are users without an email

`memberships.user_id` and Better Auth both need a user row, but workers have no email. `POST /api/v1/members/workers` (admins) creates the user with a placeholder `worker-<random>@workers.invalid`. `.invalid` is reserved (RFC 2606), so the address can't receive mail, and there's no password account, so it can't be used to sign in. It creates the user and the worker membership (employee code + PIN hash) in one transaction on `db` (user creation is system work), for the company `requireTenant` already checked. A duplicate employee code is 409 `EMPLOYEE_CODE_TAKEN`. New PINs must be 4–6 digits and not trivially guessable (`0000`, `1234`, `9876`…). The web shows "Worker account" / "Signs in with a PIN" instead of the placeholder.

### D-074 Workers never change into email roles (or back)

`PATCH /members/{id}` refuses role changes between `worker` and `admin`/`manager` (422 `ROLE_CHANGE_NOT_ALLOWED`): a promoted worker would have no way to sign in, and a demoted manager would have no PIN. Invite them by email, or add them as a worker, instead. `PUT /api/v1/members/{id}/pin` (admins) sets a new PIN for workers only (422 `NOT_A_WORKER`). `Member` now includes `pinLocked`.

### D-075 Web: Worker tab, worker home, sign-in details

The login page has "Admin / Manager" and "Worker" tabs (shadcn `tabs`, Base UI, no new npm dependency). `/login?company=<code>` opens the Worker tab with the company code filled in; invitation logins show only the email form. On the Team page, admins get "Add worker" and, on worker rows, "Set new PIN" (or "Unlock with a new PIN" plus a "PIN locked" badge). Both show the sign-in details once (company code, employee code, PIN and the login link) with a copy button; there is no SMS or WhatsApp yet. Workers get a simple home page and a sidebar without staff-only items (nav items take `roles`); the full worker screen comes with GPS attendance (S3). The CI smoke test now adds a worker, checks that a wrong PIN fails, signs in with the PIN and checks the worker's view.

---

## 2026-12-03 — Sprint S1, Step 3: Invite managers

### D-065 `invitations` table (plan §5)

Migration `0005_invitations`: `company_id`, lower-cased `email`, `role`, `token_hash`, `invited_by`, `expires_at`, `accepted_at` / `accepted_by`, `revoked_at` and the standard timestamps, with RLS `tenant_isolation`. A partial unique index allows only one pending invitation (not accepted, not revoked) per email per company. Expiry is checked when the link is used, so expired invitations stay listed and an admin can send a fresh link.

### D-066 Link tokens: random, hashed, shown once

The link is `/invite/{token}`, where the token is 32 random bytes (`node:crypto`, base64url, 43 characters). Only its SHA-256 hash is stored, so a database leak doesn't expose working links. The token is returned once, by `POST /api/v1/invitations`; to get another link the admin invites again ("New link"), which revokes the old one. Links last 7 days (`INVITATION_TTL_DAYS`). There's no email sending yet (plan: Resend/Brevo later), so the admin copies the link and shares it.

### D-067 Who can invite, and whom

Only admins can create, list or cancel invitations. Only `admin` and `manager` can be invited by email; workers join with an employee code and PIN (S1.4), so `role: worker` is a 400. Inviting someone who is already a member returns 409 `ALREADY_MEMBER`, or `MEMBER_DISABLED` if their access was removed (restore it on the Team page instead).

### D-068 Accepting: must be signed in with the invited email

`GET /api/v1/invitations/token/{token}` is public, because the link itself is the secret; it returns the company, role, inviter and email for the invite page. `POST /api/v1/invitations/accept` needs a session whose email matches the invitation (403 `INVITATION_EMAIL_MISMATCH`). It creates an active membership and marks the invitation accepted in one transaction, with the invitation row locked `FOR UPDATE`. Reusing a link gives 410 `INVITATION_USED`; an expired link gives 410 `INVITATION_EXPIRED`; a revoked or unknown link gives 404. These are system queries on `db` (the person isn't in the company yet). Better Auth doesn't verify emails yet, so the token alone proves the person received the invite; email verification comes with the email provider. `errorResponses` now documents 410.

The invitation routes are two routers on the same prefix: admin routes (tenant) and link routes (public / signed in). Their middleware is attached per route, because a `router.use('*')` would leak onto the other router under the same prefix.

### D-069 Invite page and auth redirects

`/invite/[token]` is public (the proxy allows `/invite/*`). Signed out, it offers "Create an account" (`/signup?invite=…`, with the email pre-filled and read-only) or "I already have an account" (`/login?invite=…`); both come back to the invite page afterwards. Signed in with the right email, it shows "Accept invitation", which switches to the new company and opens the dashboard. Signed in with another email, it offers to switch account. The Team page shows admins an Invitations card: invite dialog with a copyable link, pending list with "New link" and "Cancel". Added shadcn `dialog` (Base UI, no new npm dependency). The CI smoke test now covers invite → sign up → accept → Team page.

---

## 2026-12-03 — Sprint S1, Step 2: Team page and company switching

### D-061 Members API and who may use it

`GET /api/v1/members`, `GET /api/v1/members/{id}` and `PATCH /api/v1/members/{id}` (plan §6.1) are company-scoped (`requireAuth` + `requireTenant`) and run under `withTenant`, so another company's member is a 404. Admins and managers may read; only admins may change role or status. Workers get 403. Role checks use a reusable `requireRole(...roles)` middleware (`src/middleware/rbac.ts`), attached per route so the OpenAPI document still lists each route. The list is unpaged for now (companies are small until Sprint S2 adds worker profiles); it puts admins first, then sorts by name.

### D-062 Nobody changes their own role or status

`PATCH` on your own membership is rejected with 422 `CANNOT_CHANGE_SELF`. That alone guarantees a company keeps at least one active admin: the only person who can demote or disable an admin is another active admin. `invited` is set only by invitations (S1.3): PATCH accepts status `active` or `disabled`, and changing an invited member's status is rejected with 422 `MEMBER_INVITED`. Disabling takes effect on the next request, because `requireTenant` requires an active membership.

### D-063 Current company remembered in a `wf_company` cookie

The company switcher sets a `wf_company` cookie (a company id; not httpOnly, `SameSite=Lax`, one year) and refreshes. Server pages use `getCurrentMembership()`, which picks the remembered company if the user is still active in it, else their first active one. The cookie is only a preference: the API checks membership on every request through `X-Company-Id`. Creating a company also switches to it. Users with no active membership (new, or disabled everywhere) are sent to `/onboarding`. Companies where the user is invited or disabled show in the switcher but can't be picked.

### D-064 Team page

`/team` is listed under "Company" in the sidebar, for admins and managers only (nav items can now list `roles`). Workers who open it directly see a "No access" card. The table is shadcn `table` (markup only, no new dependency), with client-side search over name, email and employee code. Admins get an actions menu per row (change role; disable or restore access); it isn't shown on their own row, and the API enforces the same rules. CI's web smoke test now also opens `/team` and checks that the `wf_company` cookie switches between two companies.

---

## 2026-12-03 — Sprint S1, Step 1: Create company

### D-057 `POST /api/v1/companies`

Creates a company (status `trial`, `trial_ends_at` = now + 14 days, plan §6.1) and an **admin** membership for the signed-in user, in one transaction. Body: `name` (2–100 characters, trimmed) and `timezone` (any IANA zone the runtime knows; default `Asia/Kolkata`). Signed-in but **not** company-scoped (no `X-Company-Id`): the company doesn't exist yet, so it runs on `db` as system work (CLAUDE.md allows this; commented in the service). Currency stays the column default (INR) until billing.

### D-058 Company slug = future worker "company code"

Each company gets a unique, URL-safe slug from its name (`Acme Builders Pvt. Ltd.` → `acme-builders-pvt-ltd`, max 40 characters). Duplicates get `-2` … `-9`, then a random suffix. A unique-constraint race between two sign-ups is retried (up to 3 times, then 409). Workers will type this code at PIN login (S1.4).

### D-059 Every signed-in page needs a company: `/onboarding`

The `(app)` layout redirects signed-in users with no memberships to `/onboarding`; sign-up goes straight there. The page lives outside `(app)` so the redirect can't loop, and it doubles as "create another company" (linked from the company switcher). Users who join through an invitation (S1.3) arrive with a membership, so they skip it. The dashboard's "not part of a company yet" box is gone, since it can no longer be reached. The time-zone picker lists the zones our customers are most likely to use; the API accepts any IANA zone.

### D-060 `apps/web` depends on `@workforce/validators`

The web app now imports shared constants and types from `@workforce/validators` (workspace package, no new outside dependency), as CLAUDE.md intends for web and mobile.

---

## 2026-12-03 — Local database without Docker; dev seed

### D-055 Portable Postgres + PostGIS for Windows (`pnpm db:local`)

The product owner's laptop has no Docker and no admin rights. `scripts/local-postgres.ps1` uses the official zip builds, with no installer, service or admin rights: PostgreSQL 17.12 from EnterpriseDB and PostGIS 3.7.0 from OSGeo. It installs them in `%USERPROFILE%workforce-pg`, outside the repo and OneDrive. The server listens on localhost only, with the same user/password/database as `docker-compose.yml`. Docker (`pnpm db:up`) remains the standard; CI still uses `postgis/postgis:17-3.5`. The local PostGIS is 3.7 (newest bundle offered for Windows); nothing in the schema depends on the difference. Windows gotchas handled in the script: it calls Windows' own `tar.exe`/`curl.exe` (Git Bash's `tar` misreads `C:` paths), and starts `pg_ctl` through the shell and waits for `pg_ctl` only, so the server doesn't hold the caller's terminal open. With a local database, the database tests (tenant isolation, auth, tenant middleware) also run on the laptop: `DATABASE_URL=… pnpm test`.

### D-056 `pnpm db:seed`: demo company + admin, no hard-coded password

`apps/api/src/scripts/seed.ts` creates a trial company and an admin membership. The admin is signed up **through Better Auth**, so the password is hashed like a real sign-up. Email, name, company and password can be set in `.env` (`SEED_*`, documented in `.env.example`); without `SEED_ADMIN_PASSWORD` a random password is generated and printed once. It is idempotent (an existing user's password is never changed) and refuses to run with `NODE_ENV=production`.

---

## 2026-12-03 — Enterprise theme: brand colour and shell

### D-054 Stay on Tailwind + shadcn (not Material UI); blue brand on slate

The product owner asked for an enterprise, user-friendly dashboard and offered Material UI or Tailwind. We stay on Tailwind + shadcn: everything is already built on it, it stays fully MIT (MUI's advanced data grid and date-range pickers are paid MUI X Pro/Premium), and pages stay light for field phones. Mixing both would mean two styling systems. The palette moves from monochrome to a **blue brand (Tailwind blue-600, blue-500 in dark) on slate neutrals**, with a blue-tinted active state in the sidebar. The header gains notifications (empty state until the notification service exists), help (items marked "Soon") and a user menu. The dashboard gains today's date, colour-coded stat tiles and a "Getting started" checklist whose steps tick off from real data (`/me`) and name the sprint where the rest arrive. No new dependencies. A wider enterprise kit (data tables, command palette, toasts) was proposed and deferred by the product owner ("theme only for now").

---

## 2026-12-03 — Web theme modelled on OrbynAdmin

### D-051 Look and layout follow OrbynAdmin (MIT)

At the product owner's request the web app takes its look from [OrbynAdmin](https://github.com/masondevx/orbynadmin) (MIT, Next.js 16 + Tailwind 4 + shadcn/ui). We **rebuilt** its patterns on our stack rather than cloning the template: it uses shadcn's Radix style while we use Base UI (`base-nova`), and most of its 70 demo pages don't apply. Taken over: chart colour tokens, radius 0.65rem, scrollbar and touch-input CSS (credited in `globals.css`); the inset, icon-collapsible shadcn sidebar with a company switcher on top, grouped menu (Overview, Workforce, Operations, Company) and user menu at the bottom; the sticky translucent header with sidebar toggle, breadcrumb and theme toggle; the split-screen sign-in layout with a gradient panel (our own product text in place of its sample testimonial); stat cards. Not taken (yet): command palette, notifications, theme customizer, charts and data tables. Those come with the sprints that need them, each with pinned versions.

### D-052 New dependency: `next-themes` 0.4.6 (MIT)

Light/dark/system mode without a flash of the wrong theme on load (it sets the class on `<html>` before React runs). Same library OrbynAdmin uses.

### D-053 shadcn components added

`sidebar` (with `sheet`, `separator`, `skeleton`, `tooltip`), `dropdown-menu`, `avatar`, `breadcrumb`, `badge`. No new packages. The generated `hooks/use-mobile.ts` was rewritten with `useSyncExternalStore`, because the generated version sets state inside an effect and fails our lint rules.

---

## 2026-12-03 — Phase 0, Step 7: Login page and empty dashboard

No new npm dependencies. shadcn `input`, `label` and `card` were added (copied source files using the existing `@base-ui/react`).

### D-046 The web app proxies `/api/v1/*` to the API (same origin)

`next.config.ts` rewrites `/api/v1/:path*` to `${API_URL}/api/v1/:path*`. The browser only talks to the web app's origin, so Better Auth's session cookie is first-party on the web domain: no CORS, and no cross-site cookie blocking (Safari ITP, third-party cookie phase-out) when web and API end up on different domains. Mobile still calls the API directly with bearer tokens. `API_URL` is read when the web app is **built** (rewrites are compiled into the build), so it is declared on turbo's `build` env; `NEXT_PUBLIC_API_URL` is no longer used and was removed from `.env.example`.

### D-047 How the web app calls the API

- Client components: `api` from `@/lib/api` (generated client, same-origin base URL).
- Server components: `getServerApi()` / `getMe()` from `@/lib/api-server`, which call `API_URL` directly and forward the visitor's cookies. `getMe()` is wrapped in React `cache()`, so the layout and page share one `GET /api/v1/me` per request.
- Better Auth's sign-up/sign-in/sign-out aren't in the OpenAPI document (D-037), so `@/lib/auth-client` calls them with `fetch` (three small functions) instead of adding `better-auth`'s client package to the web app.

### D-048 Route protection

`src/proxy.ts` (Next 16's renamed middleware) sends visitors **without** a session cookie to `/login`; it is optimistic only. The real check is `getMe()` in the `(app)` layout (401 → `/login`), which also catches expired or revoked sessions. Signed-in visitors on `/login` and `/signup` are sent to `/dashboard` by the `(auth)` layout using the real check, never by the cookie alone, which would loop on a stale cookie.

### D-049 What the screens contain

`/login`, `/signup` (name, email, password), and `/dashboard` inside an app shell: the collapsible sidebar from plan §8 (Dashboard active; Projects, Workers, Attendance, Leave, Inventory, Payroll and Settings shown as "Soon" with no links, so nothing 404s), a header with the company name, user and sign-out, a welcome heading and either the user's companies with their role or an empty state. Creating a company and choosing between companies come in Sprint S1. `/` redirects to `/dashboard`. An `error.tsx` covers the API being unreachable.

### D-050 End-to-end smoke test in CI

`scripts/smoke-web.sh` (bash + curl, no new dependency) runs in CI's database job against production builds of the API and web app: sign up through the web app's proxy, check the dashboard shows the user and the empty state, sign out, and check the old session cookie is refused. A browser test runner (e.g. Playwright) can replace it when the UI grows.

---

## 2026-12-03 — Phase 0, Step 6: Tenant middleware

No new dependencies.

### D-041 The client picks the company with an `X-Company-Id` header

A user can belong to several companies (plan §6.1), so the company can't come from the session alone. Web and mobile send `X-Company-Id` (a company id from `GET /api/v1/me`) on company-scoped requests. A header, rather than a path segment (`/companies/:id/...`), keeps routes short and identical for every company. Routes declare it with `request: { headers: tenantHeadersSchema }` from `@workforce/validators`, so it appears in the OpenAPI document and the generated client.

### D-042 `requireTenant` checks membership, then services use `withTenant`

`requireTenant` (after `requireAuth`) checks the header, then `resolveTenant()` in `src/lib/tenant.ts` confirms an **active** membership in a company whose status is `trial` or `active`, and sets `c.var.tenant = { companyId, membershipId, role }` (`TenantEnv`). The lookup itself runs inside `withTenant`, so it is limited by RLS like any tenant query. Errors: no header → 400 `COMPANY_REQUIRED`; not a UUID → 400 `VALIDATION_ERROR`; not a member, membership invited or disabled → 403 `FORBIDDEN` (one answer for all, so nobody can probe which companies exist); suspended or cancelled company → 403 `COMPANY_INACTIVE`. Trial expiry is left to the billing sprint.

### D-043 One transaction per service call, not per request

The middleware does **not** wrap the whole request in a transaction. In Hono an error thrown by a handler is caught inside `next()` and turned into a response, so a request-wide transaction could commit after a failed request; it would also hold a database connection while the response is built. Services open `withTenant(db, companyId, (tx) => ...)` for exactly the queries that need to be atomic. This is the existing CLAUDE.md rule; the middleware only decides _which_ company.

### D-044 Role checks are not in this step

`c.var.tenant.role` is available, but the RBAC middleware and permission matrix (plan §4 "rbac", §6.1) come with the first modules that need them.

### D-045 Tests

`apps/api/src/middleware/tenant.test.ts` mounts a test-only company-scoped route (built exactly like a real module) and proves: 401 before the header is looked at; the header is in the OpenAPI document; and, against the database in CI, each error case above plus a member seeing only their own company's projects through RLS. No product endpoint was added for this.

---

## 2026-12-03 — Phase 0, Step 5: Better Auth and `GET /api/v1/me`

### D-033 New dependency: `better-auth` 1.7.29 (MIT)

The plan's auth library. 1.7.29 is the current stable release (1.8 is beta). Its own dependencies are MIT (`@better-auth/*`, `better-call`, `kysely`, `jose`, `@noble/*`, `nanostores`, `defu`, `rou3`). Telemetry is off (`telemetry: { enabled: false }`, also the default). `apps/api` now also depends on `@workforce/db` (workspace).

### D-034 Scope of this step

Plan §12 "first week" item 3: Better Auth wired into the Hono API plus `GET /api/v1/me`. **Email + password only**, with `requireEmailVerification: false` until an email service exists. Not in this step (later sprints): company sign-up (`POST /companies`), invitations, worker PIN login, email OTP, 2FA, the `devices` table, the tenant middleware (item 4) and the web login page (item 5).

### D-035 Better Auth maps onto our tables; ids are UUIDv7

- Drizzle adapter with `usePlural: true`: Better Auth's `user` is our `users` table (fields already match, D-028). New tables `sessions`, `accounts` (password hash lives here, scrypt), `verifications` — migration 0003.
- `advanced.database.generateId` uses `newId()`, so auth rows get UUIDv7 ids like everything else.
- The auth tables are system tables: no `company_id`, no `deleted_at` (Better Auth hard-deletes expired sessions and used tokens), FKs to `users` with `ON DELETE CASCADE`. RLS is enabled with no policy, and migration 0004 revokes all privileges from `workforce_tenant`, so tenant-scoped code cannot read session tokens or password hashes (tested).

### D-036 Web cookies + mobile bearer tokens

The `bearer` plugin (plan §4.4): sign-in returns the session token in the `set-auth-token` header (exposed via CORS); mobile sends `Authorization: Bearer <token>`. Web uses the `better-auth.session_token` cookie. Both work on every protected route.

### D-037 Auth routes live at `/api/v1/auth/*` and are not in our OpenAPI document

Better Auth's handler is mounted at `/api/v1/auth/*` (`sign-up/email`, `sign-in/email`, `sign-out`, `get-session`, …). They are Better Auth's own routes, not `createRoute()` routes, so they do not appear in `openapi.json` or `@workforce/api-client`; clients call them directly (or with Better Auth's client in the web step). Their errors are already `{ code, message }` (e.g. `INVALID_EMAIL_OR_PASSWORD`). The OpenAPI document declares `cookieAuth` and `bearerAuth` security schemes.

### D-038 Protected routes: `requireAuth` + `AuthedEnv`

`src/middleware/auth.ts` exports `requireAuth` (401 `UNAUTHORIZED` without a valid session; otherwise sets `c.var.user`/`c.var.session`) and `authSecurity` for route docs. Protected modules use `createRouter<AuthedEnv>()` so `c.var.user` is typed non-null. `GET /api/v1/me` returns the user and all their memberships (company id, name, slug, role, status); it is a system query on `db` limited to the signed-in user's own rows.

### D-039 API environment variables

`env.ts` adds `API_URL`, `DATABASE_URL` and `BETTER_AUTH_SECRET` (min 32 characters). They have development defaults (matching `.env.example`) so the API and its non-database tests run without a `.env`; with `NODE_ENV=production` the API refuses to start unless all URLs and the secret are set explicitly and the secret is not the dev one. `.env.example`'s secret placeholder is now 32+ characters, as Better Auth requires.

### D-040 Auth tests

`apps/api/src/modules/me/me.test.ts`: without a database it checks 401 and the OpenAPI entry; with `DATABASE_URL` (CI's database job) it signs up, calls `/me` with the cookie, signs in and calls `/me` with the bearer token, rejects a wrong password and an unknown token, checks only a hash is stored, and checks sign-out revokes the token. CI's database job now runs `turbo run test` for `@workforce/db` and `@workforce/api` (turbo builds the workspace packages first).

---

## 2026-12-03 — Phase 0, Step 4: Drizzle schema, migrations, tenant isolation

### D-026 New dependencies (`packages/db`)

| Package            | Version       | Licence    | Why                                        |
| ------------------ | ------------- | ---------- | ------------------------------------------ |
| `drizzle-orm`      | 0.45.4        | Apache-2.0 | ORM from the plan (1.0 is still beta)      |
| `drizzle-kit`      | 0.31.11       | MIT        | Migrations from the plan (dev)             |
| `pg` + `@types/pg` | 8.23.1        | MIT        | Postgres driver — see D-027                |
| `uuid`             | 14.0.3        | MIT        | UUIDv7 ids (Postgres 17 has no `uuidv7()`) |
| `vitest` + `vite`  | 5.1.2 + 8.4.1 | MIT        | Database tests (dev)                       |

drizzle-kit pulls in `esbuild`, whose install script pnpm blocks by default; it is approved in `pnpm-workspace.yaml` (`allowBuilds: esbuild: true`). It only checks esbuild's platform binary.

### D-027 `pg` (node-postgres) instead of `postgres` (postgres.js)

The plan's day-1 commands install `postgres`, which is licensed under the **Unlicense** — not on the MIT/BSD/Apache list in CLAUDE.md. `pg` is MIT, mature, and fully supported by Drizzle and Better Auth.

### D-028 Tables in this step

`companies`, `users`, `memberships`, `projects`, `project_sites`, `attendance_events` (the plan's first-week list). Conventions:

- UUIDv7 primary keys generated in the app (`newId()`); Drizzle `casing: 'snake_case'` maps camelCase fields to snake_case columns.
- Business tables have `company_id` (FK), `created_at`, `updated_at`, `deleted_at` (timestamptz, UTC) and an index starting with `company_id`.
- `users` and `memberships` follow Better Auth's required user fields so step 5 can map onto them instead of adding parallel tables. `memberships` holds the per-company role, worker `employee_code` (unique per company) and `pin_hash`.
- `project_sites`: fence is a polygon (`geofence`) **or** a circle (`center` + `radius_m`), enforced by a CHECK; GiST indexes on both.
- **Exception to the column rule:** `attendance_events` is append-only (plan §5), so it has `created_at` only — no `updated_at`/`deleted_at`. `(company_id, client_id)` is unique, making offline re-sends idempotent.

### D-029 PostGIS `geography`, with a fix-up for drizzle-kit

Locations use `geography(…, 4326)` (distances in metres, as the plan specifies). drizzle-kit wraps unknown types in quotes, producing invalid SQL, so `db:generate` runs `packages/db/scripts/fix-geography.ts` afterwards to unquote them. Values are written as EWKT (`'SRID=4326;POINT(lng lat)'`); services should use PostGIS functions in SQL to read and compare them.

### D-030 Tenant isolation: RLS + a non-owner role per transaction

- Migration 0000 (hand-written) creates the `workforce_tenant` role (NOLOGIN, not the table owner), the function `app_current_company_id()` (reads `app.company_id`, NULL if unset) and default grants: SELECT, INSERT, UPDATE on new tables — **no DELETE** (soft deletes only).
- Every table has RLS enabled. Business tables: policy `company_id = app_current_company_id()` for reads and writes. `companies`: own row only. `users`: read-only, and only users with a membership in the current company.
- `withTenant(db, companyId, fn)` runs `fn` in a transaction with `set_config('app.company_id', …, true)` and `SET LOCAL ROLE workforce_tenant`. Without a company set, tenant queries return nothing.
- Queries straight on `db` run as the connection user (table owner) and bypass RLS — meant for system work only (migrations, auth flows, jobs, super admin).
- Migration 0002 revokes UPDATE on `attendance_events`, making it append-only for tenants.

### D-031 Database tests run in CI

`packages/db/src/tenant.test.ts` seeds two companies and proves: each tenant sees only its own rows in every table; nothing is visible without a company; cross-company inserts fail and updates match nothing; attendance can't be updated and nothing can be deleted; geography distance works in metres; every table in `public` has RLS enabled. The tests skip when `DATABASE_URL` is unset (no local Docker) and run in CI's database job after `pnpm db:migrate` (run twice to prove re-runs are safe). CI's check job also fails if the schema changed without a committed migration.

### D-032 Vitest only looks in `src/`

`vitest.config.ts` in `apps/api` and `packages/db` sets `include: ['src/**/*.test.ts']`, so stale compiled tests in `dist/` are never run.

---

## 2026-12-03 — Phase 0, Step 3: CI (GitHub Actions)

### D-023 One workflow, two jobs

`.github/workflows/ci.yml` runs on every push (all branches) and pull request:

- **check:** `pnpm install --frozen-lockfile` → `format:check` → `lint` → `typecheck` → `test` → `build`, then `pnpm api:generate` and fail if `packages/api-client` changed (generated client must be committed and current, see D-020).
- **database:** starts the `db` service from the real `docker-compose.yml` (so `docker/postgres/init.sql` runs too) and runs `SELECT postgis_version();`. This is the Step 1 PostGIS check, run in CI because this development machine has no Docker. Database integration tests (Step 4 onwards) will run in this job.

A newer push to the same branch cancels the running workflow.

### D-024 Actions pinned to commit SHAs

`actions/checkout` v7.0.1, `pnpm/action-setup` v6.1.1 and `actions/setup-node` v7.2.0 are pinned by full commit SHA (version in a comment), so a moved tag can't change what runs. Runner pinned to `ubuntu-24.04`; Node from `.nvmrc`; pnpm from `packageManager`. Workflow permissions are read-only (`contents: read`).

### D-025 `pnpm format:check`

New root script (`prettier --check .`) so CI fails on unformatted files without rewriting them.

---

## 2026-12-03 — Phase 0, Step 2: API foundation

### D-014 New dependencies

| Package              | Version             | Where            | Why                                                                   |
| -------------------- | ------------------- | ---------------- | --------------------------------------------------------------------- |
| `@hono/zod-openapi`  | 1.6.3 (MIT)         | api              | Routes defined with Zod produce the OpenAPI document (plan §4 rule 2) |
| `zod`                | 4.6.7 (MIT)         | api              | Direct import for env validation (already used by validators)         |
| `vitest` + `vite`    | 5.1.2 + 8.4.1 (MIT) | api (dev)        | Test runner named in the plan (§10); `vite` is its required peer      |
| `openapi-fetch`      | 0.17.0 (MIT)        | api-client       | Tiny typed `fetch` wrapper; works in Next.js and React Native/Expo    |
| `openapi-typescript` | 7.13.0 (MIT)        | api-client (dev) | Generates TypeScript types from the OpenAPI document                  |

`openapi-typescript` declares `typescript ^5.x` as a peer; it works with 6.0.3 (pnpm shows a peer warning). Revisit if it breaks.

### D-015 Shared schemas stay plain Zod; names come from `.meta({ id })`

`@workforce/validators` imports `zod`, not `@hono/zod-openapi`, so the web and mobile apps don't pull in OpenAPI libraries. Schemas that should appear as named components in the spec use zod 4's `.meta({ id: 'Name' })`. Because of this, `openAPIRegistry.register()` (which needs zod-openapi's patched Zod) is not used; a schema becomes a component by being referenced from a route.

### D-016 One error model

- Body is always `{ code, message, details? }` (`errorResponseSchema` in validators).
- Throw `ApiError(status, code, message, details?)` from services or routes; `middleware/error-handler.ts` formats it. Unknown errors become `500 INTERNAL_ERROR` with a generic message, logged with the request id.
- Unknown routes: `404 NOT_FOUND`.
- Request validation failures: `400 VALIDATION_ERROR` with Zod `issues` in `details`. Business-rule failures use `422` with a specific code (e.g. `OUTSIDE_GEOFENCE`, as in the plan).
- Every route spreads `...errorResponses(…)` into its OpenAPI `responses`, so the spec and the client know the error shape.

### D-017 Routers come from `createRouter()`

`lib/create-router.ts` returns an `OpenAPIHono` with the shared validation hook and typed context (`requestId`). The app and every module router use it. Modules are mounted at their full path: `app.route('/api/v1/<module>', routes)`.

### D-018 Request id and CORS

Hono's built-in `requestId()` sets `X-Request-Id` on every response. CORS on `/api/v1/*` allows only `APP_URL` with credentials (ready for cookie auth on the web); mobile apps don't need CORS.

### D-019 Environment validated at startup

`apps/api/src/lib/env.ts` parses `process.env` with Zod and exits with a readable message if invalid. Only variables in use are listed (`NODE_ENV`, `PORT`, `APP_URL`); later steps add theirs. `dev` and `start` load the root `.env` with Node's `--env-file-if-exists` (no dotenv dependency).

### D-020 Generated API client is committed

`pnpm api:generate` exports the spec without starting the server (`apps/api/src/scripts/export-openapi.ts` → `packages/api-client/openapi.json`) and generates `packages/api-client/src/schema.ts`. Both files are committed so builds don't depend on running the API, and spec changes show up in code review. Run it after changing any route. A CI check that they're up to date comes with the CI step.

### D-021 Web app uses only the generated client

`apps/web/src/lib/api.ts` creates the client; pages call `api.GET('/api/v1/...')`. The web app no longer depends on `@workforce/validators` directly.

### D-022 API build excludes tests and scripts

`apps/api/tsconfig.build.json` excludes `*.test.ts` and `src/scripts/` from `dist/`; `tsconfig.json` (typecheck) still covers them. Tests live next to the code (`src/**/*.test.ts`).

---

## 2026-12-03 — Phase 0, Step 1: monorepo foundation

### D-001 Stack (from the plan)

Turborepo + pnpm workspaces; Next.js (App Router) + Tailwind v4 + shadcn/ui for the web; Hono on Node for the API under `/api/v1`; Zod for shared schemas; PostgreSQL 17 + PostGIS, Valkey and MinIO for local services. All business logic lives in `apps/api`; the web app (and the later Expo app) only call the API.

### D-002 Pinned versions

All dependencies use exact versions (no `^`/`~`). Current stable at the time of setup:

| Tool              | Version       | Note                                    |
| ----------------- | ------------- | --------------------------------------- |
| Node              | 24 (`.nvmrc`) | LTS                                     |
| pnpm              | 12.25.1       | `packageManager` in root `package.json` |
| Turborepo         | 2.11.13       |                                         |
| TypeScript        | **6.0.3**     | Not 7.x — see D-003                     |
| ESLint            | **9.39.5**    | Not 10.x — see D-004                    |
| Next.js           | 16.5.0        | React 19.3.1                            |
| Tailwind CSS      | 4.3.5         |                                         |
| Hono              | 4.13.23       | `@hono/node-server` 2.1.11              |
| Zod               | 4.6.7         |                                         |
| Prettier          | 3.10.1        |                                         |
| typescript-eslint | 8.74.0        |                                         |

### D-003 TypeScript 6.0, not 7.0

TypeScript 7 (the native Go port) is the latest release, but `typescript-eslint` 8.74 and `eslint-config-next` 16.5 require `typescript < 6.1`. Revisit when typescript-eslint supports TS 7.

### D-004 ESLint 9, not 10

`eslint-config-next` 16.5 depends on `eslint-plugin-react`, `eslint-plugin-import` and `eslint-plugin-jsx-a11y`, which only support ESLint ≤ 9. ESLint 9 is marked end-of-life by the ESLint team, so pnpm shows a deprecation warning. Upgrade to ESLint 10 once Next's lint config supports it.

### D-005 Run TypeScript with Node's built-in type stripping (no tsx/ts-node)

`apps/api` and `apps/worker` run `.ts` files directly with Node 24 (`node --watch src/index.ts`) and build with plain `tsc`. This avoids an extra dev dependency. Consequences, enforced by `tsconfig.node.json`:

- relative imports use the `.ts` extension (`./app.ts`); `rewriteRelativeImportExtensions` turns them into `.js` in `dist/`
- `erasableSyntaxOnly: true` — no `enum`, `namespace` or constructor parameter properties

### D-006 Internal packages are compiled to `dist/`

`packages/*` build with `tsc` and export `dist/index.js` + `.d.ts`. Turbo's `^build` dependency builds them before `dev`, `typecheck`, `test` and dependents' `build`; `dev` runs `tsc --watch` in each package. Works the same for Node, Next.js and (later) Expo without per-app transpile settings.

### D-007 Turbo `envMode: "loose"`

Env vars are passed through to tasks unfiltered so local `.env` values reach dev servers. `NEXT_PUBLIC_*` is still declared on `build` so the web build cache changes when those inlined values change.

### D-008 shadcn/ui: `base-nova` preset (Base UI)

`shadcn init -d` (defaults) chose the `base-nova` style on Base UI (`@base-ui/react`, MIT), neutral base colour, CSS variables and the Geist font via `next/font`. Only the `button` component is installed. shadcn added these dependencies: `@base-ui/react`, `class-variance-authority` (Apache-2.0), `cn` (MIT, shadcn's own helper), `shadcn` (MIT, provides `shadcn/tailwind.css`), `tw-animate-css` (MIT) and `lucide-react`.

**Licence note:** `lucide-react` is **ISC**, a permissive licence equivalent to MIT, but not literally MIT/BSD/Apache. Accepted as permissive; revisit if a strict MIT/BSD/Apache-only policy is required.

### D-009 Next.js agent files disabled

Next.js 16.5 writes an `AGENTS.md` into `apps/web` on every `next dev`. Disabled with `agentRules: false` and `experimental.agentUpgrade: false` in `next.config.ts`; rules for AI assistants live in the root `CLAUDE.md` (which points to Next's bundled docs).

### D-010 Home page validates the health response with the shared schema

`apps/web` depends on `@workforce/validators` and checks the `/api/v1/health` response with `healthResponseSchema.safeParse`. This shows the shared-schema wiring works; it will be replaced by the generated `@workforce/api-client`.

### D-011 pnpm release-age exclusions

pnpm 12 holds back packages released less than a day ago. Next.js 16.5.0 was released on 2026-12-02, so pnpm added it (and its `@next/*` packages) to `minimumReleaseAgeExclude` in `pnpm-workspace.yaml`. These entries can be removed after a while.

### D-012 Local MinIO is dev-only

MinIO server is AGPL-3.0. It runs only as a separate local Docker service (as the plan says) and is never bundled into or linked by the product; production uses Cloudflare R2. Note: MinIO no longer publishes regularly updated community Docker images, so `minio/minio` may be stale. Consider an S3-compatible alternative for local development in a later step.

### D-013 LF line endings in the repo

`.gitattributes` sets `* text=auto eol=lf` so Windows checkouts (with `core.autocrlf=true`) don't turn files into CRLF, which would fight Prettier's LF default and show false diffs.
