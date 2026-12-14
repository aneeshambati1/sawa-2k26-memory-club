# SAWA 2K26 — The Memory Club

**Four campuses. A thousand stories. Zero chance we're forgetting this.**

SAWA 2K26 is a student and faculty/staff memory experience for Benz Circle, HT Line, Novotel and Edupugallu. Student and faculty journeys have separate visual identities and registration details.

## Included in this branch

- Student and faculty/staff registration journeys.
- Four selectable campus cards.
- Junior, Senior and Long Term student categories and cohorts.
- A live review summary before submission.
- A server-issued participant ID with a copy control after a successful save.
- A downloadable membership keepsake for students and an appreciation keepsake for faculty/staff. These are **not academic certificates**.
- Optional portrait upload and moderation workflow.
- Separate permissions for fest galleries, Common Gallery, group-photo linking, social attribution and directory visibility.
- My Memories account controls, consent updates and deletion requests.
- Staff appreciation wall using opaque public directory references.
- Role-gated admin area, moderation, reports, storage overview, exports and audit actions.
- Supabase Edge Functions and database migrations.
- Automated GitHub Actions checks for the Vite build and all Edge Functions.

Participant phone numbers and guardian names/contact details are not collected. For a participant under 18, the form keeps only a permission attestation where required.

## Current implementation status

This implementation is being rebuilt on the `sawa-2k26-rebuild` branch. The main branch has not been replaced or merged.

The latest automated checks pass:
- Production frontend build.
- Type-checking of all seven Supabase Edge Functions.

A green build/deployment does **not** prove that Supabase is connected or that real registrations have been tested. The database migrations and Edge Functions must be deployed to the intended Supabase project, and its public URL/key must be configured in Vercel, before real data can be saved. Do not collect real participant details until the live integration has been tested end to end.

## Technology

- Vite
- Vanilla JavaScript and CSS
- Supabase database, Auth, Storage and Edge Functions
- GitHub Actions for build and type checks
- Vercel for the web deployment

## Environment variables

Set these in **Vercel → Project → Settings → Environment Variables** for the Preview and Production environments:

| Variable | Purpose |
| --- | --- |
| `VITE_SUPABASE_URL` | Public URL of the Supabase project |
| `VITE_SUPABASE_ANON_KEY` | Supabase publishable/anon key used by the browser |

For local development, put the same two values in a root `.env` file based on `.env.example`.

**Never put the Supabase service-role key in a `VITE_*` variable, frontend source, or browser-visible configuration.** Server-only keys belong in Supabase Edge Function secrets.

## Database migration order

Apply the SQL migrations to the intended Supabase project in this exact order:

1. `supabase/migrations/001_initial_schema.sql`
2. `supabase/migrations/002_registration_rate_limit.sql`
3. `supabase/migrations/003_memory_club_core.sql`
4. `supabase/migrations/004_admin_and_policies.sql`
5. `supabase/migrations/005_media_ownership_and_action_limits.sql`
6. `supabase/migrations/006_staff_directory_privacy.sql`
7. `supabase/migrations/007_remove_contact_data.sql`
8. `supabase/migrations/008_completion_core.sql`
9. `supabase/migrations/009_atomic_registration.sql`
10. `supabase/migrations/010_registration_sequence_sync.sql`

These migrations change the database schema. Do not run them against a project containing production participant data without first taking a backup and reviewing the impact. Migration 007 removes stored phone and guardian identity columns; it preserves the under-18 permission flag without carrying guardian contact details forward.

## Deploying server functions

Deploy all seven functions from `supabase/functions/` to the same Supabase project:

- `register-participant`
- `manage-participant`
- `upload-photo`
- `public-gallery`
- `group-photos`
- `staff-wall`
- `admin`

The functions use the Supabase server-side service-role key from the Edge Function environment. Keep that key out of Vercel frontend variables and all browser code.

## First administrator setup

There is no public administrator sign-up. First create or invite the intended administrator as a user in **Supabase → Authentication → Users**. Then use the Supabase SQL Editor as the project owner to grant the first Super Admin role to that exact Auth user:

```sql
insert into public.admin_roles (user_id, role)
values ('REPLACE_WITH_THE_AUTH_USER_UUID', 'super_admin')
on conflict (user_id)
do update set role = excluded.role;
```

Replace the placeholder with the UUID from that Auth user record. Never grant the Super Admin role to an account that is not controlled by the event organisers.

Other staff accounts should be invited through Supabase Auth and assigned the minimum required role from the authenticated admin area.

## Local development

Requires Node.js 22 or a compatible current LTS release.

```bash
npm ci
npm run dev
```

Create the production bundle:

```bash
npm run build
```

The browser experience is in `src/main.js`; the role-gated back-office UI is in `src/admin.js`. Supabase server functions and ordered migrations are under `supabase/`.

## Brand asset still required

The official institution/Unacademy symbol must be supplied by the organisers. Do not replace it with a recreated or AI-generated logo. Until the official SVG is added at the agreed asset path, the interface uses the SAWA text brand mark.
