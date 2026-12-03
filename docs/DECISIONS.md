# Architecture decision log

Newest first. Each entry: date, decision, why, and what it affects. Add an entry whenever a task makes a decision that isn't already in `docs/PROJECT_PLAN.md`.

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
