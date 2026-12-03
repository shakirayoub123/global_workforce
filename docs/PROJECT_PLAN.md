# Workforce SaaS – Full Project Plan

_Version 1.0 · 3 Dec 2026_

A multi-tenant SaaS for companies with field workforces: one place for projects, GPS attendance, leave, inventory and payroll. Build the web app and an API-first backend first; the mobile app comes later on the same API. Run everything on free tiers and open-source tools until customers pay.

---

## Table of contents

1. Product overview
2. Tech stack (free and open source)
3. Architecture
4. API-first backend rules
5. Database design
6. Module specs and endpoints
7. UI, UX and theme
8. Roadmap and sprint plan
9. Free hosting and zero-cost setup
10. Security, testing and DevOps
11. Pricing, go-to-market and risks
12. Getting started (day 1 commands)
13. Launch checklist

---

## 1. Product overview

**Core promise:** "Know who is on site, what they are doing, and what to pay them — without spreadsheets."

**Target customers:** construction companies, logistics and delivery teams, manufacturing units, field service organisations, contractors and agencies. Start with Indian construction and contractor firms with 20–500 workers.

| Role | Uses it to | Main surface |
| --- | --- | --- |
| Super Admin (you) | Manage companies, plans, billing, platform health | Super admin panel |
| Company Admin | Set up projects, workers, salaries, inventory, holidays | Web dashboard |
| Manager | Run assigned projects, approve leave, fix attendance | Web now, manager app later |
| Worker | Check in/out, see tasks, request leave | Mobile web (PWA) now, worker app later |

**Year-one goals**

- MVP live with 3 pilot companies within 14 weeks
- 20 paying companies and 1,000 active workers by month 9
- Payroll from attendance with zero manual edits for 80% of workers
- Check-in under 10 seconds on a low-end Android phone

---

## 2. Tech stack (free and open source)

Every library below is MIT, BSD, Apache or PostgreSQL licensed, so you can sell the product as SaaS or install it on a client's servers. Avoid AGPL libraries inside the product.

| Layer | Choice | Why |
| --- | --- | --- |
| Monorepo | Turborepo + pnpm | Shared types, schemas and UI across web, API, mobile |
| Web app | Next.js (App Router), React 19, TypeScript | Fast dashboards; you already know it |
| UI | Tailwind CSS v4, shadcn/ui, TanStack Table, Recharts | Modern look, strong data grids |
| Data fetching | TanStack Query + generated typed API client | Same client works in Expo later |
| API | Hono + `@hono/zod-openapi` on Node | Typed, fast, auto OpenAPI docs |
| Validation | Zod (shared package) | One schema for web, API, mobile |
| Database | PostgreSQL 17 + PostGIS | Relational data + geo-fence queries |
| ORM | Drizzle ORM + drizzle-kit | Type-safe SQL, supports PostGIS |
| Tenancy | `company_id` on every table + Postgres Row Level Security | Data isolation even if code has a bug |
| Auth | Better Auth (organization plugin, bearer tokens, 2FA) | Multi-company roles, web + mobile |
| Worker login | Employee code + PIN (free); WhatsApp OTP later as paid add-on | Avoids SMS costs |
| Jobs | BullMQ + Valkey (open-source Redis) | Payroll runs, alerts, PDFs |
| Real-time | Socket.IO | Live check-ins, chat later |
| Files | Cloudflare R2 via presigned URLs (MinIO locally) | Selfies, documents, PDFs |
| Maps | MapLibre GL + Protomaps / MapTiler free tier | No Google Maps bill |
| Email | Resend or Brevo (free tiers) + React Email | Invites, payslips, alerts |
| Push | Firebase Cloud Messaging / Expo Push | Free |
| Payments | Razorpay Subscriptions (Stripe for international) | No monthly fee, % per payment |
| PDFs | `@react-pdf/renderer` | Payslips, reports |
| i18n | `next-intl` | Hindi + English first |
| Monitoring | Sentry, PostHog, UptimeRobot / Better Stack | Free tiers |
| Mobile (later) | Expo + expo-location, expo-camera, expo-sqlite | Reuses React skills and shared packages |

**Repository layout**

```
workforce/
  apps/
    web/          Next.js dashboard (admin, manager, worker PWA)
    api/          Hono REST API  /api/v1
    worker/       BullMQ job processors
    mobile/       Expo app (phase 3)
  packages/
    db/           Drizzle schema, migrations, seed
    validators/   Zod schemas + shared types
    api-client/   Generated typed client from OpenAPI
    ui/           Shared shadcn components
    config/       ESLint, TS, Tailwind presets
  docker-compose.yml
  turbo.json
```

---

## 3. Architecture

```
 ┌───────────────┐   ┌────────────────────┐   ┌───────────────┐
 │ Web dashboard │   │ Mobile app (later) │   │  Super admin  │
 │   Next.js     │   │       Expo         │   │               │
 └───────┬───────┘   └─────────┬──────────┘   └───────┬───────┘
         └─────────────────────┼──────────────────────┘
                               ▼
        ┌──────────────────────────────────────────────┐
        │        API · Hono REST /api/v1               │
        │ auth · tenant + RBAC · modules · OpenAPI · WS│
        └───────┬──────────────────┬───────────────┬───┘
                ▼                  ▼               ▼
      ┌──────────────────┐ ┌──────────────┐ ┌──────────────┐
      │ Postgres+PostGIS │ │ Valkey+BullMQ│ │ Cloudflare R2│
      │ Drizzle · RLS    │ │ queues, cache│ │ files        │
      └────────▲─────────┘ └──────┬───────┘ └──────────────┘
               │                  ▼
               │          ┌──────────────┐   ┌──────────────────────┐
               └──────────│  Job worker  │──▶│ Email, WhatsApp,     │
                          │ payroll, etc │   │ push, Razorpay       │
                          └──────────────┘   └──────────────────────┘
```

Every client uses the same API. Heavy work (payroll, attendance roll-ups, messages) runs in the separate job worker.

---

## 4. API-first backend rules

The web app gets no special access. Everything goes through the same versioned REST API the mobile app will use.

1. **No business logic in Next.js.** Server actions and route handlers only call the API. Logic lives in `apps/api/src/modules/*/service.ts`.
2. **REST + OpenAPI.** Define every route with Zod via `@hono/zod-openapi`; generate `packages/api-client` from the spec.
3. **Versioned from day one:** `/api/v1/...`. Breaking changes go to `v2`; old app builds keep working.
4. **Token auth that works on phones.** Cookies on web, bearer tokens on mobile. A `devices` table stores push tokens and allows per-device logout.
5. **Offline-ready attendance.** Each check-in carries `clientId` (idempotency key), device time `capturedAt`, GPS `lat/lng/accuracy`, `isMocked` and `selfieKey`. The server decides inside/outside with PostGIS and never trusts the device.
6. **Presigned uploads.** Client calls `POST /v1/uploads` for a URL, uploads straight to R2, then sends only the key.
7. **Mobile-friendly responses.** Cursor pagination, one error shape `{ code, message, details }`, a `GET /v1/me` bootstrap call, `updated_at` + soft deletes for "changes since" sync.
8. **UTC everywhere.** Store timestamps in UTC; each company has a time zone for shifts, lateness and payroll.
9. **One notification service.** `notify(userId, event, data)` picks email, WhatsApp or push from preferences.
10. **Permissions in the API.** Middleware resolves `company_id` and role from the token, checks permission per route, and sets the Postgres RLS variable per request.

**API module layout**

```
apps/api/src/
  modules/<module>/
    routes.ts    HTTP + OpenAPI definitions (thin)
    service.ts   business logic (reused by jobs)
    repo.ts      Drizzle queries
    schema.ts    Zod request/response schemas
  middleware/    auth, tenant, rbac, rate-limit, request-id
  lib/           db, storage, queue, notify, geo, pdf
```

**Example: check-in**

```json
POST /api/v1/attendance/check-in
{
  "clientId": "9b1c…",
  "projectId": "prj_123",
  "capturedAt": "2026-12-03T08:52:10+05:30",
  "location": { "lat": 19.0760, "lng": 72.8777, "accuracy": 8, "isMocked": false },
  "selfieKey": "selfies/2026/12/abc.jpg"
}
→ 201 { "id": "att_…", "status": "ON_TIME", "insideFence": true, "distanceM": 42 }
→ 422 { "code": "OUTSIDE_GEOFENCE", "message": "You are 380 m from the site" }
```

---

## 5. Database design

About 35 tables in one Postgres database. Every business table has `company_id`, `created_at`, `updated_at`, `deleted_at`, with RLS policies filtering by the current company. IDs are UUIDv7 (sortable, safe to generate on the phone).

| Module | Tables | Key columns |
| --- | --- | --- |
| Platform | `plans`, `subscriptions`, `invoices`, `platform_settings` | plan limits (max workers, features JSON), status, `trial_ends_at`, Razorpay ids |
| Tenancy and auth | `companies`, `users`, `memberships`, `sessions`, `devices`, `invitations` | company timezone, currency; membership role (admin / manager / worker); device `push_token`; worker `employee_code`, `pin_hash` |
| Workers | `worker_profiles`, `skills`, `worker_skills`, `documents` | phone, `pay_type` (daily/monthly), rate, bank details (encrypted), document type + R2 key + expiry |
| Projects | `projects`, `project_sites`, `project_members` | type (regular / gps), dates, status; site `geofence geography(Polygon)` or centre + `radius_m` |
| Tasks | `tasks`, `task_assignees`, `task_comments` | `parent_id` (subtasks), status, priority, `due_at`, progress % |
| Shifts and holidays | `shifts`, `holidays`, `leave_types`, `leave_balances` | start/end time, grace minutes, weekly off; yearly leave quota |
| Attendance | `attendance_events`, `attendance_days`, `regularization_requests` | event: `client_id` (unique), type in/out, `captured_at`, `received_at`, `location geography(Point)`, accuracy, `is_mocked`, `inside_fence`, `selfie_key`; day: `first_in`, `last_out`, `worked_minutes`, status (present / late / half_day / absent / leave) |
| Leave | `leave_requests` | type, from/to, `half_day`, reason, status, `approver_id` |
| Inventory | `items`, `stock_locations`, `stock_movements`, `material_issues`, `damage_reports`, `stock_levels` | movement type (in / out / transfer / issue / return / damage), qty, unit, project, worker; `reorder_level` |
| Payroll | `salary_structures`, `payroll_runs`, `payslips`, `payslip_lines`, `advances`, `overtime_rules` | run period, status (draft / locked / paid); line type (basic / OT / deduction / advance recovery) |
| Communication | `announcements`, `notifications`, `notification_preferences` | channel, template, `read_at` |
| Audit | `audit_logs` | actor, action, entity, before/after JSON, ip |

**Rules that save pain later**

- `attendance_events` is append-only (raw truth). `attendance_days` is computed by a job and recomputed after a regularisation.
- Never edit stock directly: `stock_levels` is derived from `stock_movements`.
- Payroll runs lock once approved; corrections become adjustment lines in the next run.
- Store money as integer paise (`bigint`), never floats.
- Index every `(company_id, …)` lookup, plus a GiST index on site geofences.

---

## 6. Module specs and endpoints

All routes are under `/api/v1`.

### 6.1 Auth, companies and roles
- Company sign-up with 14-day free trial; admin invites managers and workers
- Admins and managers: email + password (+ optional 2FA) or email OTP
- Workers: employee code + PIN set by admin (WhatsApp OTP later)
- Permission matrix per role; one user can belong to several companies
- `POST /auth/login`, `POST /auth/pin-login`, `POST /auth/email-otp`, `GET /me`, `POST /companies`, `POST /invitations`, `GET/PATCH /members/:id`

### 6.2 Projects, sites and tasks
- Regular or GPS-based projects with one or more sites drawn on a map (polygon or circle + radius)
- Tasks with unlimited subtasks, assignees, due dates, board and timeline views
- Progress rolls up from subtasks → tasks → project
- `GET/POST /projects`, `POST /projects/:id/sites`, `POST /projects/:id/members`, `GET/POST /tasks`, `PATCH /tasks/:id`, `POST /tasks/:id/comments`

### 6.3 GPS attendance
- Check-in/out only inside the site fence (tolerance, e.g. 50 m + GPS accuracy)
- Optional selfie; flag mocked locations and accuracy worse than 100 m for review
- Offline queue on device; server accepts late events by `capturedAt` within 48 hours
- Nightly job builds `attendance_days`: late, half-day, absent, overtime minutes
- Live board for managers: who is in, late, outside fence
- `POST /attendance/check-in`, `POST /attendance/check-out`, `POST /attendance/sync`, `GET /attendance/days`, `GET /attendance/live`

### 6.4 Regularisation and leave
- Worker requests a fix with a reason; manager approves or rejects; the day is recomputed
- Leave types, yearly balances, half-days, company holiday calendar
- Approval: manager first, admin fallback; notifications at each step
- `POST /regularizations`, `POST /regularizations/:id/decision`, `POST /leaves`, `POST /leaves/:id/decision`, `POST /leaves/:id/cancel`, `GET /leave-balances`

### 6.5 Workers
- Profile, KYC documents with expiry reminders, skills with ratings, project history
- Bulk import from Excel/CSV
- `GET/POST /workers`, `POST /workers/import`, `POST /workers/:id/documents`, `PUT /workers/:id/skills`

### 6.6 Inventory
- Item catalogue with units; stock per project/store
- Movements: receive, transfer, issue to worker, return, damage/loss with photo
- Low-stock alerts; stock ledger report
- `GET/POST /items`, `POST /stock/movements`, `GET /stock/levels`, `POST /stock/issues`, `POST /stock/damage`

### 6.7 Payroll
- Salary structure per worker: daily or monthly rate, allowances, deductions
- Pay = paid days × rate + OT hours × OT rate − advances − deductions
- Monthly run: draft → review → lock → mark paid; payslip PDFs by email (WhatsApp later)
- Advance requests with approval and auto-recovery over N months
- Bank transfer file and salary register export; PF/ESI fields kept for later
- `POST /payroll/runs`, `GET /payroll/runs/:id`, `POST /payroll/runs/:id/lock`, `GET /payslips/:id/pdf`, `POST /advances`

### 6.8 Super admin
- Companies, plan, usage (workers, storage), suspend/reactivate
- Plans and feature flags, coupons, invoices, platform metrics, audit log viewer
- `/admin/companies`, `/admin/plans`, `/admin/metrics`, `/admin/audit`

### 6.9 Later modules
- Chat per project and task, voice notes, broadcast announcements
- Performance score = attendance % + on-time tasks + skill rating
- White label and custom domains, GPS heatmaps, safety checklists, emergency SOS

---

## 7. UI, UX and theme

Two experiences on one design system: a calm, dense dashboard for the office, and a big-button, low-reading screen for the field.

**Design system**
- Primary: deep teal `#0F6E56` on white / near-black; full dark mode
- Status colours only for status: green present, amber late, red absent or outside fence
- Font: Inter or Geist, tabular numbers in tables
- shadcn/ui components, 8 px spacing grid, 8 px radius, no heavy shadows

**Admin and manager dashboard**
- Collapsible sidebar: Dashboard, Projects, Workers, Attendance, Leave, Inventory, Payroll, Settings
- KPI cards (on site, late, pending approvals, low stock) and a live site map
- Command palette (Ctrl/Cmd + K)
- Slide-over panels for create/edit; inline approve/reject in lists
- Saved filters and Excel export on every table
- Onboarding checklist: add site → invite workers → first check-in → first payroll

**Worker screen (PWA now, app later)**
- One big Check in / Check out button with "You're inside the site · ±8 m"
- Icons and colour over text; Hindi + English first, then Marathi, Tamil, Telugu, Bengali
- Works on 2 GB-RAM Android phones and slow 3G; installable PWA
- Today's tasks, attendance calendar, leave request in 3 taps

**Trust details**
- Each attendance record shows time, distance from site, accuracy and selfie
- Every manager change is visible to the worker with a reason

---

## 8. Roadmap and sprint plan

About 40 weeks for one full-time developer (roughly half with two). Two-week sprints. Don't start a phase until the previous gate is met.

| Sprint | Weeks | Build | Done when |
| --- | --- | --- | --- |
| **Phase 0 — Foundation** | | | |
| S0 | 1–2 | Turborepo, Next.js, Hono API, Drizzle + Postgres/PostGIS, Better Auth, Docker Compose, CI, staging on Coolify, Sentry | A user can sign up and see an empty dashboard on staging |
| **Phase 1 — MVP** | | | |
| S1 | 3–4 | Companies, memberships, roles, RLS, invitations, PIN login, `GET /me` | Admin invites a worker who logs in with code + PIN |
| S2 | 5–6 | Workers (profiles, documents, Excel import), projects, sites on a map | Admin draws a site fence and assigns 50 imported workers |
| S3 | 7–8 | GPS check-in/out, selfie upload, offline queue (PWA), live board | Worker checks in inside the fence; outside is refused |
| S4 | 9–10 | Shifts, holidays, daily attendance job, regularisation, leave + approvals | Late/absent correct for a test month |
| S5 | 11–12 | Tasks and subtasks, assignment, progress, email notifications | Manager assigns tasks; worker completes them |
| S6 | 13–14 | Plans, trial, Razorpay subscription, super admin basics, onboarding, polish | **Gate 1:** 3 pilot companies using it daily |
| **Phase 2 — Money and materials** | | | |
| S7 | 15–16 | Salary structures, overtime rules, advances | Salary configured for every pilot worker |
| S8 | 17–18 | Payroll runs, payslip PDFs, bank export | Pilot payroll matches their manual sheet |
| S9 | 19–20 | Inventory: items, stores, movements, issues, damage | Stock ledger balances for a pilot site |
| S10 | 21–22 | Low-stock alerts, reports, audit log, performance tuning | **Gate 2:** 10 paying companies |
| **Phase 3 — Mobile apps** | | | |
| S11 | 23–26 | Expo worker app: login, native GPS + camera, SQLite offline sync, tasks, leave | Worker app in Play Store internal testing |
| S12 | 27–30 | Manager app: approvals, live attendance, progress; push notifications | **Gate 3:** apps live on Play Store and App Store |
| **Phase 4 — Grow** | | | |
| S13+ | 31–40 | Chat, voice notes, announcements, performance scores, white label, heatmaps, SOS | Driven by paying customers |

**Every sprint:** plan Monday → build → demo on staging at the end of week 2 → deploy → release notes.

---

## 9. Free hosting and zero-cost setup

Approximate free limits from memory — confirm on each provider's pricing page before relying on them.

| Need | Free option | Free limit (approx.) |
| --- | --- | --- |
| Server for API, worker, DB, Valkey | Oracle Cloud Always Free ARM VM + Coolify | Up to 4 cores, 24 GB RAM |
| Managed database (alternative) | Neon or Supabase (PostGIS) | ~0.5 GB; Supabase pauses idle projects |
| Web app hosting | Cloudflare Pages, or the same VM | Generous; commercial use allowed |
| File storage | Cloudflare R2 | 10 GB, no egress fees |
| DNS and SSL | Cloudflare | Free |
| Email | Resend / Brevo | ~3,000/month / ~300/day |
| Push | Firebase Cloud Messaging, Expo Push | Free |
| Map tiles | Protomaps (PMTiles on R2) / MapTiler free | Free / limited |
| Errors | Sentry Developer | ~5k errors/month |
| Analytics | PostHog | ~1M events/month |
| Uptime | UptimeRobot / Better Stack | Free monitors |
| Code + CI | GitHub + Actions | ~2,000 CI minutes/month |
| Design | Figma free / Penpot | Free |
| Payments | Razorpay | No fixed fee, % per payment |

**Watch out**
- Vercel Hobby is non-commercial only. Fine for development, not once customers pay.
- SMS OTP always costs money. Use employee code + PIN for workers and email OTP for admins.
- WhatsApp business-initiated (template) messages are paid per message. Start with email and push.
- Don't use Google Maps, and don't load tiles from openstreetmap.org in production.
- Only real costs: domain (~₹800–1,000/year); Play Store ~US$25 once and Apple ~US$99/year at phase 3.

**Zero-cost path**
1. **Build:** everything locally with Docker Compose (Postgres + PostGIS, Valkey, MinIO).
2. **Pilot:** one Oracle free VM running Coolify (API, worker, Postgres, Valkey) + Cloudflare (DNS, Pages, R2).
3. **Paying customers:** move the database to managed Postgres or a paid VM; everything else stays the same because it's Docker.

Back up the database to R2 every night from day one. Free VMs can be reclaimed.

---

## 10. Security, testing and DevOps

**Security**
- RLS + `company_id` checks in every service; an automated test proves one company can't read another's rows
- Rate limits on login, PIN and check-in routes; lock PIN after 5 failed attempts
- Hash PINs (argon2); encrypt bank and ID numbers at column level
- Signed, expiring URLs for selfies and documents
- Audit log for logins, role changes, attendance edits, payroll locks
- Follow India's DPDP Act: consent at onboarding, export and delete on request, location only at check-in/out
- Nightly backups; test a restore every month

**Testing**
- Vitest unit tests for payroll, lateness and geo-fence logic (the parts that cost money if wrong)
- API integration tests against real Postgres in Docker (Testcontainers)
- Playwright end-to-end: sign-up, check-in, leave approval, payroll run
- Seed script: demo company with 3 projects, 60 workers, 2 months of attendance

**DevOps**
- GitHub Actions: lint, type-check, test, build on every PR
- Environments: local (Docker Compose), staging, production (both on Coolify)
- Drizzle migrations run on deploy; feature flags for risky features

---

## 11. Pricing, go-to-market and risks

**Suggested plans (validate with pilots)**

| Plan | Price | Includes |
| --- | --- | --- |
| Starter | ₹999/month base + ₹29 per worker | Up to 50 workers, GPS attendance, leave, tasks |
| Growth | ₹2,499/month base + ₹49 per worker | Payroll, inventory, WhatsApp alerts, reports |
| Enterprise | Custom | White label, custom domain, SSO, SLA, API access, on-premise option |

All plans: 14-day free trial, 2 months free on yearly billing.

**Selling to clients later:** because the stack is open source and Dockerised, you can also sell a self-hosted licence or a white-label deployment to large clients.

**Go-to-market**
1. Interview 15 contractors and site managers before S3; recruit 3 free pilots in exchange for weekly feedback
2. Landing page in Hindi and English with a 2-minute demo video and a WhatsApp contact button
3. Channels: contractor WhatsApp groups, LinkedIn, YouTube shorts on stopping attendance fraud, local builder associations
4. Referral: 1 month free for each referred paying company

**Risks**

| Risk | Response |
| --- | --- |
| Fake GPS and buddy check-ins | Mock-location flag, selfie, accuracy limits, manager review queue |
| Poor network on sites | Offline queue with device time; 48-hour sync window |
| Payroll errors lose trust | Unit-tested formulas, draft-review-lock flow, compare with pilot's sheet |
| Scope creep | Strict phase gates; later modules only when paying customers ask |
| Low-literacy workers | Icons, local languages, voice prompts later |
| Free VM reclaimed or down | Nightly backups to R2; everything in Docker so it moves in an hour |
| Solo-developer burnout | Two-week sprints, managed services, no custom infrastructure |

---

## 12. Getting started (day 1 commands)

```bash
# 1. Create the monorepo
pnpm dlx create-turbo@latest workforce
cd workforce

# 2. Web app
pnpm create next-app@latest apps/web --ts --tailwind --app --src-dir
cd apps/web && pnpm dlx shadcn@latest init && cd ../..

# 3. API
pnpm create hono@latest apps/api        # choose the "nodejs" template
pnpm --filter api add @hono/zod-openapi zod better-auth bullmq

# 4. Database package
mkdir -p packages/db && cd packages/db && pnpm init
pnpm add drizzle-orm postgres && pnpm add -D drizzle-kit
cd ../..
```

**docker-compose.yml (local services)**

```yaml
services:
  db:
    image: postgis/postgis:17-3.5
    environment:
      POSTGRES_USER: app
      POSTGRES_PASSWORD: app
      POSTGRES_DB: workforce
    ports: ["5432:5432"]
    volumes: [dbdata:/var/lib/postgresql/data]
  valkey:
    image: valkey/valkey:8
    ports: ["6379:6379"]
  minio:
    image: minio/minio
    command: server /data --console-address ":9001"
    environment:
      MINIO_ROOT_USER: minio
      MINIO_ROOT_PASSWORD: minio12345
    ports: ["9000:9000", "9001:9001"]
volumes:
  dbdata:
```

**.env (API)**

```
DATABASE_URL=postgres://app:app@localhost:5432/workforce
REDIS_URL=redis://localhost:6379
S3_ENDPOINT=http://localhost:9000
S3_ACCESS_KEY=minio
S3_SECRET_KEY=minio12345
S3_BUCKET=workforce
BETTER_AUTH_SECRET=change-me
APP_URL=http://localhost:3000
API_URL=http://localhost:8787
```

**First week order**
1. `docker compose up -d`, enable PostGIS: `CREATE EXTENSION IF NOT EXISTS postgis;`
2. Drizzle schema: `companies`, `users`, `memberships`, `projects`, `project_sites`, `attendance_events`
3. Better Auth wired into the Hono API; `GET /api/v1/me`
4. Tenant middleware that sets `app.company_id` for RLS
5. Next.js login page + empty dashboard calling the API through the generated client
6. GitHub Actions CI; staging on Coolify

---

## 13. Launch checklist

- [ ] Terms of service, privacy policy, DPDP consent flow
- [ ] Razorpay live mode, GST invoices
- [ ] Backups and restore tested
- [ ] Status page and support WhatsApp number
- [ ] Help centre: 10 short how-to articles and videos
- [ ] Demo company for sales calls
- [ ] Error alerts going to your phone

**Next steps this week**

- [ ] Set up the monorepo, Docker Compose and staging (S0)
- [ ] Write the Drizzle schema for tenancy, workers, projects, sites, attendance
- [ ] Book 5 contractor interviews
