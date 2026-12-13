# SAWA 2K26 — The Memory Club 💗

A memory and registration experience for SAWA 2K26.

## Current features

- Responsive student and faculty/staff experiences with distinct visual themes
- Four illustrated, interactive campus choices
- Student categories, streams and conditional cohort options
- Guided registration journey with paper-plane progress navigation and review
- Optional Instagram and private photo upload
- Separate, opt-in photo and directory permissions
- Server-issued participant ID and digital memory identity card
- Moderated galleries, staff appreciation wall and group-photo approvals

## Technology

- Vite
- Vanilla JavaScript
- CSS
- Supabase foundation

## Run locally

Install Node.js first.

Clone the repository:

    git clone YOUR_REPOSITORY_URL

Enter the project folder:

    cd sawa-2k26-memory-club

Install dependencies:

    npm install

Start the development server:

    npm run dev

Open the local address printed in the terminal.

## Build

    npm run build

## Supabase setup

1. Create a Supabase project.
2. Open Project Settings → API.
3. Copy the project URL and anon/public key.
4. Create a local `.env` file based on `.env.example`.
5. Add the two values to `.env`.
6. Apply the SQL files in `supabase/migrations/` in numeric order.
7. Deploy the Supabase Edge Functions from `supabase/functions/`.

Do not expose the service-role key in frontend code.

Student and staff registrations are sent to the server-side
`register-participant` Edge Function. The forms do not collect
phone numbers or guardian contact details. For participants under
18, the student confirms that the permission required to participate
has been arranged; no guardian identity is collected.

## Important before launch

Before accepting real registrations, confirm that all migrations
through `007_remove_contact_data.sql` and the Edge Functions are
deployed to your Supabase project. Applying migration 007 removes
stored phone numbers and guardian identity columns. Configure the
Vite public URL and anon key in your deployment environment, and
keep the service-role key exclusively in Supabase secrets.

Review the privacy notice and applicable permission requirements
for minors before opening registration. Do not collect or publish
participant contact details.
