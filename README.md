# SAWA 2K26 — The Memory Club 💗

A memory and registration experience for SAWA 2K26.

## Current features

- Baby-pink responsive landing page
- Student and staff entry journeys
- Four campus selection
- Student category and stream selection
- Conditional cohort options
- Optional contact and Instagram fields
- Optional photo preview
- Separate optional consent choices
- Random memory identity card
- Local demo registration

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
6. Run the SQL migration in the Supabase SQL Editor.

Do not expose the service-role key in frontend code.

The current registration form intentionally does not submit
personal information to Supabase. A secure registration
Edge Function must be implemented before enabling real
registration.

## Important before launch

The current version is a frontend demo, not a production
registration platform.

Still required:

- Secure server-side registration
- Participant ID generation
- Private photo uploads
- Photo moderation
- Group-photo invitations and approvals
- Secure staff and student directories
- Admin authentication and permissions
- Dean photo mosaic generation
- Data deletion workflow
- Privacy and consent review

Never collect real participant information until the secure
backend, storage permissions, and privacy controls are ready.
