# Architecture decision log

Newest first. Each entry: date, decision, why, and what it affects. Add an entry whenever a task makes a decision that isn't already in `docs/PROJECT_PLAN.md`.

---

## 2026-12-10 — Sprint S5, Step 3: Worker task screens and comments

### D-156 Task comments are plain text and can't be edited

`task_comments` (company-scoped, RLS) stores a trimmed text body of 1–2000 characters, the author and the time. There is no editing or deleting in Phase 1, so the thread is a reliable record of what was said. No attachments or @mentions yet; photos come with file uploads later.

### D-157 Anyone who can see a task can comment on it

`GET` and `POST /api/v1/tasks/{id}/comments` use the same visibility rule as the task itself (D-154). Admins and managers can comment on any task; workers can comment only on tasks assigned to them (others are 404). Each comment includes `mine` so the screens can style the reader's own messages without knowing user ids.

### D-158 `/me` returns each company's time zone

`meMembershipSchema` gains `companyTimezone`, so pages can show instants (comment times) in the company's time zone without another request, and the server and browser render the same text (no hydration mismatch).

### D-159 Worker task screens

Workers get `/worker/tasks` (open tasks sorted by urgency, then recently done) and `/worker/tasks/[id]`, with large buttons (Start, Mark done, Reopen, "I'm stuck" which sets Blocked), a progress slider for tasks without subtasks, subtasks shown read-only as parts, and the comment thread. A worker who opens a manager task URL (`/tasks/[id]`) is redirected to the worker page. The worker home Tasks tile now shows the open task count and links there. Managers see the same comment thread on `/tasks/[id]`.

---

## 2026-12-10 — Sprint S5, Step 2: Manager task screens

### D-155 Task screens: list, board, task page; no timeline yet

`/projects/[id]/tasks` shows a project's tasks as an indented tree (collapsible, with progress bars) or, with `?view=board`, as a board with one column per status. Cards move between columns with a status select, not drag and drop, which would need a new dependency and is awkward on phones. `/tasks/[id]` edits a task, its people (any active member) and its subtasks; saving sends only the fields that changed, so it doesn't overwrite progress a worker set meanwhile. The projects list and project page show the rolled-up progress. The plan's timeline (Gantt) view is left for later: tasks have only a due date, no start date, so there is nothing to draw bars from yet.

---

## 2026-12-10 — Sprint S5, Step 1: Tasks API

### D-151 Tasks are a tree in one table; the parent is fixed

`tasks.parent_id` makes a subtask, to any depth (plan: "unlimited subtasks"). A subtask is in its parent's project, and the parent is set only when the task is made, so a cycle can never form and no re-parenting rules are needed. Deleting a task soft-deletes its whole subtree. Assignees are `task_assignees` rows (membership ids, any active person in the company, not only project members); replacing the list soft-deletes the ones removed.

Statuses: `todo`, `in_progress`, `blocked`, `done`. Priorities: `low`, `medium`, `high`, `urgent`. Going to `done` stamps `completed_at`; leaving it clears it. `task_comments` comes with the worker screens (S5.3).

### D-152 Due date, not due time

The plan names `due_at`; tasks get a **`due_date`** (a local calendar date) instead. Site work is due on a day, a date has no time-zone trap, and "overdue" is simply past that date in the company's time zone and not done. A time can be added later if a customer needs it.

### D-153 Progress is rolled up when read

`modules/tasks/progress.ts` is pure and unit-tested: a done task is 100; a task with live subtasks is the rounded average of its subtasks (each counted equally, to any depth); any other task is the progress last set on it. A project is the average of its top-level tasks, and `null` without tasks (`GET /projects` gains `progress`, `taskCount`, `tasksDone`). Nothing is stored, so a change anywhere in the tree is reflected at once. Setting progress on a task with subtasks is refused (`PROGRESS_FROM_SUBTASKS`). A done parent counts as 100 even with open subtasks: whoever marked it done decided so. Equal weights are a simplification; effort-weighted progress can come later.

### D-154 Who may do what with tasks

Admins and managers create, edit, assign and delete any task. Workers see only tasks assigned to them (others are 404) and may change only `status` and `progress` of those (other fields: 403). There is no per-project manager scope yet, as for leave (D-148).

---

## 2026-12-09 — Sprint S4, Step 4: Leave

### D-145 Leave types, quotas and default types

`leave_types` has a name, a short code (unique among live types), a yearly quota and a paid flag. `null` quota means no limit. Every company starts with three types: Casual leave (CL) and Sick leave (SL), 12 paid days a year each, and Leave without pay (LWP), unlimited and unpaid. New companies get them on creation; migration 0018 adds them to existing companies. Deleting a type is a soft delete, so leave already taken keeps its type.

Amounts are stored as **half-day units** (integers: 1 = half a day), so half-days need no fractions; the API speaks days in 0.5 steps.

### D-146 Balances are counted, not stored

A balance is quota − approved − pending for a calendar year. The quota is the worker's own row in `leave_balances` if an admin set one (for carry-over or joining mid-year), else the type's yearly quota. Used and pending days are summed from `leave_requests` on every read, so they can't drift from the requests. Pending requests are held back from what is available. Leave belongs to the year of its first day, and a single request can't cross into the next year. There is no automatic carry-over or monthly accrual yet; admins set quotas by hand.

### D-147 What a request charges and what it blocks

A request charges the working days of its range for that worker: their shift's weekly offs and company holidays are skipped. A half day charges half a day and must be a single date. The charge is worked out when the request is made; changing the holiday calendar later doesn't re-charge old requests. A request is refused when it charges nothing (`NO_WORKING_DAYS`), overlaps the worker's pending or approved leave (`OVERLAPS`), or exceeds the balance (`NOT_ENOUGH_BALANCE`). Workers can ask from 30 days back (sick leave after the fact) and any time ahead within the year rule. Checks and insert run under a per-worker advisory lock, so two requests at once can't both pass.

### D-148 Approvals and cancelling

As with fixes (D-143): any admin or manager decides; a rejection needs a note; staff can record leave for a worker, approved at once. The plan's "manager first, admin fallback" has no meaning until managers are scoped to their teams, so there is no routing yet. Notifications at each step wait for S5's notification service.

Workers can withdraw a pending request, and cancel approved leave until its first day; after that only staff can cancel it. Cancelling or approving recomputes the past days in the range.

### D-149 How leave shows in attendance

On a **working day** with approved full-day leave, the day's status is `leave`, with no lateness or overtime judged, even if the worker checked in. Leave on a weekly off or holiday is ignored there. With a **half-day** leave only the other half is expected, and which half isn't recorded: lateness isn't judged; no check-in is `absent`; less than the shift's half-day mark is `half_day`; otherwise `present`. The day keeps `leave_type_id` and `leave_half_day`, so payroll (S7) can pay half a day of paid leave. The live board marks workers on leave today and never counts them as overdue.

### D-150 Day recomputes are serialised per company

`recomputeDays` takes a transaction-scoped advisory lock per company first. Without it, the hourly roll-up could read a day's inputs, an approval could commit, and the roll-up could then write its stale result over the approved day. Recomputes are short, so the queueing costs little.

---

## 2026-12-09 — Sprint S4, Step 3: Regularisation

### D-142 A fix replaces the day's times as one span; raw events stay untouched

A request (`regularization_requests`) carries a corrected check-in, check-out, or both, as local "HH:MM" on a past date. When approved, `computeDay` replaces that day's events with a single span: the fix's in time (else the first recorded check-in) to the fix's out time (else the last recorded check-out). The append-only `attendance_events` are never changed, so the original record stays as evidence. The day is recomputed at once and marked `regularized`. If several fixes for one day are approved, the latest decision wins.

Breaks inside the span are lost when a fix applies; that is accepted, because a fix is for a forgotten check-in or check-out, not for editing breaks.

### D-143 Who may ask, and for which days

- **Workers** ask for their own days only, from the past 30 days (`REGULARIZATION_WINDOW_DAYS`), never today or the future, never before they joined. A request that only sets a check-out needs a recorded check-in that day, and a fix may not move the check-out before or the check-in after the recorded events. One pending request per worker per day (a partial unique index); a worker may withdraw a pending request.
- **Admins and managers** decide any pending request in the company (no per-project manager scope yet; that comes with team scoping). A rejection must carry a note for the worker.
- **Staff fixing a day directly** (with `workerId`) creates a request that is approved at once, by them, for any past day. The worker sees who fixed it.

### D-144 Screens

Workers get `/worker/attendance` (last 30 days, ask to fix, their requests), opened from the Timesheet tile. Staff get `/attendance/requests` (pending with approve or reject-with-note, a "Fix a day" form, recent decisions), linked from the live board with the pending count.

---

## 2026-12-09 — Sprint S4, Step 2: Attendance days

### D-138 How a day is judged

`modules/attendance/days.ts` is pure (no database) and unit-tested. For one worker and one local day:

- **Day type:** `holiday` if the company calendar has it, else `weekly_off` if the worker's shift has that weekday off, else `working`.
- **No check-in:** `absent` on a working day, otherwise `weekly_off` or `holiday`.
- **Working day with a check-in:** `half_day` if worked under the shift's half-day mark (this wins over late), else `late` if the first check-in came more than grace minutes after the start, else `present`. `lateMinutes` counts from the shift start, not from the end of grace. Overtime is time worked beyond the shift's length.
- **Work on an off day or holiday:** `present`, and all of it is overtime. Whether that pays extra is S7's overtime rules.
- **A check-in never closed:** on a past day it counts up to the shift end (nothing if it came after the end) and sets `missingCheckOut`, so regularisation (S4.3) can fix it.
- **Shift that applies:** the worker's own, else the company default.
- **Days before a worker joined:** none are made. Only active workers get days.

The plan's status list gains `weekly_off` and `holiday`, so every day has exactly one status; `leave` arrives with S4.4.

### D-139 `attendance_days` is derived and recomputed, never edited

One row per worker per past local day (unique company, user, date), upserted by `recomputeDays`. Today is not stored: its status isn't final until the day ends, and the live board covers it. Inputs that change a past day trigger a recompute:

- **Offline event:** one for an earlier time recomputes that worker's day.
- **Holiday:** adding or removing one recomputes that date for everyone.
- **Nightly run:** recomputes each company's last 3 local days, which covers the 48 h offline window.

Editing a shift does not rewrite days already computed: history keeps the shift it was computed with (the row stores `shift_id`). `GET /attendance/days` fills in days never computed before answering, so results never depend on the job having run.

### D-140 The nightly run is an hourly timer in the API process, for now

The plan puts roll-ups in a BullMQ worker on Valkey. Valkey isn't part of the local setup on Windows without Docker, and `apps/worker` can't import the API's TypeScript services: Node won't strip types inside `node_modules`, where workspace packages are linked. So `jobs/attendance-days.ts` runs `runDailyAttendance()` 30 s after start and then every hour. Each run is idempotent and cheap (3 days per company), and whichever hour a company's midnight falls in, its yesterday is final within the hour. `ATTENDANCE_JOB=false` turns it off on extra API instances. It moves to `apps/worker` and BullMQ together with the first job that needs a queue (payslip PDFs, S8). No new dependency.

### D-141 `GET /attendance/days` and the month view

Query: `from`, `to` (at most 62 days, cut at yesterday) and an optional `workerId`. Workers always get only their own days; admins and managers get everyone's or one worker's. The response says which `to` it used. The live board now shows Late (minutes after start, when past grace) and "Shift started" for workers with no check-in after start + grace on a working day, plus a Late tile. The web adds `/attendance/month`: a server-rendered grid of workers × days with coloured status letters, per-day details on hover, a ring on days with no check-out, and totals (P, L, ½, A, overtime hours). A worker's own month view comes with regularisation (S4.3), where they ask for fixes from it.

---

## 2026-12-09 — Sprint S4, Step 1: Shifts and holidays

### D-133 S4 in four steps

The S4 line ("Shifts, holidays, daily attendance job, regularisation, leave + approvals"; done when "Late/absent correct for a test month") ships as:

- S4.1: shifts and the holiday calendar (this step).
- S4.2: `attendance_days` computed from events, shifts and holidays (present / late / half day / absent / off / holiday), a nightly job, `GET /attendance/days`, and "late" on the live board. Includes the test month.
- S4.3: regularisation: worker asks, manager decides, the day is recomputed.
- S4.4: leave types, balances, requests and approvals (manager first, admin fallback); leave days show as `leave`.

### D-134 Shifts: same-day only, one default per company

A shift has a local start and end time, grace minutes (default 10), a half-day mark in minutes (default 240: any work below it is a half day), and weekly off days as ISO weekdays (default Sunday). End must be after start. Overnight shifts would clash with D-118, where check-in state is per local calendar day, so they wait for a customer who needs them. Exactly one shift per company is the default (partial unique index). Every new company gets "General" 09:00–18:00, and migration 0014 adds it to existing companies. The first shift ever created also becomes the default. The default can't be deleted (409 `DEFAULT_SHIFT`). Deleting another shift moves its workers to the default. Admins manage shifts; managers can read them.

### D-135 A worker's shift lives on their profile

`worker_profiles.shift_id` is nullable, and null means "the company default", so changing the default moves everyone who hasn't been given a specific shift. It is set through the existing `PUT /workers/{id}/profile`, which returns 404 for a shift of another company. No shift rosters or rotations yet: one shift per worker until a customer needs more.

### D-136 Holidays: one per date, whole company

`holidays` is a date and a name, unique per company and date among live rows; deleting a holiday frees its date. `GET /holidays?year=` defaults to this year in the company's time zone and returns the year it used, so the web app doesn't guess the time zone. Everyone in the company can read the calendar (workers will see it on theirs); only admins change it. Holidays per site or state can come later.

### D-137 Web: Settings page

The sidebar's Settings item now opens `/settings` with Shifts (add, edit, make default, delete; weekly off as day toggles; half day entered in hours) and Holidays (year arrows, add by date and name, remove). The worker profile gets a Shift select whose empty option is "Company default (…)".

---

## 2026-12-09 — Sprint S3, Step 4: Live board for managers

### D-129 Refused outside-fence attempts are logged in `attendance_refusals`

The plan's live board shows who is "outside fence", but D-115 refuses such events and stores nothing. They now go to a separate append-only table (`attendance_refusals`: who, project, nearest site, time, point, accuracy, distance, allowed slack; `UPDATE` revoked like `attendance_events`). It is kept apart so a refusal can never count as attendance or affect check-in state. The worker still gets 422 `OUTSIDE_GEOFENCE`. The refusal is written in its own transaction after the check, because throwing inside the check's transaction would roll it back. `(company_id, client_id)` is unique, so an offline resend of the same refused event is stored once. Only fence refusals are logged; other refusals (wrong state, too old) are the worker's own screen's business.

### D-130 `GET /attendance/live`: computed on request, for admins and managers

Every active worker in the company with today's status (`in`, `out`, `not_in`), project and site, first check-in, last event, worked minutes, today's events and refusals, and two flags. `outsideFence` means the newest refusal came after the last accepted event, so the worker may be stuck outside now. `needsReview` means at least one event today is mocked or has accuracy worse than 100 m. It also returns counts for the tiles. An optional `projectId` narrows the board to workers assigned to that project or seen there today. Managers see every worker, as on the workers list; per-manager scoping can come with S4's approvals. One query per table over today's rows, so there's no cache. The web page refreshes every 30 s with `router.refresh()`. If companies grow past a few hundred workers, this becomes server-sent events or paging.

### D-131 "Late" waits for shifts (S4)

Lateness needs a shift start, and shifts are S4 in the plan. Until then the board shows each worker's first check-in time; S4 adds `late` to `LiveWorker` from the shift.

### D-132 Web: `/attendance` is the managers' board

The sidebar's Attendance item now links to `/attendance` for admins and managers. Workers are sent to `/worker`, where they check in. Clicking a tile filters the table. Clicking a row opens that worker's timeline: events with distance, accuracy, "Fake GPS", "Low accuracy" and "Sent later" (received more than 5 min after capture, i.e. from the offline queue), plus refused attempts. "Photo" fetches the 5-minute selfie link (D-123) and shows it in a dialog, using a plain `<img>` because `next/image` would try to cache a short-lived signed URL.

---

## 2026-12-09 — Sprint S3, Step 3: Offline sync and rate limits

### D-125 `POST /attendance/sync`: a batch, each event judged on its own

Up to 50 events (`SYNC_MAX_EVENTS`) with `type` plus the same body as check-in/check-out. The server sorts them by `capturedAt` and runs each through the same `recordAttendance` as the live endpoints, so the geofence, 48 h window, clock-skew and state rules are identical online and offline. Each result is `created`, `duplicate` (that `clientId` is already stored: the phone sent it before but lost the answer) or `rejected` with the `{ code, message }` a live call would have returned. One bad event doesn't fail the batch; only a malformed request (empty, over 50) is a 400. Unexpected errors (5xx) still fail the whole call so the phone keeps everything and retries.

### D-126 Per-user rate limits on attendance writes

`middleware/rate-limit.ts`: a fixed window per user and limit name, kept in memory. Check-in/check-out share 30 per minute; sync 10 per minute. Over the limit is 429 `RATE_LIMITED` with `Retry-After`. In-memory is enough while the API is one process; with several instances it moves to Valkey (already in the stack, plan §3) without changing the routes. Off under `NODE_ENV=test` unless a test turns it on.

### D-127 The offline queue lives in IndexedDB, tagged with user and company

`apps/web/src/lib/attendance-queue.ts`. When a check-in fails with no answer from the server (fetch `TypeError`) or a 5xx, the event and its shrunk selfie are saved in IndexedDB and shown as "waiting to send". The phone retries on load, on the `online` event, every 30 s and on "Send now". Photos go first, then one sync call. A photo the server refuses is dropped but the attendance is kept. Each item carries `userId` and `companyId` and is only ever sent by that same sign-in, so on a shared phone one worker's event is never sent as another's. While anything is queued, new events are queued too, so the day's order stays right. No library: the IndexedDB code is ~50 lines.

### D-128 A small hand-written service worker, production only

`public/sw.js` serves `/worker` network-first (the last good copy offline) and `/_next/static` cache-first, and never touches `/api`. It is enough for the worker home to open with no signal and queue a check-in. We didn't add Serwist/Workbox: one fixed page does not need precache manifests, and it would be a new build plugin. Registered only in production builds (a cached page would hide changes in `next dev`). `/sw.js` is served `no-store` so fixes reach phones. Sign-out deletes the `wf-pages*` caches. `app/manifest.ts` and two generated icons make the app installable, opening at `/worker`.

---

## 2026-12-09 — Sprint S3, Step 2: Selfie with check-in

### D-121 Upload purpose `selfie`, scoped to the worker

`POST /uploads` gains `selfie`: workers only, JPEG/PNG/WebP, at most 2 MB (`SELFIE_MAX_BYTES`). Rules per purpose (roles, types, size, folder) now sit in one table in `modules/uploads/service.ts`; a type or size the purpose doesn't allow is 422 `UNSUPPORTED_FILE_TYPE` or `FILE_TOO_LARGE` before any URL is issued. Selfie keys are `companies/<companyId>/selfies/<userId>/<yyyy>/<mm>/<id>.<ext>`, so check-in can tell the photo is the worker's own from the key alone (D-107's no-pending-table approach, one level deeper).

### D-122 Selfie is optional, checked like any upload

Plan §6.3 says "optional selfie", so `selfieKey` is optional on check-in and check-out. When present, the server requires the key under this worker's selfie prefix (422 `INVALID_SELFIE`), the object in storage (422 `SELFIE_NOT_UPLOADED`), and a photo type within 2 MB from storage's own metadata. Events report `hasSelfie`. A per-company "selfie required" switch needs a company settings screen and is left for when pilots ask; the main button already defaults to the camera.

### D-123 Viewing: `GET /attendance/events/{id}/selfie`

Returns a 5-minute signed link (plan §10). Admins and managers can open any event's selfie; a worker only their own (anyone else's is the same 404 as a missing event). No selfie: 404 `NO_SELFIE`. The S3.4 live board will use it.

### D-124 Web: camera first, photo shrunk on the phone

The Check in / Check out button opens the front camera (`<input type="file" accept="image/*" capture="user">`, the most reliable way on low-end Android; computers get a file picker) and starts the GPS fix at the same moment, so the two overlap. The photo is redrawn to 640 px on the long side as JPEG quality 0.7 (`lib/image.ts`, about 50–120 KB) before upload, for site 3G. Then it's uploaded and the event sent with its key. "No camera? Check in without a photo" covers phones without a camera. Today's list marks events that have a selfie.

---

## 2026-12-09 — Sprint S3, Step 1: GPS check-in and check-out

### D-113 S3 in four steps

The S3 line ("GPS check-in/out, selfie upload, offline queue (PWA), live board") ships as:

- S3.1 (this): `POST /attendance/check-in`, `POST /attendance/check-out`, `GET /attendance/me`, and the worker screen's Check in / Check out button.
- S3.2: selfie with each event (upload purpose `selfie`, camera capture), shown with the record (plan §7 trust details).
- S3.3: offline queue on the device (PWA) and `POST /attendance/sync` for batches.
- S3.4: live board for managers (`GET /attendance/live`) and the review flags (mocked, low accuracy).

### D-114 Who checks in where

Workers only (`requireRole('worker')`), at **active GPS** projects they are assigned to (`project_members`, D-087). A regular project returns 422 `PROJECT_NOT_GPS`. The project form already says "Pick GPS when workers will check in at a site fence"; attendance on regular projects is entered by managers with S4's regularisation. Not assigned: 403 `NOT_ASSIGNED`. No sites yet: 422 `NO_SITES`.

### D-115 The fence rule, measured in PostGIS

The server finds the project's nearest site by distance to its fence edge: `ST_Distance` to the polygon (0 inside), or to the centre minus the radius for a circle, floored at 0. The event is accepted when that distance is at most `50 m + min(accuracy, 100 m)` (plan §6.3; `GEOFENCE_TOLERANCE_M`, `LOW_ACCURACY_M`), so a poor fix can't stretch the fence by more than 150 m. Outside: 422 `OUTSIDE_GEOFENCE`, with "You are 380 m from Main gate" and `details: { distanceM, allowedM, siteId, siteName }`. Nothing is stored, so `attendance_events` keeps only accepted events, which is the raw truth S4 builds days from. Accepted rows store `site_id`, `distance_m` and `inside_fence = true`. `needsReview` (mocked location, or accuracy worse than 100 m) is computed from stored columns, not saved. Browsers can't detect mock GPS, so `isMocked` is false from the web; the Expo app (S11) will send it.

### D-116 Offline window and clock skew

`capturedAt` must be no more than 48 hours old (`OFFLINE_WINDOW_HOURS`, plan §6.3; 422 `CAPTURED_TOO_OLD`) and no more than 5 minutes in the future (422 `CAPTURED_IN_FUTURE`, a phone with the wrong clock). Older events go through regularisation (S4).

### D-117 Idempotency by `clientId`

`(company_id, client_id)` is unique (Phase 0). A retry with a stored `clientId` returns that event with 200 instead of 201, whatever the current state, so a resend after a lost response never fails or double-counts. The same `clientId` for another user or event type is 409 `CLIENT_ID_CONFLICT`. Two copies racing hit the unique index and the loser gets 409 `DUPLICATE_EVENT`; its retry then gets the 200 replay.

### D-118 Check-in state is per day, in the company's calendar

The state that decides whether a check-in or check-out is allowed is the worker's last event on the **capture's** local day (company time zone), up to the capture time, so late-synced offline events are judged where they happened. A forgotten check-out doesn't block the next day; S4's regularisation fixes the missing one. Several in/out pairs a day are allowed. A check-out must be at the project of the open check-in (409 `WRONG_PROJECT`). Shifts, lateness and half days are S4.

### D-119 `GET /attendance/me` for the worker screen

One call returns today's date and time zone, state, `openProjectId`, today's events, `workedMinutes` (each check-in to its check-out, an open one counting to now), and the assigned GPS projects with their sites. Worked time is computed in the API, not the web app (API-first rule). The page casts the generated type for the `[lng, lat]` tuples, as in D-099.

### D-120 Web: the Check in button

`CheckInCard` replaces the disabled "Sprint 3" button on `/worker`. A tap reads one high-accuracy GPS fix, shows "You're inside Main gate · ±8 m" (or the distance) as a hint from the phone, sends the event with a new `clientId`, and shows the server's answer. If the request gets no response, the same event (same `clientId` and `capturedAt`) is kept and the button becomes "Try again", so it can only count once. S3.3 replaces this with a real queue. With several projects the worker picks one first. The Timesheet tile shows hours worked today. Geolocation needs a secure context: `localhost` works, but testing from a phone needs HTTPS (production is HTTPS). Rate limiting on check-in (plan §10) isn't done yet; it comes with S3.3's sync endpoint, which has the same need.

---

## 2026-12-09 — Sprint S2, Step 5: Worker documents and presigned uploads

### D-105 Storage client: Signature V4 by hand with `node:crypto`, no AWS SDK

`apps/api/src/lib/storage.ts` presigns S3 URLs (PUT to upload, GET to view, HEAD to check an upload) with AWS Signature V4 query signing, signing only `host` with an unsigned payload. That is the whole of what we need from S3, so the AWS SDK (`@aws-sdk/client-s3` + `s3-request-presigner`, several MB) isn't worth adding; same reasoning as Argon2id from Node (D-070). A unit test checks the signer against AWS's published presigned-URL example byte for byte. URLs are path-style (`endpoint/bucket/key`), which both R2 and MinIO accept. New env: `STORAGE_DRIVER`, `STORAGE_LOCAL_DIR`, `S3_REGION` (R2: `auto`); the existing `S3_*` values are required only when `STORAGE_DRIVER=s3`. The R2 bucket needs a CORS rule allowing `PUT` and `GET` from `APP_URL`, because browsers upload to it directly.

### D-106 A local-disk storage driver for development and tests

`STORAGE_DRIVER=local` (the default outside production) keeps files under `STORAGE_LOCAL_DIR` (`.storage/`, git-ignored) and serves them at `/api/v1/storage/local` with an HMAC-signed, expiring query string (key derived from `BETTER_AUTH_SECRET`; the signature covers method, key, expiry and download name). Clients can't tell it from R2: they get a URL to PUT or GET. Reasons: Windows machines without Docker have no MinIO (D-055), MinIO is AGPL with stale community images (D-012), and CI's tests need storage without another service. The route is not in the OpenAPI document (clients only follow URLs the API hands out), is mounted only when the driver is `local`, and serves files with `Content-Security-Policy: sandbox` and `nosniff` because it shares the API's origin. `env.ts` refuses to start production with any driver but `s3`.

### D-107 Storage lands in S2.5, before S3's selfies (changes D-081's order)

D-081 put documents after the storage client that S3's selfies would bring. Documents are an S2 deliverable and need the client, so it lands here and S3 reuses it. `POST /api/v1/uploads` (plan §4.6) is generic: `{ purpose, contentType, size }` returns `{ key, uploadUrl, method: 'PUT', headers, expiresAt }`. The only purpose today is `worker_document` (admins only); S3 adds `selfie`. Keys are `companies/<companyId>/<purpose-folder>/<yyyy>/<mm>/<uuidv7>.<ext>`, generated by the server. The endpoint that receives a key checks its prefix (this company, this purpose), then reads the object's real size and type from storage. No table of pending uploads, and nothing the client says about the file is trusted. Limits: 10 MB; JPEG, PNG, WebP or PDF; upload URLs live 15 minutes (slow 3G), view URLs 5 minutes (plan §10).

### D-108 `documents` table; ID numbers are not stored

Migration `0010_documents`: `company_id`, `membership_id` (the worker), `type` (enum: Aadhaar, PAN, voter ID, driving licence, passport, bank passbook, police verification, medical certificate, other), `label` (required for `other`), `file_key` (unique, so one upload can't back two documents), `file_name`, `content_type`, `size_bytes`, `expires_on` (`date`), `uploaded_by`, timestamps, RLS `tenant_isolation`. Deliberately no document-number column: plan §10 wants ID numbers encrypted at column level, which needs key management we don't have yet, and Aadhaar numbers carry their own storage rules. The scan already shows the number. Removing a document is a soft delete; the stored file stays.

### D-109 Expiry shown as status now; reminder messages wait for S5

Plan §6.5 asks for "expiry reminders". Sending them needs the notification service and email (S5) and the job worker. For now each document carries a computed `status`: `expired` after `expires_on`, `expiring_soon` within 30 days (`DOCUMENT_EXPIRING_SOON_DAYS`), otherwise `valid`, or `none` without a date. "Today" is taken in the company's time zone. The worker page shows red and amber badges. The `(company_id, expires_on)` index is there for the S5 reminder job.

### D-110 Routes and web

`GET/POST /workers/{id}/documents`, `GET /workers/{id}/documents/{documentId}/url`, `DELETE /workers/{id}/documents/{documentId}`, in `modules/workers/documents/`, mounted before the main workers router like the project sub-routers (D-088). Admins and managers read and view; only admins add and remove. Viewing is a separate call rather than a URL in the list, so links are minted on click and never sit expired in an open page. Web: a Documents card under the profile on `/workers/[id]` (list with type, file, size and expiry badge; View opens a new tab; an Upload dialog runs upload URL → PUT → attach).

### D-111 Two stale tests fixed

`me.test.ts` didn't expect the `employeeCode` field S2.4 added to `GET /me` memberships, and `pin-login.test.ts` cleanup didn't delete the `worker_profiles` rows S2.1 creates with every worker. Both failed on the S2.4 commit. Test-only fixes.

### D-112 `pnpm db:local setup` keeps PostgreSQL's own DLLs

The PostGIS bundle ships its own builds of seven DLLs PostgreSQL already has (libcurl, libssl, libcrypto, libiconv, liblz4, libzstd, zlib1). Its `libcurl.dll` needs nghttp2 and brotli DLLs the bundle doesn't put in `bin`, so overwriting broke `CREATE EXTENSION postgis` ("could not load library postgis-3.dll"). `scripts/local-postgres.ps1` now copies only files PostgreSQL doesn't have. Checked with a fresh install and PostGIS distance and transform queries.

---

## 2026-12-08 — Sprint S2, Step 4: Bulk worker import

### D-100 New dependency: `xlsx` 0.20.3 (SheetJS CE, Apache-2.0)

Plan §6.5 asks for Excel/CSV import; SheetJS CE is the standard library and covers `.xlsx`, `.xls` and `.csv` from one API. Installed from the vendor CDN tarball (`https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`) — the project is no longer published on npm, so the CDN tag is the Apache-licensed, stable release. The parser runs in the browser; no file bytes ever reach our server.

### D-101 `POST /api/v1/workers/import` — body is the parsed rows, not the file

The client parses the upload, Zod-validates every row, and sends a JSON array of workers. The server re-validates with the same schema and creates each row on its own transaction. One row's failure (duplicate employee code, bad rate) never rolls back the rest; the response is `{ created: [{membershipId, name, employeeCode, pin}], failed: [{row, employeeCode, code, message}] }`. Capped at 500 rows per upload — a quiet backstop on accidental mass-imports; a 50-worker company (the S2 gate) sits comfortably inside it.

### D-102 Server generates PINs when the row doesn't carry one

The template `pin` column is optional. When absent, the server generates a 4-digit PIN that passes the same "not trivially guessable" rule as `newPinSchema` and returns it in the response. Admin prints the Sign-in details sheet (or clicks Copy all) and hands the slips out. Admin-supplied PINs are accepted but validated.

### D-103 Loose header matching + client-side preview

The parser matches columns case-insensitively with synonyms: `name`, `employeecode|employee code|code|empcode|empid|employee id`, `pin`, `phone|mobile|…`, `paytype|pay type|type`, `rate|salary|wage|…`. Rupees in the template convert to paise on the client (`rupeesToPaise`) so the API only ever sees the canonical minor-unit string. Invalid rows are rendered red with a single error message (first Zod issue) in the preview; admin can import the valid ones and fix the file for the rest. The preview shows the first 50 rows to keep the table scannable.

### D-104 Web: a dedicated `/workers/import` page, with Import button on `/workers`

The Workers page gets an `Upload` outline button next to Add worker (admins only). The import page walks admin through Idle → Preview → Submitting → Done. Done shows two summary tiles (created vs skipped), a Sign-in-details table with a Copy-all button that produces the whole list in one paste, and a Skipped table with per-row reasons. The empty-state copy on `/workers` now reads "No workers yet. Add one, or import from Excel." so the import path is visible from day one.

---

## 2026-12-08 — Sprint S2, Step 3b: Project sites with a map-drawn geofence

### D-094 New dependency: `maplibre-gl` 5.9.0 (BSD-3-Clause)

Plan §2 names MapLibre GL as the map library. Pinned to 5.9.0 — the current stable. Its own dependencies (`@maplibre/maplibre-gl-style-spec`, `@mapbox/*` utilities, `kdbush`, `potpack`) are all BSD or ISC. CSS is imported where the map component mounts (`maplibre-gl/dist/maplibre-gl.css`), and the component is loaded through `next/dynamic` with `ssr: false` so none of it ships in the server bundle. For local dev the style points at OSM raster tiles (`openstreetmap.org`); production switches to Protomaps or MapTiler per plan §9 (OSM tiles are not for production), and that swap is a single string in `src/lib/geo.ts`.

### D-095 Circle-mode first; polygons stay in the API shape but not the UI

The API accepts either a circle (`center + radiusM`) or a `polygon` (closed GeoJSON ring) on create and update, and the `project_sites` table carries both columns from Phase 0 with a check constraint "one or the other". The UI only draws circles in S2.3b — click the map to place the centre, drag a radius slider — because MapLibre's native layers don't include a polygon-draw tool and a dedicated draw lib (mapbox-gl-draw, terra-draw) is its own sprint-sized decision. Polygon drawing will come in a follow-up without any API change.

### D-096 Radius bounded to 5 m – 5 km, server-side

`radiusMetresSchema` in `@workforce/validators` enforces `[5, 5000]` as an integer. The low end stops silly small fences that would fail even at good GPS accuracy; the high end stops a worker from being counted as "on site" from a kilometre away by a careless admin. The slider in the dialog exposes 10–2000 m — a tighter default range for construction work — but the API accepts the broader bounds for less-common cases.

### D-097 Geometry round-trips as GeoJSON, writes as EWKT

The service reads through `ST_AsGeoJSON(column)` so Postgres returns the geometry as a text JSON object the API parses once (never hex EWKB). Writes go in as EWKT strings like `SRID=4326;POINT(lng lat)` and `SRID=4326;POLYGON((lng lat, …))`. Drizzle's `customType` already stores the column as EWKT, and PostGIS validates the SRID — no application-side geometry library is needed on the API. The circle is approximated as a 64-vertex polygon only on the client for drawing; the stored data is always the mathematically exact centre + radius pair.

### D-098 Web: Sites panel on the project detail page

`ProjectSitesPanel` loads alongside the project and members on the server (`Promise.all` in `projects/[id]/page.tsx`). Admin sees Add / Edit / Remove actions; manager sees the preview only; worker can't open the page. Each site card shows a 160-px MapLibre preview. The Add / Edit dialog uses a `key={editing?.id ?? 'new'}`-mounted sub-form so form state initialises lazily (no `setState` inside `useEffect` — `react-hooks/set-state-in-effect`). A "Use my location" button pulls the browser's GPS to drop the centre, with a fall-back to a map click. Prior-session OSM reads come without an API key; the slider labels radius in metres or km.

### D-099 openapi-typescript widens Zod tuples to arrays

The generated client type for a GeoJSON `[lng, lat]` tuple is `number[]`, not `[number, number]`. The API has already Zod-validated the shape, so the panel narrows at the boundary with a small `as ProjectSite` cast on the response. When openapi-typescript adds `prefixItems` support (OpenAPI 3.1 tuples) we drop the cast.

---

## 2026-12-08 — Project creation polish

### D-091 Add `projects.color` and a swatch in lists

Migration `0009_projects_color` adds a nullable `text color` column to `projects`. The create and detail forms carry a hex-only Zod validator (`^#[0-9a-fA-F]{6}$`) and a picker that pairs a native `input[type=color]` with seven brand swatches so one click picks a sensible default. The Projects table shows a 10-px colour dot next to each project name, and the detail header shows a 12-px dot before the title; a project with no colour falls back to a slate dot. It is a visual helper only — nothing else branches on it.

### D-092 Match the Workernu-reference's add-project layout, without scope-creeping fields

The new "Add project" page copies the reference's shape (Show quick add toggle on top, one amber-chip section per group, sticky Save/Cancel at the bottom) but drops fields that don't belong here in our data model or this sprint:

- Address / city / Zip / country live on `project_sites`, not projects (plan §5); they land with S2.3b.
- Time zone is company-wide (`companies.timezone`), not per project.
- Shift times, breaks and Check-in/out options are S3–S4 territory.
- Comments/photos on check-in are S3 attendance config.
- Client details, non-invoiceable, project economics, custom fields and tags fit S6+ and were skipped.

What stayed: project title, code, colour, internal description for managers, GPS / Regular, status and dates. "Show quick add" keeps the fast path (name, type and status) available in one strip at the top.

### D-093 Section icon tone switched to amber, matching the admin reference

Every form section chip (New project and Add worker) uses `bg-amber-100 text-amber-700` (and the dark variant), mirroring the orange document icons in the reference. This replaces the per-section multi-tone chips (indigo / sky / emerald) on the project form. The Add worker form's chips stay the same for now — a later pass can unify both.

---

## 2026-12-08 — Sprint S2, Step 3a: Project members

### D-086 Split S2.3 — members first, sites + map next

The S2.3 line in the plan ("sites on a map" + "assign workers") is two different problems: a straightforward many-to-many assignment, and a MapLibre-based geofence editor plus PostGIS writes. Shipping them as S2.3a (members, this step) and S2.3b (sites + map, next) keeps the diffs reviewable and lets the admin flow — "assign the team" — land without waiting on the map dep.

### D-087 `project_members` is a separate assignment table

Migration `0008_project_members`: `company_id`, `project_id`, `membership_id` (unique per `project_id`), `assigned_by`, `assigned_at`, standard timestamps, with RLS `tenant_isolation`. One row per (project, person). The unique index on `(project_id, membership_id)` turns a duplicate add into a 23505 at the DB, which the service catches as 409 `ALREADY_ASSIGNED`. Deleting a membership keeps the assignment row (FK is `no action`), so an admin removing someone's access shows them cleanly on the old project records when that history matters later; for now the list page filters out non-active members.

### D-088 Routes nested under `/projects/{id}/members`, mounted as a sibling router

`GET /projects/{id}/members`, `POST /projects/{id}/members`, `DELETE /projects/{id}/members/{membershipId}` (plan §6.2). Admins and managers read; only admins change. The handlers live in their own `apps/api/src/modules/projects/members/` folder with a `createRouter<TenantEnv>()` so the OpenAPI document groups them with Projects. The app mounts the sibling router at the same `/projects` prefix _before_ the main one, so routes under `/{id}/...` match before the generic `/` and `/{id}` handlers.

### D-089 A disabled member cannot be assigned

The service checks the candidate is in this company and not `disabled` before it inserts (422 `MEMBER_DISABLED`). It does not try to re-activate anyone — the admin fixes the status on the Team page first. An invited member (hasn't accepted yet) can be assigned; they'll see the project once they join. Workers assigned here show on the admin and manager views; S3 will use the same table to filter the live attendance board by site.

### D-090 Web: Members section on the project detail page, with search-to-add

`ProjectMembersPanel` loads the assignments in parallel with the project row on the server (`Promise.all` in `projects/[id]/page.tsx`), so the whole page renders in one round-trip. The candidate pool is the company roster from `GET /members`, filtered client-side to active, not-already-assigned people. Add is a dialog with a single search box over name, employee code and email; remove is a per-row icon button with a browser `confirm`. On empty state the card leads with a dashed-border prompt and an "Assign the first person" button.

---

## 2026-12-08 — Sprint S2, Step 2: Projects

### D-081 S2 order: projects before documents and bulk import

Plan §6 lists workers (§6.5) before projects (§6.2), but the S2 gate — "Admin draws a site fence and assigns 50 imported workers" — needs projects and sites first. The remaining S2 steps follow this order:

- S2.2 (this): projects CRUD (regular / GPS, status, dates).
- S2.3 next: project sites with the geofence on a map (plan §6.2) + assigning workers to a project.
- S2.4: bulk worker import from Excel/CSV (plan §6.5).
- S2.5: KYC documents with R2 presigned uploads (plan §6.5), after the storage client lands with S3 selfies.

Documents and the storage client move last so a working MinIO (or R2) isn't a prerequisite for the critical path to the gate.

### D-082 Routes mounted at `/api/v1/projects`

`GET /projects`, `GET /projects/{id}`, `POST /projects`, `PATCH /projects/{id}` (plan §6.2). Admins and managers read; only admins create or change. The list is unpaged for now (projects per company are small until sites and tasks arrive). The `projects` table and the `project_type` / `project_status` enums already exist from Phase 0 (migration `0001_tenancy_core.sql`), so S2.2 is API + UI only: no new migration.

### D-083 `code` is optional, with a format but no uniqueness yet

The project code is 1–20 letters, digits or dashes (same shape as employee codes). It's optional at create time — many single-site companies won't use codes — and stored upper-case. No unique constraint on `(company_id, code)` yet; projects per company are few enough that a duplicate would be a clerical error, not a correctness bug. If duplicates start showing up we'll add a partial unique index in a later migration.

### D-084 Dates are `date` strings end-to-end

`startDate` and `endDate` ride as ISO `YYYY-MM-DD` strings in the OpenAPI document and the typed client (not `Date` objects). Drizzle's `date` column round-trips the same string, so neither side has to reason about time zones for a scheduling field. The create request enforces `startDate <= endDate` in Zod, and the update request enforces the same when both are present on the patch body — the service does not re-read the row to validate a half-change, so a one-sided date change lands without a server-side comparison.

### D-085 Web: Projects nav enabled; list / new / detail follow Worker's shape

`components/app/nav.ts` points the "Projects" item at `/projects`. The list page reuses the Workers table shape (shadcn table, search, Add button to a dedicated `/projects/new` page) rather than opening a dialog, so the admin flow is consistent. An empty state prompts a first project with the same icon-chip card the Workers page used. The new-project form keeps the Worker form's section pattern (icon chip + description), with a shared `Segmented` picker for attendance type and status. The detail page edits in place with a "Saved" flash and Reset, matching the Worker profile form.

---

## 2026-12-08 — Sprint S2, Step 1: Worker profiles

### D-076 `worker_profiles` is a separate one-to-one table (plan §5)

Migration `0007_worker_profiles`: `company_id`, `membership_id` (unique FK), `phone`, `date_of_birth`, `address`, `pay_type` (`daily`/`monthly`), `rate_minor` (bigint paise), `emergency_contact_name`, `emergency_contact_phone`, standard timestamps, with RLS `tenant_isolation`. Kept in its own table rather than new columns on `memberships` because staff memberships have none of these fields, and payroll (S7) will join on it heavily. One profile per worker membership — the unique constraint on `membership_id` makes `GET /workers` a plain inner join. Bank details and skills are deferred to a later S2 step, and KYC documents are their own table (S2.2).

### D-077 Profile row is created with the worker, not lazily

`members/service.ts#createWorker` now also inserts a `worker_profiles` row with its defaults (daily pay, zero rate, every nullable field null) in the same system transaction that creates the user and membership. The alternative — creating the profile on first write — would complicate every read path and bias us toward "profile might not exist" checks. The insert runs on `db` (not `withTenant`), like the surrounding user/membership insert, because it is still part of the same system-work transaction the tenant middleware has already authorised.

### D-078 Money is kept as a decimal string across the API boundary

`rateMinor` is a bigint column (plan §5: "Store money as integer paise"). In the OpenAPI document and the typed client it rides as a decimal string (e.g. `"75000"` for ₹750.00), not a number, so values larger than `Number.MAX_SAFE_INTEGER` survive JSON transit intact. The web app converts rupees↔paise through `src/lib/money.ts` (`rupeesToPaise`, `paiseToRupeesInput`, `formatRupees`, and `payTypeLabel`), the single place that will swap when S7 reads the company's currency instead of hard-coding INR.

### D-079 `/api/v1/workers` is a new module, not an extension of `/members`

`GET /workers`, `GET /workers/{id}` and `PUT /workers/{id}/profile` live in `apps/api/src/modules/workers/`. Admins and managers read; only admins write. The `id` is the membership id (same shape as members), and the list is RLS-scoped, so no explicit company filter is needed. Adding a worker still goes through `POST /api/v1/members/workers` from S1.4 (D-073): it is a membership operation that happens to need a PIN, and the Workers page reuses the same `AddWorkerDialog` the Team page already uses. No changes to members routes or that CI smoke test.

### D-080 Web: `/workers` list and `/workers/[id]` detail; nav swaps from "Soon" to a link

`components/app/nav.ts` points the previously-disabled "Workers" item at `/workers`. The list reuses the Team page's search + Base-UI table pattern and shows name (linked to detail), employee code, phone, pay type + rate (right-aligned tabular numerals), and status; admins get a row dropdown with "Edit profile" and "Set new PIN" (re-using `SetPinDialog` from the Team components). The detail page has a single `WorkerProfileForm` with phone, DOB, address, pay type + rate, and two emergency-contact fields; managers see the same fields read-only. The form tracks a dirty flag so Save/Reset only enable on change, and shows a brief "Saved" confirmation. The Team page keeps its Add-worker / Set-PIN shortcuts so the existing smoke test is unaffected.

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
