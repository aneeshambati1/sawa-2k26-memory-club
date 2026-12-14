# UNVI 2K26 — The Memory Club 💗

A memory, registration and keepsake experience for UNVI 2K26 across four campuses.

## Current features

- Responsive student and faculty/staff experiences with distinct visual themes
- Four illustrated campus choices
- Student categories, streams and conditional cohort options
- Guided registration journey with review and a participant result panel
- Copyable participant ID and downloadable UNVI certificate
- Offline demo preview that is clearly marked and never presented as a saved registration
- Optional Instagram and private photo upload
- Separate, opt-in photo and directory permissions
- Server-issued participant IDs and digital memory identity cards
- Moderated galleries, staff appreciation wall and group-photo approvals
- Role-gated administration for registration, consent history, photo moderation, reports and deletion requests

## Technology

- Vite
- Vanilla JavaScript and CSS
- Supabase PostgreSQL, Storage and Edge Functions
- Vercel deployment

## Run locally

Install Node.js first.

Clone the repository:

    git clone YOUR_REPOSITORY_URL unvi-2k26-memory-club

Enter the project folder:

    cd unvi-2k26-memory-club

Install dependencies:

    npm install

Create a local environment file:

    cp .env.example .env

Set the public Supabase values in `.env`:

    VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
    VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_PUBLISHABLE_OR_ANON_KEY

Start the development server:

    npm run dev

Open the local address printed in the terminal.

## Build

    npm run build

## Supabase setup

1. Create or select the intended Supabase project.
2. Set the project URL and publishable/anon key in the frontend environment.
3. Apply all SQL migrations in `supabase/migrations/` in numeric order, through migration 009. The deployment script runs `supabase db push` before deploying the functions.
4. Deploy the Edge Functions in `supabase/functions/`.
5. Run `npm run deploy:supabase` with `SUPABASE_PROJECT_REF` and a Supabase CLI access token configured.
6. Confirm the `memory-media` bucket exists and is private.
7. Keep the Supabase service-role key exclusively in Supabase Edge Function secrets (never in frontend variables).

Never put the service-role key in Vite variables, the browser bundle, GitHub source, or Vercel public environment variables.

## UNVI participant IDs

New registrations receive sequential IDs in the `UNVI-260001` format. Existing `SAWA-` participant IDs remain valid during the brand transition so previously issued memory passes, saved group links and existing registrations keep working. Do not rewrite existing participant codes manually.

The secret manage-token prefix remains an internal compatibility detail; it is not the public fest name and must not be shown as a participant ID.

## Privacy and launch requirements

Student and staff registrations are sent to the server-side `register-participant` Edge Function. The forms do not collect phone numbers or guardian contact details. For participants under 18, the student confirms that the permission required to participate has been arranged; no guardian identity is collected.

Before opening real registration:

- Confirm migrations 006–009 have been applied successfully, after the earlier core migrations.
- Deploy all Edge Functions from the same source branch.
- Configure `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in Vercel for Preview and Production as appropriate.
- Keep `SUPABASE_SERVICE_ROLE_KEY` exclusively in Supabase Edge Function secrets.
- Test student registration, staff registration, private pass recovery, portrait upload, group-photo invitations, galleries, staff appreciation, admin permissions, consent changes and deletion requests.
- Confirm that photos remain in the private `memory-media` bucket and public URLs are signed only where appropriate.

A local demo preview is not a real registration. The generated demo ID cannot sign in and does not create a Supabase row.
