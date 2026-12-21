# BeardONE Timesheet Platform — Technical Specification

**Document:** BIS-VDC-SPEC-001  
**Version:** 1.21  
**Date:** December 2, 2026  
**Prepared By:** Daniel Hancock — VDC/BIM Manager, Beard Integrated Systems  
**Status:** Production

---

## 1.0 Overview

The BeardONE Timesheet Platform is a custom-built, cloud-deployed internal timesheet and daily reporting application developed for Beard Integrated Systems (BIS). It replaces manual timesheet processes with a real-time, browser-based platform accessible to all VDC/BIM department staff. The application supports hour entry (REG/OT/DT), daily field reports, manager review and approval, PTO requests, administrative team and project management, and multi-tab Excel export in BIS payroll format.

---

## 2.0 Technology Stack

| Layer | Technology | Version / Notes |
|---|---|---|
| Frontend Framework | React | 18.2.0 |
| Backend / Database | Supabase | PostgreSQL + Auth + RLS |
| Deployment | Vercel | Hobby plan, auto-deploy from GitHub |
| Source Control | GitHub | `dhancock69/timesheet-app` |
| Excel Export | ExcelJS | 4.4.0 via CDN |
| Font | DM Sans | Google Fonts (400, 500, 700, 900) |
| Supabase Client | @supabase/supabase-js | ^2.39.0 |

---

## 3.0 Repository Structure

```
timesheet-app/
├── public/
│   ├── index.html              # App shell, Google Fonts, ExcelJS CDN
│   ├── bim-bg.png              # BIM slideshow background 1
│   ├── bim-bg-2.png            # BIM slideshow background 2
│   ├── bim-bg-3.png            # BIM slideshow background 3
│   ├── bim-bg-4.png            # BIM slideshow background 4
│   ├── bim-bg-5.png            # BIM slideshow background 5
│   ├── bim-bg-6.png            # BIM slideshow background 6
│   └── bim-bg-7.png            # BIM slideshow background 7
├── src/
│   ├── App.js                  # Single-file React application (~1,326 lines)
│   ├── index.js                # React root mount
│   └── supabase.js             # Supabase client initialization
├── package.json                # Dependencies and build scripts
└── vercel.json                 # Vercel build configuration
```

---

## 4.0 Environment Variables

Set in Vercel project settings under Environment Variables:

| Variable | Description |
|---|---|
| `REACT_APP_SUPABASE_URL` | Supabase project URL |
| `REACT_APP_SUPABASE_ANON_KEY` | Supabase anonymous public key |

---

## 5.0 Supabase Database Schema

### 5.1 Table: `profiles`

Extends Supabase `auth.users`. Created automatically on first sign-up via trigger or manually via Admin Console.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid (PK) | Matches `auth.users.id` |
| `name` | text | Full name |
| `emp_no` | text | BIS employee number (e.g. HAN4127) |
| `role` | text | `employee` or `admin` |
| `is_manager` | boolean | Grants Manager Review + Admin tab access |
| `email` | text | Login email |
| `default_location` | text | Default location pre-selected on timesheet |
| `timesheet_file_location` | text | Network path/link to this employee's archived timesheet files (admin-entered, reference only) |
| `created_at` | timestamptz | Auto-set on insert |

---

### 5.2 Table: `projects`

Stores all billable projects and overhead codes.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid (PK) | Auto-generated |
| `project_num` | text | BIS project number (e.g. 25-201-240) |
| `task_num` | text | Task/cost code (e.g. 90) |
| `expense_type` | text | Expense type code (e.g. 436) |
| `project_name` | text | Project description |
| `description` | text | Additional notes |
| `active` | boolean | Whether project is selectable |

---

### 5.3 Table: `employee_projects`

Junction table — controls which projects appear on each employee's timesheet.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid (PK) | Auto-generated |
| `employee_id` | uuid (FK) | References `profiles.id` |
| `project_id` | uuid (FK) | References `projects.id` |

---

### 5.4 Table: `timesheets`

One record per employee per week. Week identified by `week_start` date string.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid (PK) | Auto-generated |
| `employee_id` | uuid (FK) | References `profiles.id` |
| `week_start` | text | ISO date string `YYYY-MM-DD` (local timezone) |
| `week_end` | text | ISO date string of Saturday |
| `status` | text | `draft`, `submitted`, `approved`, `rejected` |
| `submitted_at` | timestamptz | Timestamp of submission |
| `rejection_note` | text | Manager rejection reason |

---

### 5.5 Table: `timesheet_entries`

Individual hour entries per project per day.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid (PK) | Auto-generated |
| `timesheet_id` | uuid (FK) | References `timesheets.id` |
| `project_id` | uuid (FK) | References `projects.id` |
| `day_name` | text | `Monday` through `Sunday` |
| `reg_hours` | numeric | Regular hours |
| `ot_hours` | numeric | Overtime hours |
| `dt_hours` | numeric | Double-time hours |

---

### 5.6 Table: `daily_reports`

One record per day per timesheet. Stores location, notes, and daily report text.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid (PK) | Auto-generated |
| `timesheet_id` | uuid (FK) | References `timesheets.id` |
| `day_name` | text | `Monday` through `Sunday` |
| `location` | text | Selected location for the day |
| `notes` | text | Overtime reason / absence codes |
| `report_text` | text | Daily accomplishment report |

---

### 5.7 Table: `pto_requests`

Employee time-off requests reviewed by managers. **Back in use as of 2026-12-15** (removed 2026-10-16, restored — see 16.1). The app handles *requests* (so managers know who will be out); PTO *balances/accruals* still live in isolved and are not tracked in the app. `api/daily-reminder.js` skips anyone with an approved request covering today.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid (PK) | Auto-generated |
| `employee_id` | uuid (FK) | References `profiles.id` |
| `start_date` | text | Requested start date |
| `end_date` | text | Requested end date |
| `hours` | numeric | Hours requested |
| `note` | text | Employee note |
| `status` | text | `pending`, `approved`, `rejected` |
| `created_at` | timestamptz | Request timestamp |

---

### 5.8 Table: `app_settings`

Key-value store for global application settings.

| Column | Type | Notes |
|---|---|---|
| `key` | text (PK) | Setting name |
| `value` | text | Setting value |

**Known keys:** `supervisor`, `company_name`, `locations`, `manager_email`, `payroll_email`, `daily_report_file_location` (Storage folder for the weekly all-employee daily report archive — see 5.9), `reminder_last_sent_date` (dedup marker for the daily reminder cron — see 5.10), `holiday_project_id` (Holiday charge code — see 8.6 Holidays Tab), `download_on_export` (`"true"`/`"false"`; missing = off — whether Export also downloads the two workbooks in the browser, Admin → Settings, added 2026-12-18). `reminder_time`/`reminder_days` were originally listed here but are vestigial — nothing in `App.js` ever reads or writes them (the in-app "🔔 Reminders" extra-reminder dropdown only holds local component state and isn't persisted); the real schedule is now hardcoded in 5.10 instead.

---

### 5.9 Supabase Storage: `timesheet-records` bucket

Holds archived record copies of weekly exports, written by `exportTimesheets()` in `ManagerView` on every export.

| Object path | Contents |
|---|---|
| `{profiles.timesheet_file_location}/BIS_VDC_Timesheet_{emp_no}_{weekEndDate}.xlsx` | One employee's single-tab weekly timesheet |
| `{app_settings.daily_report_file_location}/BIS_VDC_DailyReports_{weekEndDate}.xlsx` | All-employee daily report file for that week |

Each employee's `timesheet_file_location` (profiles column, admin-editable) is the destination *subfolder* inside this bucket — not a real network path. If an employee's field is empty, their record is skipped on archive (reported in the export status message). Same for `daily_report_file_location` — if unset in Settings, the daily report archive step is skipped.

**Manual setup complete:** the `timesheet-records` bucket exists with 3 `storage.objects` policies (INSERT/UPDATE/SELECT) granting access to users where `profiles.role='admin'` or `profiles.is_manager=true` — confirmed in Supabase dashboard 2026-09-01.

---

### 5.10 Daily Reminder Cron (`api/daily-reminder.js`)

A Vercel Cron job (`vercel.json` → `crons`) hits `/api/daily-reminder`, weekdays only, once per weekday group (see schedule below). The function has **no time-of-day gate** — it checks weekday (skip weekends) and whether a reminder already went out today (`reminder_last_sent_date` app_settings key, dedup), then sends immediately if not. This is intentional (2026-09-21, corrected same-day per Daniel): an earlier version gated on a target local time, which meant a stale (un-DST-adjusted) schedule could land *before* the target and be silently skipped with no retry that day. With exactly one cron fire per weekday group per day, there's no second entry to arbitrate between, so the gate served no purpose except creating that failure mode — removed. Now a stale schedule just sends an hour early or late, never silently fails.

**Company holidays (2026-12-15):** after the send-window and dedup checks, the endpoint looks up today in `company_holidays` (5.13); if it's a holiday, a real run returns `skipped: "company holiday"` and emails nobody. A dry run still lists who would be reminded and adds `companyHoliday`.

**Per-weekday targets (revised 2026-11-20):** reminders should *arrive* Mon–Thu ~1:30 PM and Friday ~10:30 AM America/Chicago. Observed delivery lag is ~40 min after the scheduled cron time (Nov 2026: `30 17` arrived 12:12 PM CST, `0 14` arrived 8:39 AM CST), so the crons are set ~40 min early. History: originally 1:30 PM all weekdays; 2026-09-21 Mon–Thu 12:30 / Fri 10:00; 2026-09-23 Fri 9:00; 2026-11-20 Mon–Thu 1:30 / Fri 10:30 arrival targets.

**Schedulers (revised 2026-12-02):**
- **Primary — cron-job.org** (free external scheduler, chosen by Daniel 2026-12-02 over Vercel Pro): two jobs on **America/Chicago** time, so DST is handled automatically — Mon–Thu 1:28 PM and Fri 10:28 AM — each a GET to `https://timesheet-app-snowy.vercel.app/api/daily-reminder` with header `Authorization: Bearer <CRON_SECRET>`. Minute-accurate, so emails should arrive ~1:30 / ~10:30. Account is Daniel's; jobs created by Claude Code through the cron-job.org API.
- **Backup — Vercel crons** (`vercel.json`): `50 19 * * 1-4` and `50 16 * * 5` (1:50 PM / 10:50 AM CST, 2:50 / 11:50 CDT, plus Vercel's ~40 min lag — all inside the send window). Normally a no-op thanks to the same-day dedup; only sends if a cron-job.org call fails.
- **Send window (safety gate in `api/daily-reminder.js`, `SEND_WINDOWS`):** a real (non-dry-run) call only sends if Chicago local time is Mon–Thu 12:30–4:00 PM or Fri 9:30 AM–1:00 PM; anything else returns `skipped: "outside send window"`. Covers both CST and CDT for the crons above, and guarantees no reminder ever goes out at an odd hour no matter what triggers the endpoint.
- **GitHub Actions workflow** (`.github/workflows/daily-reminder.yml`): automatic schedule **removed** 2026-12-02 — GitHub ran it 6–20 hours late every day from 11/23–12/2 (e.g. Monday 11/30's run fired Tue 2:32 AM; Tuesday 12/1's fired Wed 9:07 AM and sent Wednesday's reminder at 9:35 AM, since the endpoint treated it as the new day). Kept as a manual "Run workflow" test button (dry run by default). Lesson: GitHub scheduled workflows are best-effort and unsuitable for time-of-day jobs.
The endpoint also supports a `?dryRun=1` query param (still requires the `CRON_SECRET` bearer auth) that computes and returns the would-be recipient list without sending anything or touching the gates/dedup flag — safe to run anytime against real data to sanity-check the filtering logic.

**DST maintenance: none** once the cron-job.org jobs exist (they run on Chicago time). The Vercel backup crons drift an hour with DST but stay inside the send window, so they need no edits either.

**Eligibility (who gets emailed):** every `profiles` row with an email, for the current weekday, *excluding* anyone whose timesheet for the current week is already `submitted`/`approved`, who already logged hours (`timesheet_entries` for today's `day_name` with reg/ot/dt > 0), or who has an `approved` `pto_requests` row covering today. The demo account (`demo@beardint.com`) is also excluded, via the `NO_REMINDER_EMAILS` list at the top of `api/daily-reminder.js` (added 2026-11-24) — add any other shared/non-person login there. Note: there's no employment-status field on `profiles`, so a terminated employee's row would still get reminders unless removed.

**Required env vars (Vercel → Settings → Environment Variables, server-side only):**
- `SUPABASE_SERVICE_ROLE_KEY` — bypasses RLS so the function can read across all employees (reuses `REACT_APP_SUPABASE_URL` for the project URL)
- `RESEND_API_KEY` — Resend account API key
- `REMINDER_FROM_EMAIL` — sender address; **must be on a domain verified in Resend via DNS**, or emails to real employees will fail (Resend's sandbox domain only delivers to the account owner's own address). Set to `noreply@notify.beardint.com` (2026-09-11) — `notify.beardint.com` is verified in Resend (DKIM + SPF) specifically to avoid touching the apex `beardint.com` domain's existing M365 mail records
- `CRON_SECRET` — random string; Vercel auto-attaches it as `Authorization: Bearer <value>` on cron-triggered requests, and the function rejects anything else

**Send-outcome tracking (2026-09-11):** `reminder_last_sent_date` is only set if at least one recipient's send actually succeeds (`results.some(r => r.ok)`), not merely attempted. With only one cron fire per weekday group (no DST-offset pairing as of 2026-09-21), a total Resend outage just leaves the flag unset — there's no same-day retry, only tomorrow's run is unaffected by a phantom "already sent."

**Status as of 2026-09-21:** working — env vars configured, `notify.beardint.com` verified in Resend, per-weekday-target cron schedule (2 entries, CDT-correct, no DST auto-adjustment, no time-of-day gate) live in `vercel.json`/`api/daily-reminder.js`. A manual +1hr schedule edit before November 1, 2026 keeps send times precisely on target (see ⚠ above), but is no longer required for the reminder to keep sending at all. Verify with `curl -H "Authorization: Bearer <CRON_SECRET>" "https://<deployed-url>/api/daily-reminder?dryRun=1"` and check the JSON response, or the Resend dashboard for real sends.

---

### 5.11 Table: `attendance_incidents`

Manager-logged attendance incidents (absences, tardies, no-calls). Distinct from `pto_requests`: a PTO request is submitted in advance by the employee; an attendance incident is logged after the fact by a manager/admin about something that went wrong. Added 2026-09-30 for the Admin Console Attendance tab (see 8.6).

| Column | Type | Notes |
|---|---|---|
| `id` | uuid (PK) | Auto-generated |
| `employee_id` | uuid (FK) | References `profiles.id` |
| `incident_date` | text | `YYYY-MM-DD`, same local-date convention as `timesheets.week_start` |
| `type` | text | `Absence` or `Tardy` |
| `notified` | boolean | Whether the employee called/texted before their shift. `false` covers a no-call/no-show without needing a separate incident type |
| `minutes_late` | numeric | Only meaningful for `Tardy`; null for `Absence` |
| `note` | text | Optional free-text detail from the logging manager |
| `logged_by` | uuid (FK) | References `profiles.id` — the manager/admin who logged the incident |
| `created_at` | timestamptz | Auto-set on insert |

Created after the October 30, 2026 Supabase Data API grant change took effect for new tables (see 6.6), so its creation SQL includes explicit `authenticated`/`service_role` grants alongside the table definition — no `anon` grant, since the app always requires login.

---

### 5.12 Table: `calendar_feed_tokens`

**Unused since 2026-12-15 (same day it was added).** Held one private calendar-subscription token per user for the subscription feed (`api/pto-calendar.js`), which was replaced by calendar invites on approval (see 8.4b). The table and its RLS/grants (6.9) were left in place; nothing in the app reads or writes it. Safe to drop later (`drop table public.calendar_feed_tokens;`).

| Column | Type | Notes |
|---|---|---|
| `user_id` | uuid (PK, FK) | References `profiles.id`, `on delete cascade` |
| `token` | uuid | Unique, `default gen_random_uuid()` — the only credential in the feed URL |
| `created_at` | timestamptz | Default `now()` |

Kept out of `profiles` on purpose: every logged-in user can currently read the whole `profiles` table (see 6.1 note), which would expose everyone's link.

---

### 5.13 Table: `company_holidays` (2026-12-15)

One row per company holiday (the date it's observed), managed in Admin → Holidays (8.6). Everyone has the day off; whether it's paid depends on 5.14.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid (PK) | `default gen_random_uuid()` |
| `holiday_date` | date | Unique — one holiday per date |
| `name` | text | e.g. "Independence Day (observed)" |
| `invites_sent_at` | timestamptz | Set by `api/holiday-invites.js` after invites go out; null = not sent |
| `created_at` | timestamptz | Default `now()` |

Used by: the "🎉 Company Holiday" badge on the employee timesheet and the paid-holiday auto-fill (8.3), the daily reminder skip (5.10), and the holiday calendar invites (8.6).

### 5.14 Table: `employee_pay_settings` (2026-12-15)

| Column | Type | Notes |
|---|---|---|
| `user_id` | uuid (PK, FK) | References `profiles.id`, `on delete cascade` |
| `paid_holidays` | boolean | Default `false`. Set in Admin → Team (**Paid holidays** checkbox) |
| `updated_at` | timestamptz | Default `now()` |

Kept out of `profiles` on purpose (every logged-in user can read all of `profiles`, see 6.1): only managers can read or change everyone's row; an employee can read only their own, which the timesheet needs to decide whether to auto-fill holiday hours. A missing row means unpaid.

---

## 6.0 Row Level Security (RLS) Policies

RLS is enabled on all tables. The following policies are required:

### 6.1 `profiles`
| Policy | Operation | Rule |
|---|---|---|
| Users can read own profile | SELECT | `auth.uid() = id` |
| Users can update own profile | UPDATE | `auth.uid() = id` |
| Managers can update profiles | UPDATE | Caller has `role='admin'` or `is_manager=true` |
| Users can claim their own pre-created profile | UPDATE | `email = auth.email()` (using), `id = auth.uid()` (with check) — added 2026-09-01, see 16.1 profile re-keying fix |

**Note:** in practice every logged-in user (not just managers) successfully loads the *entire* `profiles` table (`App.js` `handleLogin`, unfiltered `select("*")`) — the actual deployed SELECT policy is evidently broader than "own profile only" as documented above. Not yet reconciled; if you're touching `profiles` RLS, check the live policy list in Supabase rather than trusting this table blindly.

### 6.2 `timesheets`
| Policy | Operation | Rule |
|---|---|---|
| Users can manage own timesheets | ALL | `auth.uid() = employee_id` |
| Managers can view all timesheets | SELECT | Caller has `role='admin'` or `is_manager=true` |
| Managers can update all timesheets | UPDATE | Caller has `role='admin'` or `is_manager=true` |

### 6.3 `timesheet_entries`
| Policy | Operation | Rule |
|---|---|---|
| Users can manage own entries | ALL | Entry's timesheet belongs to `auth.uid()` |
| Managers can read all entries | SELECT | Caller has `role='admin'` or `is_manager=true` |

### 6.4 `daily_reports`
| Policy | Operation | Rule |
|---|---|---|
| Users can manage own reports | ALL | Report's timesheet belongs to `auth.uid()` |
| Managers can read all reports | SELECT | Caller has `role='admin'` or `is_manager=true` |

### 6.5 `projects` / `employee_projects` / `pto_requests` / `app_settings`
Standard read/write policies scoped to authenticated users, with manager-level write access where applicable.

### 6.6 Rule: New Tables Need Explicit Grants (effective October 30, 2026)

Starting **October 30, 2026**, Supabase stops automatically granting Data API access to new tables in the `public` schema. Any table created after that date is **unreachable from the app** (supabase-js returns `permission denied`) until grants are added. The 8 existing tables (5.1–5.8) keep their current grants, so no action is needed for them.

**Every new table must include, in the same SQL that creates it:**

```sql
create table public.new_table ( ... );

alter table public.new_table enable row level security;

grant select, insert, update, delete on public.new_table to authenticated;
grant select, insert, update, delete on public.new_table to service_role;

-- then add RLS policies (see 6.1–6.5 for patterns)
```

- **No `anon` grant.** Every part of BeardONE requires a login, so new tables are not exposed to unauthenticated requests. This is a deliberate change from Supabase's example template, which includes `grant select ... to anon`.
- **`service_role` grant is required** for anything read or written by server-side routes (`api/daily-reminder.js`, `api/send-export-email.js`).
- **Grants and RLS are separate layers.** A grant makes the table reachable; RLS policies decide which rows a user can see. A new table needs both.
- If the app returns `permission denied` on a new table, the error message includes the exact `GRANT` statement to run.
- Schema changes are currently run by hand in the Supabase SQL editor (no migration files). If migrations or preview branches are adopted later, the grants must be in the migration file itself.
- Verify exposure in Supabase → Project Settings → Data API.

---

### 6.7 `attendance_incidents`
| Policy | Operation | Rule |
|---|---|---|
| Managers can manage attendance incidents | ALL | Caller has `role='admin'` or `is_manager=true` |

No employee-facing policy — this table is manager/admin-only territory, same audience as PTO History, and isn't read anywhere in `EmployeeView`.

### 6.8 Unique constraints required by auto-save (2026-10-16)

Auto-save (8.3) updates rows in place with `upsert`, which needs these unique constraints. Run once in the Supabase SQL editor:

```sql
alter table public.timesheet_entries
  add constraint timesheet_entries_ts_proj_day_key unique (timesheet_id, project_id, day_name);

alter table public.daily_reports
  add constraint daily_reports_ts_day_key unique (timesheet_id, day_name);
```

**Status: applied 2026-10-16** (run by Daniel in the SQL editor — "Success. No rows returned"), so auto-save is on the upsert path. Until they existed, `writeRows()` got Postgres error `42P10` and falls back to the old delete-then-insert path, so the app works either way — the constraints just remove the data-loss risk. If an `alter` fails with a duplicate-key error, duplicate rows already exist and must be cleaned up first.

---

### 6.9 `calendar_feed_tokens` (2026-12-15)

| Policy | Operation | Rule |
|---|---|---|
| Users manage their own calendar link | ALL | `user_id = auth.uid()` (USING and WITH CHECK) |

Grants per 6.6: `select, insert, update, delete` to `authenticated` and `service_role`; no `anon`. The feed endpoint reads it with the service role key.

```sql
create table public.calendar_feed_tokens (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  token uuid not null unique default gen_random_uuid(),
  created_at timestamptz not null default now()
);
alter table public.calendar_feed_tokens enable row level security;
grant select, insert, update, delete on public.calendar_feed_tokens to authenticated;
grant select, insert, update, delete on public.calendar_feed_tokens to service_role;
create policy "Users manage their own calendar link" on public.calendar_feed_tokens
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
```

### 6.10 `company_holidays` / `employee_pay_settings` (2026-12-15)

| Table | Policy | Operation | Rule |
|---|---|---|---|
| `company_holidays` | Everyone can read company holidays | SELECT | any logged-in user |
| `company_holidays` | Managers manage company holidays | ALL | caller has `is_manager` or `role='admin'` |
| `employee_pay_settings` | Users read their own pay settings | SELECT | `user_id = auth.uid()` |
| `employee_pay_settings` | Managers manage pay settings | ALL | caller has `is_manager` or `role='admin'` |

Grants per 6.6. `api/holiday-invites.js` and `api/daily-reminder.js` read with the service role key.

```sql
create table public.company_holidays (
  id uuid primary key default gen_random_uuid(),
  holiday_date date not null unique,
  name text not null,
  invites_sent_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.company_holidays enable row level security;
grant select, insert, update, delete on public.company_holidays to authenticated;
grant select, insert, update, delete on public.company_holidays to service_role;
create policy "Everyone can read company holidays" on public.company_holidays
  for select to authenticated using (true);
create policy "Managers manage company holidays" on public.company_holidays
  for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and (p.is_manager or p.role = 'admin')))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and (p.is_manager or p.role = 'admin')));

create table public.employee_pay_settings (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  paid_holidays boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.employee_pay_settings enable row level security;
grant select, insert, update, delete on public.employee_pay_settings to authenticated;
grant select, insert, update, delete on public.employee_pay_settings to service_role;
create policy "Users read their own pay settings" on public.employee_pay_settings
  for select to authenticated using (user_id = auth.uid());
create policy "Managers manage pay settings" on public.employee_pay_settings
  for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and (p.is_manager or p.role = 'admin')))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and (p.is_manager or p.role = 'admin')));
```

---

## 7.0 Application Architecture

### 7.1 Single-File React Application

The entire application is contained in `src/App.js` (~1,326 lines). It is organized into the following sections:

```
Brand Constants & Utilities
BIM Slideshow Component (BeardCanvas)
UI Primitives (Badge, Btn, Input, Textarea, Select, Card, SectionHead)
LoginScreen
PTOModal  (removed 2026-10-16)
EmployeeView
ManagerView
AdminConsole
Root App (App)
```

### 7.2 Routing Model

There is no React Router. Navigation is state-driven via a `view` state variable in the root `App` component:

```
view = "timesheet" → <EmployeeView />
view = "manager"   → <ManagerView />   (is_manager = true only)
view = "admin"     → <AdminConsole />  (is_manager = true only)
```

### 7.3 Authentication Flow

1. App loads → `supabase.auth.getSession()` checks for existing session
2. If session exists → `handleLogin(user)` loads profile and project data
3. If no session → `LoginScreen` rendered
4. `onAuthStateChange` listener handles session changes (sign in/out)
5. On sign-out → state cleared, `LoginScreen` rendered

---

## 8.0 Component Reference

### 8.1 `BeardCanvas`

Full-viewport animated background. Cycles through 7 BIM project photos with cross-fade transitions. Overlays: diagonal watermark pattern ("BEARD ONE" / "1% BETTER EVERY DAY"), dark overlay, and radial vignette.

**Key constants:**
- `FADE_MS = 2000` — cross-fade duration (ms)
- `HOLD_MS = 7000` — time each image displays (ms)
- `BIM_IMAGES` — array of 7 background image paths

---

### 8.2 `LoginScreen`

Three modes: `login`, `signup`, `reset`.

**Login:** Email + password → `supabase.auth.signInWithPassword()`  
**Sign Up:** Name + email + password → `supabase.auth.signUp()` → profile auto-created  
**Reset:** Email → `supabase.auth.resetPasswordForEmail()`

Connection errors display a user-friendly "Database Sleeping" message with recovery instructions.

---

### 8.3 `EmployeeView`

Props: `{ profile, projects, settings }`

**State:**
- `days` — array of 7 day objects, each containing `entries` (keyed by project ID), `location`, `notes`, `report`
- `saving`, `savedMsg`, `submitted` — UI feedback states
- `myPTO` — employee's PTO request history
- `showPTO`, `showReminderPanel` — modal visibility flags
- `holidays` — company holiday name (or null) for each day of the viewed week (5.13); shown as a "🎉 Company Holiday" badge on the day. `loadTimesheet()` also reads the employee's own `employee_pay_settings` row (5.14) and, if paid and the week isn't submitted, fills `HOLIDAY_HOURS` (8) REG on the Holiday code (`holidayProjectOf()`, see 8.6 Holidays Tab) for any holiday without Holiday hours, then queues an auto-save. Clearing the hours and reloading fills them again. For every employee (paid or not), a holiday whose daily report text is empty gets `Company Holiday – <name>` with the location cleared (2026-12-21); text someone typed is never overwritten, and clearing it then reloading fills it again. Because the report now has text, holidays appear in the Daily Reports export.
- `viewWS` — currently viewed week start date (defaults to current week, `WS`)
- `viewWeekKey` — `toDateStr(viewWS)` used as Supabase query parameter; `isCurrentWeek` — `viewWeekKey===WEEK_KEY`

**Week navigation (added 2026-09-21):** `‹` / `›` buttons next to the week label in the sticky header shift `viewWS` by ±7 days via `shiftWeek(dir)`, letting an employee go back and fill out/submit a past week's timesheet (e.g. one missed last pay period). Forward navigation is capped at the current week (`shiftWeek` no-ops if the target date is after `WS`) — employees can't pre-fill future weeks. A "This Week" button appears whenever `viewWeekKey!==WEEK_KEY` to jump back to today. Changing weeks resets `days` to blank (dates recalculated from `viewWS`) and re-fetches via `loadTimesheet()`, keyed off `viewWeekKey` in a `useEffect`. The "Today" highlight/badge on a day card is gated on `isCurrentWeek` so a past week's matching weekday isn't mislabeled. Each week is its own `timesheets` row (unique on `employee_id,week_start`), and the existing per-timesheet `submitted` lock (disables inputs once status is `submitted`/`approved`) already applies per week with no code change needed — RLS (`auth.uid()=employee_id`, no date restriction) already permitted this; it was purely a front-end gap.

**Key functions:**

| Function | Description |
|---|---|
| `loadTimesheet()` | Fetches existing timesheet + entries + reports for `viewWeekKey` (the currently viewed week, not always the current week). Fires on mount and whenever `viewWeekKey` changes. |
| `shiftWeek(dir)` | Shifts `viewWS` by `dir*7` days; ignores forward shifts past the current week. |
| `handleSave(submit)` | Saves the viewed week via `writeRows()` (upsert in place, then deletes rows the employee cleared to zero/blank). `submit=false` is the auto-save path and never changes status; `submit=true` saves then sets status `submitted`. Guards against overlapping saves (`savingRef`/`queuedRef`). |
| `flushSave()` | Cancels the pending auto-save timer, waits for any in-flight save, then saves immediately if anything is unsaved. Called before changing weeks. |
| `updateEntry(dayIdx, projId, field, val)` | Updates a single hour field in local state |
| `updateDay(i, field, val)` | Updates location/notes/report for a day |

**Sticky action bar (top of view):**
- Row 1: Employee name, ‹ week range › + "This Week" jump button, emp_no, hours summary (REG/OT/DT/Total), saved/submitted badge
- Row 2: Request Time Off · Reminders · Submit ✓ (Save Draft button removed 2026-10-16 — replaced by auto-save)

**Day cards:** One per day (Mon–Sun). Contains location selector, project/hour grid, notes field, daily report field. Transparent background (`rgba(6,4,4,0.22)`) to show BIM background images.

**Save behavior — auto-save (2026-10-16):** Every edit (`updateEntry`/`updateDay`) marks the sheet dirty; 1.5 seconds after the last keystroke the week saves in the background. It also saves immediately when switching weeks (‹ › / This Week), when the browser tab is hidden or closed, and when the employee leaves the timesheet view (Manager/Admin tabs). The header shows **Saving…** → **✓ All changes saved**, or **⚠ Not saved — retrying** (auto-retries every 5 s); the browser warns before closing if a save is still pending. Submitted/approved weeks are locked and never auto-save. Rows are written with `upsert` on the unique keys in 6.8 instead of the old delete-then-insert, so a dropped connection mid-save can't wipe a week; rows cleared to 0 hours / blank text are deleted afterward. A brand-new week's `timesheets` row is created with `ignoreDuplicates`, so auto-save never overwrites an existing row's status. Note: hours on a project that is later unassigned from the employee are now kept rather than silently deleted on the next save.

---

### 8.4 `PTOModal` (Request Time Off)

Props: `{ profile, onClose, onSubmit }`

**Restored 2026-12-15** (had been removed 2026-10-16). Employees submit a time-off request (type, start/end date, optional hours and reason) into `pto_requests` with status `pending`. The employee's "My Time Off Requests" card shows only requests whose end date is today or later, so old requests (including rejected ones) drop off automatically. PTO hours are still entered on the timesheet against the PTO charge code; balances live in isolved.

---

### 8.4a `CalendarFeedModal` (📆 Calendar Link) + `api/pto-calendar.js` (removed)

**Removed 2026-12-15, the same day it shipped.** A subscription feed adds a *separate* calendar in Outlook; Daniel wants approved time off on each person's own calendar. Replaced by the calendar invites in 8.4b. The original design is kept below for reference.

Props: `{ profile, onClose }`. Opened from the **📆 Calendar Link** button next to **📅 Request Time Off** on the employee timesheet.

- Loads (or creates) the user's row in `calendar_feed_tokens` and shows their private link: `{origin}/api/pto-calendar?token=<token>`, with Copy, Reset Link, and Outlook subscribe steps (new Outlook / web: Add calendar → Subscribe from web; classic: Add Calendar → From Internet).
- `api/pto-calendar.js` (GET, no login — the token is the credential) returns an iCalendar feed of `pto_requests` with `status='approved'` and `end_date` within the last 180 days or later. Employee token → own requests only. Manager token (`profiles.is_manager`) → own plus everyone's.
- Events are all-day (`DTEND` = day after `end_date`), UID `pto-<id>@beardone-timesheet`, so edits and removals update in place on refresh. Own time off shows as Out of Office; other people's time off on the manager feed shows as Free so it doesn't block the manager's calendar.
- Uses existing env vars `REACT_APP_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` (already set for `api/daily-reminder.js`).
- Outlook controls the refresh interval for subscribed calendars (typically several hours); `REFRESH-INTERVAL`/`X-PUBLISHED-TTL` request 1 hour but are only hints.

---

### 8.4b Time-off decision emails (`api/pto-decision-email.js`, 2026-12-15)

- Manager Review → **Pending Time Off Requests**: **✓ Approve** saves the status, then emails the employee. **✕ Deny** first opens an optional note box (**Confirm Deny** / **Cancel**); the note is included in the email only (not stored).
- `POST /api/pto-decision-email` `{ requestId, note? }` with the manager's session bearer token; requires `profiles.is_manager`. The email follows the request's saved status (`approved` / `rejected`); a still-`pending` request returns 409. Recipient email is looked up server-side from `profiles`.
- Approved email: dates, hours, reminder to log hours against the PTO charge code, and an attached Outlook calendar invite (`invite.ics`, `METHOD:REQUEST`, Resend attachment `content_type: text/calendar; charset=utf-8; method=REQUEST`). Denied email: dates and the optional note, no invite.
- **Two invites per approval (revised 2026-12-15):**
  - **Employee:** all-day event (`DTEND` = day after `end_date`), Show As **Out of Office** (`X-MICROSOFT-CDO-BUSYSTATUS:OOF`), titled `<Name> - OOO (m/d/yy - m/d/yy)`. Accepting puts it on their own calendar.
  - **Approving manager:** separate email with its own all-day invite, same title, Show As **Free** (`TRANSP:TRANSPARENT`), no reminder. All-day + Free keeps it in the thin banner across the top of the week without blocking or crowding the day, matching how the team's OOO events have always looked on Daniel's calendar. Not sent when a manager approves their own request.
  - UIDs `pto-<id>@beardone` (employee) and `pto-<id>-mgr@beardone` (manager) are fixed per request, and `SEQUENCE` is the send time, so a re-send updates the existing event instead of duplicating it. Organizer is the `REMINDER_FROM_EMAIL` address; attendees have `RSVP=FALSE` so accepting doesn't try to reply to the no-reply sender.
  - Response: `{ ok, to, approved, manager: { ok, to, error? } | null }`; the Manager Review status bar reports both sends.
  - **Email subject = event title.** Outlook titles an accepted meeting request with the email *subject*, not the invite's `SUMMARY`, so both approval emails use the subject `<Name> - OOO (m/d/yy - m/d/yy)` (changed 2026-12-15 after the first live test showed "Time Off Approved: …" as the calendar title). BIS's mail gateway adds an "(EXTERNAL)" prefix to the subject, which carries into the title; only IT can remove that, by trusting `notify.beardint.com`. Denied emails keep `Time Off Not Approved: <dates>`.
- Sent through Resend with the existing `RESEND_API_KEY` / `REMINDER_FROM_EMAIL`. A failed email doesn't undo the decision; the result shows in a status bar above the requests list.

---

### 8.5 `ManagerView`

Props: `{ employees, projects, settings }`

**State:**
- `timesheets` — all timesheets for the selected review week
- `selected` — currently selected employee ID
- `detail` — `{ empId, tsId, entries[], reports[] }` for the open detail panel
- `reviewWS` — currently viewed week start date (defaults to current week)
- `reviewWeekKey` — `toDateStr(reviewWS)` used as Supabase query parameter

**Week navigation:** `‹` / `›` arrows shift `reviewWS` by ±7 days. "Today" button resets to current week. Changing week clears selection and reloads timesheets.

**Employee card states:**
- `Pending` — no timesheet submitted
- `● Submitted` (red accent) — submitted, awaiting review. Shows "Click to review →"
- `✓ Approved` (green) — approved. Shows "Click to view →"
- `✗ Rejected` (red) — rejected

**Detail panel:** Opens below cards on click. Shows all days with hours, project/task/expense/description labels, location, notes (labeled NOTES: in amber), and daily report. Approve ✓ / Reject ✗ buttons appear when status = `submitted`.

**Approve flow:** Updates timesheet status to `approved`. Reloads data but preserves open detail panel.

**Reject flow:** Opens rejection note input. Updates status to `rejected` with note stored in `rejection_note` column.

**Excel Export** (`exportTimesheets()`, triggered by the "↓ Export & Email Timesheets" button):
- Uses `window.ExcelJS` (ExcelJS 4.4.0 loaded via CDN in `index.html`) — switched from SheetJS community edition (2026-09-02) because SheetJS's free build cannot write cell borders, fonts, or number formats, and matching the real company timesheet template exactly requires all three
- Per-employee tabs are built by `buildTimesheetSheet()` in `src/timesheetTemplate.js`, a cell-for-cell reproduction (merges, fonts, borders, number formats, formulas, page setup/print header) of the actual BIS company timesheet template, reverse-engineered from a completed sample workbook. **Visually verified (2026-09-11)** against the reference sample (`VDC-Timesheets-DHancock-WE 08-30-2026.xlsx`) by exporting both to PDF and comparing directly — one defect found and fixed: a stray partial-border artifact in the blank footer area below the closing double-rule (leftover "footer spacer rows" code drew partial left/right corner borders that don't exist in the real form); the block was removed and the fix confirmed gone in the regenerated PDF
- Operates on all submitted + approved timesheets for the currently-reviewed week (`reviewWS`, navigable via ‹/› — export dates are anchored to this, not to "today")
- Produces two downloaded files plus per-record archive copies in Supabase Storage (see 5.9):
  1. **`BIS_VDC_Timesheets_{weekEndDate}.xlsx`** — one tab per employee, named by `emp_no`. Matches the company template: Employee No./Name, Week-Ending date, Employee/Supervisor signature (typed name in Lucida Handwriting font) and Site/Foreman (left blank — no data source yet) header block; PROJECT #, TASK #, EXPENSE TYPE, PROJECT DESCRIPTION columns; 7 day columns (Mon–Sun) × REG/OT/DT; live SUM formulas for row and column totals. Fixed 8 project rows to match the template; if an employee has more than 8 projects in a week, extra rows are appended below row 20 and the totals-row SUM range widens automatically to cover them. Confirmed correct with 3 real employees in one workbook (2026-09-11): distinct, correctly-labeled tabs (`BAR9939`/`PUG1723`/`HAN4127`), no cross-employee data contamination, identical formula/border structure across tabs
  2. **`BIS_VDC_DailyReports_{weekEndDate}.xlsx`** — single tab, all employees for the week, one row per employee per day that has a location, notes, or report entry.
- Also uploads: one single-tab timesheet workbook per employee to `{profiles.timesheet_file_location}/...` in the `timesheet-records` bucket, and one copy of the daily-report workbook to `{app_settings.daily_report_file_location}/...`. Employees/settings with no folder configured are skipped and listed in the status message. That same per-employee buffer (byte-identical) is also what gets emailed to the employee — see below.
- Also emails via `api/send-export-email.js` (2026-09-11, tested end-to-end against real Supabase/Resend credentials on a Vercel preview deployment):
  1. Timesheets workbook → `payroll_email`; daily report workbook → `manager_email` (Admin → Settings, both `;`-split for multiple recipients).
  2. **Each employee is CC'd their own single-tab timesheet** — added 2026-09-11. The client sends `{employeeId, base64}` per employee (the same buffer used for the Storage archive copy); the server re-looks-up each employee's real email from `profiles` by id rather than trusting the client, then sends. Response includes `employees: [{employeeId, email, ok/skipped/error}]`, surfaced in the export status message as `Employee copies: N/M sent`.
  - Authorization: verifies the caller's Supabase session server-side and requires `profiles.is_manager === true` — **not** a `role === "manager"/"admin"` string check (fixed 2026-09-11; `role` is a free-text job-title field, e.g. "VDC/BIM Manager", and was never going to match a literal enum value, which 403'd every real manager). `is_manager` is the same boolean every other authorization check in the app already uses.
  - Sender domain: uses `REMINDER_FROM_EMAIL` (`noreply@notify.beardint.com`, verified in Resend — see 5.10). No longer blocked on domain verification.

---

### 8.6 `AdminConsole`

Props: `{ employees, setEmployees, projects, setProjects, settings, setSettings, currentUser }`

Sub-tabs: **Team · Projects · Locations · Time Off Requests · Attendance · Holidays · Settings** (PTO History removed 2026-10-16; Time Off Requests restored 2026-12-15; Holidays added 2026-12-15)

#### Team Tab
- Lists all employees with role, emp_no, manager status
- Edit: name, emp_no, role, is_manager, default_location
- Project assignment: toggle checkboxes per project per employee
- Add new team member (creates profile record, does not create auth user)
- Remove employee

**`saveEmpEdit` fix note:** Uses `.select().single()` after update to confirm row was actually written. Returns error if RLS blocks the update.

#### Projects Tab
- Lists all projects
- Edit: project_num, task_num, expense_type, project_name, description, active
- Add new project
- Remove project

**`saveProjEdit` fix note:** Destructures only DB columns before sending to Supabase to avoid passing React-side fields that cause rejection.

#### Locations Tab
- Manages the list of location options shown on employee timesheets
- Stored as JSON string in `app_settings` under key `locations`

#### Attendance Tab (added 2026-09-30, reporting added same day)
- "Attendance Report" card: From/To date range + an Employee filter (All or one). Drives three things: the summary cards below it, the Excel export, and the printable per-employee summary.
- "↓ Export to Excel" downloads `BIS_VDC_Attendance_{from}_to_{to}.xlsx` — one row per matching incident (Employee, Emp #, Date, Type, Notified, Min Late, Note, Logged By), reusing the existing `downloadWorkbook()` helper and the ExcelJS CDN already loaded for the timesheet export (8.5). Works for All Employees or a single one.
- "🖨 Print Employee Summary" (enabled once a specific employee is selected in the filter) prints a clean, white-background, letterhead-style record for that employee via a hidden `#attendance-print-area` div + an `@media print` CSS block (injected once as an inline `<style>` tag wrapping `AdminConsole`'s return in a Fragment) — everything else on the page is hidden while printing. Includes employee/period/summary counts, the incident table, and blank supervisor-signature/date lines, intended for a write-up or personnel file copy.
- Per-employee summary cards: absence count, tardy count, and no-call count — now driven by the report's From/To range (defaults to the last 90 days) instead of a hardcoded cutoff
- "Log New Incident" form: employee, date, type (Absence/Tardy), a "called/texted before shift" checkbox (unchecked = no-call), minutes late (Tardy only), optional note. No approval workflow — the manager entering it is the record.
- Chronological incident log below the form (all-time, not range-filtered), each row removable (confirm-then-delete, same pattern as Team/Projects rows)
- Admin-only, same tab bar as PTO History; no shortcut entry point was added to Manager Review — the Admin Console tab is the sole way to log an incident for now (deferred, see 16.3). Reporting is Admin Console-only too — no employee-facing "my attendance" view.

#### Holidays Tab (added 2026-12-15) — `HolidaysTab`
- Year view (‹ ›) of `company_holidays` (5.13): add (date observed + name), edit, remove.
- **📧 Send Calendar Invites** sends every not-yet-sent holiday for that year; each row also has **Send / Resend**. The client calls `POST /api/holiday-invites { holidayId }` once per holiday (manager session required) and shows the results in the tab's status line.
- `api/holiday-invites.js`: one all-day Outlook invite per employee with an email (`demo@beardint.com` excluded), Show As **Out of Office**, subject and title `BIS Holiday - <name>` (Outlook titles the event with the email subject). Everyone gets it, paid or unpaid. UID `holiday-<holidayId>-<profileId>@beardone`, `SEQUENCE` = send time, so a resend after an edit updates the event in place. Sends are spaced 600 ms apart (Resend's ~2/sec limit). Sets `invites_sent_at`.
- Editing a holiday whose invites already went out offers to resend. Removing one sends `{ cancel: true }` first (METHOD:CANCEL, `STATUS:CANCELLED`, subject `Canceled: …`), which removes it from calendars; the row is only deleted if the cancellations went out.
- **Holiday charge code** picker → `app_settings.holiday_project_id` (fallback: the project whose task # is `HOL`, i.e. 10-11-6035). Warns if a paid-holiday employee isn't assigned to that code. The Settings tab's Save skips this key so a stale copy can't overwrite it.

#### Settings Tab
- Company name, supervisor name, reminder time, reminder days

---

## 9.0 UI Design System

### 9.1 Brand Colors

| Token | Hex | Usage |
|---|---|---|
| `accent` | `#c0392b` | Primary red — buttons, active states, today highlight |
| `gold` | `#c9a84c` | Project numbers, emp_no |
| `amber` | `#f5a623` | Save Draft button, warnings, labels |
| `green` | `#2dd4a0` | Approve, submitted total hours |
| `text` | `#ffffff` | Primary text |
| `muted` | `#b0a8a4` | Secondary text, labels |
| `border` | `#3a2525` | Card borders |

### 9.2 Transparency System

| Element | Opacity | Notes |
|---|---|---|
| Employee day cards | `rgba(6,4,4,0.22)` | Highly transparent — BIM images show through |
| Employee sticky header | `rgba(6,4,4,0.22)` | Matches day cards |
| Manager/Admin cards | `rgba(8,4,4,0.88)` | Near-opaque — data readability priority |
| Manager/Admin headers | `rgba(8,4,4,0.88)` | Matches cards |

### 9.3 Layout

- **Max content width:** 780px, centered
- **Sticky header offset:** `top: 113px` (accounts for main nav + tab bar height)
- **Font:** DM Sans (Google Fonts)
- **No external CSS framework** — all styles are inline React style objects

### 9.4 Background System

- 7 rotating BIM project photos (piping, mechanical, electrical)
- Cross-fade transition: 2s fade, 7s hold per image
- Overlays (bottom to top): image → dark overlay (38% opacity) → diagonal watermark → radial vignette
- Watermark: "BEARD ONE" / "1% BETTER EVERY DAY" at three depth layers

---

## 10.0 Key Utility Functions

| Function | Description |
|---|---|
| `weekStart()` | Returns Monday 00:00:00 local time for the current week |
| `toDateStr(d)` | Converts Date to `YYYY-MM-DD` using **local timezone** (not UTC) |
| `weekLabel(s)` | Returns `"Jun 22 – Jun 28, 2026"` formatted label |
| `dateOfDay(ws,i)` | Returns `"Mon Jun 23"` for day i of week starting ws |
| `excelDate(ws,i)` | Returns `"06/23/2026"` for Excel column headers |
| `isConnectionError(msg)` | Detects Supabase pause / network failure from error message |
| `fmt12(t)` | Converts `"14:30"` to `"2:30 PM"` |
| `uid()` | Generates a random 7-character ID |
| `todayName()` | Returns current day name e.g. `"Wednesday"` |
| `isWeekday()` | Returns true Monday–Friday |

---

## 11.0 Error Handling

### 11.1 Supabase Connection / Database Sleep

When Supabase free tier pauses after 7 days of inactivity, the app detects the connection failure and displays a branded error screen:

- 😴 **"Database Sleeping"** heading
- Step-by-step recovery instructions (go to supabase.com → restore project → wait 60s → refresh)
- ↻ Refresh Page button
- ← Back to Login button
- Tip to upgrade to Supabase Pro ($25/mo) to prevent recurrence

Detection covers: `failed to fetch`, `networkerror`, `load failed`, `connection`, `timeout`, `unavailable`, `502`, `503`, `504`.

### 11.2 Login Errors

Login is wrapped in try/catch. Connection errors show the sleeping database message. Auth errors (wrong password, etc.) show the Supabase error message directly.

### 11.3 Save Errors

`handleSave` and `saveEmpEdit` capture Supabase errors and flash them to the user. `saveProjEdit` confirms the row was updated via `.select().single()` and alerts if no rows were affected (RLS block indicator).

---

## 12.0 Known Limitations & Phase 3 Items

| Item | Status | Notes |
|---|---|---|
| PTO balance tracking | Removed | Managed externally by company HR platform |
| Excel export formatting | Functional | Column widths pre-set; no cell formatting/color |
| Demo / read-only mode | Planned (Phase 3) | `is_demo` flag to restrict editing for external viewers |
| Reporting date range export | Planned (Phase 3) | Currently exports current week only |
| OH code management tab | Deferred | OH codes managed as regular projects |
| Employee self-edit profile | Not implemented | Emp# and settings set by admin only |
| Supabase Pro upgrade | Recommended | Prevents free-tier database pause |

---

## 13.0 Deployment

### 13.1 Vercel

- **Project:** `timesheet-app` (Hobby plan)
- **Production URL:** `timesheet-app-snowy.vercel.app`
- **Build command:** `npm run build`
- **Output directory:** `build`
- **Framework:** Create React App
- **Auto-deploy:** Every commit to `main` branch triggers a new production deployment (~60 seconds)

### 13.2 Deployment Workflow

1. Make changes to `src/App.js` (or other files) locally or in Claude
2. Open `github.com/dhancock69/timesheet-app/blob/main/src/App.js`
3. Click pencil icon → Ctrl+A → paste new content → Commit changes
4. Vercel auto-deploys within ~60 seconds
5. Verify at Vercel dashboard → Deployments → check for green "Ready" status

### 13.3 GitHub Repository

- **URL:** `github.com/dhancock69/timesheet-app`
- **Branch:** `main` (single branch)
- **Primary files changed during development:** `src/App.js`, `public/index.html`

---

## 14.0 Supabase Project

- **Organization:** Beard Integrated Systems
- **Project name:** beard-timesheet
- **Plan:** Free (subject to 7-day inactivity pause)
- **Region:** (as configured at project creation)
- **Auth provider:** Email/Password only
- **Password reset redirect:** `https://timesheet-app-snowy.vercel.app`

---

## 15.0 Demo Account

A shared demonstration account is maintained for upper management presentations and onboarding:

| Field | Value |
|---|---|
| Email | `demo@beardint.com` |
| Role | employee (or manager as needed for demos) |
| Purpose | Pre-populated with sample timesheet data for demonstrations |

---

## 16.0 Current Status (as of November 20, 2026)

### 16.1 Shipped / In Production

- Full React + Supabase app deployed on Vercel, auto-deploying from `main`
- Auth with role-based access (employee, manager, admin)
- Time entry with REG/OT/DT per project code per day
- Manager Review workflow with week navigation (‹/› arrows) and approval/rejection
- ~~PTO request and tracking system~~ — removed 2026-10-16; PTO is handled in isolved
- Excel export via SheetJS, multi-tab, matching the BIS payroll template
- Admin Console: Team, Projects, Locations, PTO History, Settings tabs
- Beard-branded UI with rotating BIM background images and diagonal watermark
- Supabase "Database Sleeping" detection/recovery screen
- TDZ black-screen crash, save/race-condition, timezone, and Card `onClick` forwarding bugs all resolved
- Demo account strategy (`demo@beardint.com`) established for the upper-management presentation
- Jose Barron and James Pugh actively using the platform day-to-day
- Excel export bug fixed: per-employee sheets were listing every company project as a row (mostly blank); now only lists projects the employee actually logged hours against (`empProjs`) — found while starting Excel-export testing with Daniel's own submitted entries (low team testing participation so far)
- Excel export date bug fixed: date row and "week/period ending" header were computed from the app-load week instead of the reviewed week (`reviewWS`), so exporting a past/future week (via ‹/›) showed the wrong dates — now anchored correctly
- Added `timesheet_file_location` field to employee profiles (Admin Console → Team → edit) — Supabase Storage subfolder where that employee's weekly timesheet record archives to. Schema change applied (`ALTER TABLE profiles ADD COLUMN timesheet_file_location text;` — run 2026-08-31)
- Added `daily_report_file_location` global setting (Admin Console → Settings) — Storage subfolder for the weekly all-employee daily report archive. No schema change needed (generic `app_settings` key)
- Excel export now produces two downloaded files: `BIS_VDC_Timesheets_{weekEndDate}.xlsx` (one tab per employee, hours) and `BIS_VDC_DailyReports_{weekEndDate}.xlsx` (single tab, all employees, location/notes/report text) — daily report content was previously fetched but silently discarded
- Export also archives a record copy per employee (single-tab timesheet) plus one daily-report copy to the `timesheet-records` Supabase Storage bucket, using the folder fields above. Employees/settings left blank are skipped and reported in the export status message
- `timesheet-records` Storage bucket + INSERT/UPDATE/SELECT policies for managers/admins confirmed present in Supabase (see 5.9) — Storage archiving is unblocked

- Folder fields filled in: employee `timesheet_file_location` values set (Admin → Team) and `daily_report_file_location` set (Admin → Settings) — Storage archiving is no longer skipped
- `manager_email` and `payroll_email` (Admin → Settings) filled in; `payroll_email` holds two recipients separated by `;` — note for whenever "email submission directly to payroll" (16.3) is built: split on `;` for multiple recipients. Neither field is consumed by any code yet, so this is safe as-is
- Excel export tested end-to-end (2026-09-01): submitted a real timesheet, approved it, ran export as manager. Both downloaded files were correct and both Storage archive copies landed in `timesheet-records`. One issue found and fixed along the way: `timesheet_file_location` had been set to a real Windows/OneDrive filesystem path instead of a short Storage folder name, so the archive silently "succeeded" (200 from Supabase) but nested the file under an unusable path built from that literal string. `storagePath()` in `src/App.js` now sanitizes the folder value (backslashes → forward slashes, strips a leading drive letter) as a safety net, and the Team-edit and Settings forms show an inline warning (`looksLikeLocalPath()`) when the typed value looks like a local path rather than a Storage folder name
- Confirmed (2026-09-01): Jose Barron and James Pugh each show up as a single, correct `profiles` row (role `employee`, correct `emp_no`, no manager badge — expected, since Daniel is the only manager reviewing/approving). Both were added directly by Claude during initial app setup (not through the `inviteEmployee` admin flow, which generates a placeholder id that can mismatch the real Supabase Auth id on self-registration). `timesheet_file_location` now filled in for both (set to their employee numbers)
- Fixed the `inviteEmployee` id-mismatch bug proactively (2026-09-01, not yet needed live but would have bitten the next team member added via Admin → Team → Add Team Member): that flow creates a `profiles` row with a client-generated placeholder id (`uid()`, not a real UUID), which never matched the real Supabase Auth id once the person actually signed up — resulting in a blank duplicate profile (default role/no emp_no/no folder location) instead of using the admin-configured row. `handleSignup` and `handleLogin` in `src/App.js` now look up an existing profile by email and re-key (`UPDATE ... SET id=<real auth id>`) it instead of inserting a new blank one. Requires a new RLS policy — "Users can claim their own pre-created profile" (UPDATE, `email = auth.email()` / `id = auth.uid()`) — added to `profiles` (see 6.1); confirm it's been run in Supabase before the next new-employee signup
- Upper-management demo delivered (2026-09-01): `demo@beardint.com` populated with sample data and shared with several executives
- Daily reminder system built (2026-09-01): the old "designed but not confirmed implemented" notification UI was actually just decorative (see 5.8 note) — replaced with a real Vercel Cron + `api/daily-reminder.js` + Resend email flow, see 5.10 for full design/rationale. Fires weekdays at 1:30 PM America/Chicago, emails anyone who hasn't logged hours for the day (excluding approved PTO and already-submitted weeks)
- Email submission directly to payroll built (2026-09-02): `exportTimesheets()` (`ManagerView`, `src/App.js`) now emails both exported workbooks automatically on every click of "Export & Email Timesheets" — the timesheets workbook (per-employee tabs) to `payroll_email`, the daily report workbook to `manager_email`, both split on `;` for multiple recipients. New endpoint `api/send-export-email.js` sends both via Resend with the workbook as a base64 attachment. Export panel copy and button ("↓ Export & Email Timesheets") updated so it's clear emails go out, addressing prior confusion where the button gave no indication anything would be emailed.
- Per-employee timesheet export rebuilt to match the real BIS company template exactly (2026-09-02): Daniel uploaded a completed sample (`VDC-Timesheets-DHancock-WE 08-30-2026.xlsx`); the raw OOXML was reverse-engineered cell-by-cell (fonts, borders, merges, number formats, formulas, page setup) since the previous export only loosely resembled the real form. This required switching the export library from SheetJS community edition (can't write borders/fonts/number formats) to **ExcelJS** (`public/index.html` CDN swap, `xlsx` → `exceljs` 4.4.0) — new module `src/timesheetTemplate.js` (`buildTimesheetSheet()`) now reproduces the template's header block (Employee No./Name, Week-Ending, signatures in Lucida Handwriting font, Site/Foreman left blank), 7-day REG/OT/DT grid with live SUM formulas, and print header/page setup. Decisions made with Daniel: Supervisor's Signature always shows the real supervisor (`settings.supervisor`), not a self-signed value; Site/Foreman stays blank (no data source); the template's fixed 8 project rows expand automatically (with widened SUM range) if an employee logs more than 8 projects in a week.
- **Resend domain verified (2026-09-11):** `notify.beardint.com` verified in Resend (DKIM + SPF) rather than the apex `beardint.com`, avoiding conflict with M365's existing mail records there. `REMINDER_FROM_EMAIL` corrected to `noreply@notify.beardint.com` in both Production and Preview. This was the actual remaining blocker on both the daily reminder and export emails ever sending for real — resolved.
- **Daily reminder made DST-safe (2026-09-11):** `vercel.json` now fires the cron at both `30 18 * * 1-5` and `30 19 * * 1-5` (18:30/19:30 UTC) instead of one fixed UTC time, so it lands at 1:30 PM America/Chicago year-round without a manual schedule change each DST transition. Added a `reminder_last_sent_date` guard refinement: the flag is only set if at least one recipient's send actually succeeds, so a total Resend outage lets the later cron entry retry rather than silently marking the day "done." Added `?dryRun=1` (still requires `CRON_SECRET`) to preview the real recipient list without sending or touching dedup state. See 5.10.
- **`api/send-export-email.js` authorization bug fixed (2026-09-11):** the endpoint checked `profiles.role === "manager"/"admin"`, but `role` is a free-text job-title field (e.g. "VDC/BIM Manager") never validated as an enum — every real manager/admin was being 403'd. Now checks `profiles.is_manager` (boolean), matching every other authorization gate in the app.
- **Excel template border artifact fixed (2026-09-11):** visually verified `buildTimesheetSheet()`'s output against the reference sample (`VDC-Timesheets-DHancock-WE 08-30-2026.xlsx`) by exporting both to PDF and comparing directly. Found and removed a stray partial-border artifact in the blank footer area below the closing double-rule (leftover "footer spacer rows" code that doesn't match the real form). Confirmed fixed in the regenerated PDF.
- **Export email tested end-to-end (2026-09-11):** validated against a Vercel preview deployment with real Supabase/Resend credentials — single-employee send, then a 3-employee combined workbook (you, Jose Barron, James Pugh) confirming correctly-labeled, non-contaminated per-employee tabs. Both the auth bug and border artifact above were found during this testing.
- **Each employee now CC'd their own timesheet on export (2026-09-11):** `api/send-export-email.js` accepts a per-employee `{employeeId, base64}` list (the same buffer already used for the Storage archive copy — byte-identical, not regenerated) and emails each employee their own single-tab workbook, having re-looked-up their real email from `profiles` server-side rather than trusting the client. Status message reports `Employee copies: N/M sent`. Tested with a real send on a single-employee week; multi-employee attachment scoping verified structurally (same buffer already confirmed correct in the 3-employee Storage archive test) rather than via a second live send, to avoid emailing Jose's/James's real addresses during testing.
- **Employee week navigation added (2026-09-21):** `EmployeeView` (`src/App.js`) previously only ever operated on the app-load week (module-level `WS`, fixed at page load), so an employee who missed a week — e.g. last pay period — had no way to go back and fill it out. Added `viewWS`/`shiftWeek()` state, mirroring `ManagerView`'s existing `reviewWS` pattern: ‹/› buttons in the sticky header shift the viewed week ±7 days (capped so employees can't navigate into future weeks), with a "This Week" jump-back button. Confirmed via `npx react-scripts build` (compiles clean) — no schema/RLS change needed, since `timesheets` is already keyed uniquely on `(employee_id, week_start)` and RLS already permits an employee to manage any of their own timesheet rows regardless of date. See 8.3.
- **Daily reminder times split by weekday (2026-09-21):** Daniel reported reminders landing at ~2:18 PM every weekday and that Friday's was supposed to go out at 10 AM. Replaced the single shared 1:30 PM target with per-weekday cron times: Mon–Thu 12:30 PM, Friday 10:00 AM. Initially built as a 4-entry DST-auto-adjusting schedule, then corrected same-day per Daniel to the simpler 2-entry schedule (one fixed UTC time per weekday group) to stay within the confirmed Hobby 2-cron-job cap. Daniel then asked whether a stale post-DST schedule could just send early/late instead of silently skipping — it could: the in-code time-of-day gate (`REMINDER_TARGETS` check) was only ever needed to arbitrate between the old *pair* of same-day cron entries, and serves no purpose with just one entry per weekday group, so it was removed. The function now sends whenever its single daily cron fires (subject to the existing same-day dedup), so a stale schedule degrades to "an hour off" instead of "didn't send." See 5.10 for the schedule and the (now purely cosmetic) manual-DST-maintenance note (next hand-edit for on-the-dot accuracy: 2026-11-01).
- **Excel export TOTAL row border fix (2026-09-22):** Daniel compared a real export side-by-side against the reference sample (`VDC-Timesheets-DHancock-WE 08-30-2026.xlsx`) and circled two missing vertical grid lines in the TOTAL row, between PROJECT #/TASK #/EXPENSE TYPE. Root cause: `buildTimesheetSheet()` (`src/timesheetTemplate.js`) merged `A{TOTAL_ROW}:C{TOTAL_ROW}` into one blank cell for the "TOTAL" label's row, which erased the column dividers that run down through every row above it; the reference keeps those three columns unmerged (and blank) in that row, with "TOTAL" sitting in column D same as before. Replaced the merge with three separate bordered cells (A/B/C) carrying the same left/right border weights used in the data rows above (A right:T, B left/right:M, C left/right:M), so the grid lines run continuously into the TOTAL row. Verified by regenerating a matching sample export, converting both it and the reference to PDF/PNG via LibreOffice, and diffing the two images — confirmed the two vertical lines now render and nothing else in the row changed. Daniel confirmed the export's blank white background (no Excel gridlines, `showGridLines: false`) should stay as-is. Updated file delivered for Daniel to apply to `src/timesheetTemplate.js` (single-file, surgical diff — no other export logic touched).
- **Supabase Data API grant rule documented (2026-09-23):** Supabase notified that from October 30, 2026, new `public` tables no longer get automatic Data API grants. Existing 8 tables are unaffected. Added 6.6 — every new table must include `authenticated` + `service_role` grants (no `anon`) in the same SQL that creates it.
- **Friday reminder moved to 9:00 AM (2026-09-23):** `vercel.json` Friday cron changed `0 15 * * 5` → `0 14 * * 5` (9:00 AM CDT) to offset the ~1 hour delivery delay Daniel observed. Mon–Thu unchanged. See 5.10.
- **Attendance tracker built, Admin tab only (2026-09-30):** New `attendance_incidents` table (5.11) + RLS policy (6.7) for manager-logged absences/tardies, distinct from the existing `pto_requests` (a request made in advance) since this is a record made after the fact by a manager. New "🚫 Attendance" tab in `AdminConsole` (8.6, `src/App.js`) between PTO History and Settings: a 90-day per-employee summary (absence/tardy/no-call counts), a log-new-incident form, and a removable chronological log. Scoped deliberately to just the Admin tab for now — no "Log Incident" shortcut button was added to Manager Review (that was the other option discussed; see 16.3). Also cleared two harmless leftovers from the repo working tree: an empty stray file named `git` and an outdated `Claude outputs/` folder holding a stale spec copy. Confirmed via `npx react-scripts build` (compiles clean). Requires the SQL migration in the delivery message to be run in the Supabase SQL editor before the tab will load data — run same day, confirmed via direct Supabase REST calls. **Follow-up fix (2026-09-30):** after the migration ran, inserts worked but the tab's summary cards and incident log stayed empty — `loadAttendance()`'s `select("*,profiles(name)")` hit Supabase's ambiguous-embedding error (`PGRST201`, HTTP 300) because `attendance_incidents` has two FKs to `profiles` (`employee_id` and `logged_by`), and the original query wasn't checking for the error, so it silently left the list empty while inserts kept succeeding underneath (5 real test rows were already sitting in the table, confirmed via a raw SQL `select *`). Fixed by naming the specific constraint — `profiles!attendance_incidents_employee_id_fkey(name)` — and added error handling so a future load failure shows as a flash message instead of silently no-op'ing. Verified directly against the live REST API (was 300/`PGRST201`, now 200) before rebuilding.
- **Attendance reporting added (2026-09-30):** Daniel asked for reporting on the Attendance tab right after the fix above went live. Added a date-range + employee filter that drives the existing summary cards (replacing the hardcoded 90-day cutoff), an Excel export (`BIS_VDC_Attendance_{from}_to_{to}.xlsx`, reusing the existing `downloadWorkbook()`/ExcelJS pattern from 8.5), and a printable per-employee summary (hidden `#attendance-print-area` + `@media print` CSS, `window.print()`) for handing off a single employee's record. Admin Console-only, no employee-facing view — see 8.6.

- **Auto-save replaced the Save Draft button (2026-10-16):** Daniel asked for auto-save instead of the manual button. `EmployeeView` now saves ~1.5 s after the last edit, on week change, on tab hide/close, and when leaving the view, with a Saving… / ✓ All changes saved / ⚠ Not saved — retrying header badge. The save path was rewritten from delete-then-insert to upsert-in-place (`writeRows()`), because auto-save runs the save dozens of times a day and a connection drop between the delete and insert would have wiped the week. Requires the two unique constraints in 6.8 — applied the same day, so the safe upsert path is active. Also fixed the Reminders panel text (still said Fri 10:00 AM; now 9:00 AM per the 2026-09-23 change). Built in a separate worktree from `origin/main` so Daniel's unpushed local `feature/pto-calendar-invites` branch was left untouched. Verified with `CI=true react-scripts build` (clean); not yet exercised live against Supabase.

- **PTO removed from the app (2026-10-16):** Daniel noted PTO is requested, approved and tracked in isolved, so the app's PTO features were double entry (and a test request he'd rejected was stuck at the top of his timesheet with no way to clear it). Removed: employee "📅 Request Time Off" button + `PTOModal`, the "My Time Off Requests" card, Manager Review's "Pending Time Off Requests" section (`handlePTO`), and Admin's "PTO History" tab (incl. the stale accrual summary). Kept: the `pto_requests` table and its data (5.7), and the Attendance tab. Going forward employees enter PTO hours on their timesheet against a PTO charge code — Daniel to get the code and add it in Admin → Projects, then assign it to each employee in Admin → Team; logging those hours also stops that day's reminder email. Daniel's unpushed local branch `feature/pto-calendar-invites` (calendar invites on PTO approval) is now moot and shouldn't be merged. Verified with `CI=true react-scripts build` (clean).

- **Time off requests restored (2026-12-15):** The 2026-10-16 removal went too far — isolved owns PTO *balances*, but Daniel uses the request feature to know ahead of time when his team needs to be out. Restored: employee "📅 Request Time Off" button + `PTOModal`; "My Time Off Requests" card (now limited to requests ending today or later, which fixes the old stuck-rejected-request problem); Manager Review "Pending Time Off Requests" with Approve/Deny (`handlePTO`), plus a new "🗓 Upcoming Time Off" list of approved requests that haven't ended; Admin "📅 Time Off Requests" tab as a request log. Not restored: the PTO accrual summary (balances stay in isolved). Verified with `CI=true react-scripts build` (clean).

- **Reminder times reset (2026-11-20):** The scheduled DST update for Nov 1 failed, so since the switch to CST reminders were arriving Mon–Thu ~12:12 PM and Fri ~8:39 AM. Per Daniel, retargeted to arrive Mon–Thu ~1:30 PM and Fri ~10:30 AM: crons now `50 18 * * 1-4` / `50 15 * * 5` (set ~40 min early for the observed delivery lag). Reminders panel text updated to match. Also noted: the repo now lives at `D:\Dev\timesheet-app` (was `D:\Projects\timesheet-app`). See 5.10.
- **Reminders made daylight-saving-proof (2026-11-20):** Added `.github/workflows/daily-reminder.yml` as the primary reminder trigger — scheduled for both CST and CDT, self-selecting by Chicago's current offset — so reminders fire Mon–Thu ~1:15 PM / Fri ~10:15 AM Central year-round with no manual DST edits. `vercel.json` crons moved ~1 hour later (`30 20 * * 1-4`, `30 17 * * 5`) as a backup that dedups to a no-op when the primary already sent. Needs repo secret `CRON_SECRET` (Daniel adds once in GitHub → Settings → Secrets and variables → Actions). Endpoint code unchanged apart from its header comment. Selection logic verified by simulating CST and CDT dates. See 5.10.
- **Demo account excluded from reminders (2026-11-24):** the first GitHub Actions dry run showed `demo@beardint.com` on the reminder list; per Daniel it's now skipped via `NO_REMINDER_EMAILS` in `api/daily-reminder.js`. Also that day: Claude Code rotated `CRON_SECRET` (new value set in Vercel Production + Preview and as the GitHub Actions secret, production redeployed) because the old value was a Vercel Sensitive var that couldn't be read back, and the workflow's first scheduled run had failed with a 401. GitHub CLI (`gh`) is now installed and signed in on Daniel's laptop, so Claude Code can push and manage the repo directly.
- **Reminder schedule fixed after GitHub delays (2026-12-02):** Daniel got the "haven't logged hours" email at 9:35 AM. Cause: the GitHub Actions schedule (2026-11-20) ran 6–20 hours late every day, and runs that slipped past midnight sent the next day's reminder at odd hours (2:56 AM Tue 12/1, 9:35 AM Wed 12/2). Fix: removed the GitHub schedule (kept as a manual test button), moved the Vercel crons back to primary at `50 18 * * 1-4` / `50 15 * * 5`, and added a Chicago-local send window to the endpoint so a late trigger can never email outside Mon–Thu 12:30–4 PM / Fri 9:30 AM–1 PM. DST-proof scheduler choice (Vercel Pro vs cron-job.org) still pending — see 5.10.
- **cron-job.org chosen as the reminder scheduler (2026-12-02):** free, timezone-aware (America/Chicago), minute-accurate. Vercel crons moved to backup (`50 19 * * 1-4`, `50 16 * * 5`). Setup: Daniel creates the free account + API key; Claude Code rotates `CRON_SECRET` (Vercel + GitHub secret + redeploy) and creates the two jobs via the cron-job.org API with the new secret in the Authorization header. See 5.10.
- **Time-off decision emails (2026-12-15):** approving or denying a request now emails the employee (`api/pto-decision-email.js`). Approved emails include their private calendar link; Deny takes an optional note. Tested against mock data (approved/denied content, pending 409, no-email skip, non-manager 403, no session 401); app build clean. See 8.4b.
- **Calendar invites replace the subscription feed (2026-12-15):** Daniel didn't want a separate subscribed calendar; approved time off should land on each person's own Outlook calendar. Removed the **📆 Calendar Link** button, `CalendarFeedModal` and `api/pto-calendar.js`, and dropped the calendar link from the approval email. Approval emails now attach an all-day Out of Office invite for the employee, and the approving manager gets a separate all-day invite marked Free so it sits in the banner at the top of the week (see 8.4b). `calendar_feed_tokens` left in place, unused (5.12). Tested against mock data (both invites built and addressed correctly, deny has no invite, self-approval sends no manager copy, pending 409, no session 401, non-manager 403); app build clean. Live-tested 2026-12-15 (Daniel, self-approval): Outlook shows it as a meeting request with Accept/Decline and puts it on the correct day as an all-day Out of Office event.
- **Approved time off on Outlook calendars (2026-12-15, superseded same day — see above):** new **📆 Calendar Link** button on the employee timesheet gives each user a private calendar-subscription link (`api/pto-calendar.js`, table `calendar_feed_tokens`). Employees see their own approved time off; managers see their own plus the team's. Replaces the moot `feature/pto-calendar-invites` branch idea with a subscribe-once feed. Requires the 6.9 SQL to be run in Supabase. Feed verified against mock data (manager vs employee scoping, pending excluded, bad and unknown tokens 404); app build clean (`CI=true react-scripts build`). See 5.12, 6.9, 8.4a.

- **Company holidays (2026-12-15):** new Admin → **🎉 Holidays** tab (8.6) with a yearly holiday list (`company_holidays`, 5.13) and a **Paid holidays** checkbox per employee in Admin → Team (`employee_pay_settings`, 5.14 — manager-only, kept out of `profiles`). On a holiday: the employee timesheet shows a "🎉 Company Holiday: <name>" badge on that day; paid-holiday employees get 8 REG hrs auto-filled on the Holiday code (only while the week is editable, only if the day has no Holiday hours yet, saved by auto-save), so the export shows the 10-11-6035 / HOL row with 8 under that date and the Project Description left blank to match payroll's form; unpaid employees get no hours; nobody gets the daily reminder (`api/daily-reminder.js` returns `skipped: "company holiday"`, dry run reports `companyHoliday`). Outlook invites for all employees via `api/holiday-invites.js` (all-day, Out of Office, `BIS Holiday - <name>`; resend updates, remove cancels). Daniel chose auto-fill knowing each employee can tell their own paid status from it. Requires the 6.10 SQL. Tested against mock data (invites to everyone but demo, request/cancel content, `invites_sent_at` set on send only, 400/401/403/404, reminder holiday lookup); app build clean. The app keeps working if the SQL hasn't run yet (holiday queries just return nothing).

- **Export downloads made optional (2026-12-18):** "Export & Email Timesheets" no longer downloads `BIS_VDC_Timesheets_*` / `BIS_VDC_DailyReports_*` to the browser unless **Also download … on Export** is ticked in Admin → Settings (`app_settings.download_on_export`, off by default). Emails and Storage archiving are unchanged. Daniel now files the emailed copies with a Power Automate cloud flow ("BIS VDC – File Timesheet Exports": new email from `noreply@notify.beardint.com` → each attachment by name prefix → OneDrive `_Private/People/Timesheets/Submitted`, `…/Daily Reports/<year>`, `…/Timesheets/Daniel Hancock`). App build clean.

- **Employee copy file name fixed (2026-12-19):** the single-tab timesheet emailed to each employee on export was named `BIS_VDC_Timesheet_<weekEnd>.xlsx` (no employee number), unlike the Storage archive copy. `api/send-export-email.js` now names it `BIS_VDC_Timesheet_<emp_no>_<weekEnd>.xlsx` (falls back to the profile id if no emp_no), matching Storage and Daniel's Power Automate filing rule (`BIS_VDC_Timesheet_HAN4127_`).

- **Holiday daily reports (2026-12-21):** `loadTimesheet()` fills an empty daily report on each company holiday with `Company Holiday – <name>` (location cleared) for all employees, paid or not, while the week is editable; auto-save stores it. Never overwrites existing report text. Holidays page text updated.

### 16.2 Known Outstanding
- **Multi-employee CC path not live-tested end-to-end** — the single-employee CC send was verified live; the multi-employee case rests on the structural guarantee that the CC'd buffer is identical to the already-verified Storage-archive buffer, not a second live send to real employee addresses (deliberately avoided during testing). Worth a real check next time multiple employees' exports are run for real.
- **Confirmed on Vercel Hobby plan (2026-09-11)** — 2 cron jobs max, once-daily each. As of 2026-11-20 those two crons are only the backup; the primary reminder trigger is the GitHub Actions workflow (5.10), which handles DST automatically.

### 16.3 Wishlist / Not Started

- Mobile layout optimization
- "🚫 Log Incident" shortcut button on employee cards in Manager Review, for logging an attendance incident the moment it happens rather than through the Admin Console — deferred when the Attendance tab was built (2026-09-30); Admin Console tab is the source of truth in the meantime
- Surfacing archived Storage record links back in the UI (e.g. a "view record" link on the employee card) — not built, archiving is currently write-only
- Phase 3 items from Section 12.0 (demo/read-only mode, date-range export, etc.)

---

## 17.0 Continuing Development with Claude Code

Claude Code sessions (terminal, desktop, or the "Open Claude Code" button in claude.ai) do **not** inherit history from claude.ai chat conversations — each is a fresh session with no transcript carried over. This spec file is the persistent bridge between sessions.

**To resume work in Claude Code:**

1. Open Claude Code in the `timesheet-app` repo directory (via terminal `claude`, the desktop Code tab, or the "Open Claude Code" button).
2. First message: *"Read BIS_Timesheet_Platform_Spec.md at the repo root for full project context, then let's continue."*
3. Claude Code reads the file directly from disk and reconstructs schema, component structure, known issues, and current status from Sections 1–16 above.

**Keeping this file current:** After any significant session (new feature, bug fix, schema change), ask whichever Claude you're working with to append updates to Sections 16.1–16.3 and bump the Version/Date in the header, then commit the change alongside the code change.

---

*END OF DOCUMENT*
