# UNVI 2K26 — The Memory Club 💗

A memory, registration and keepsake experience for UNVI 2K26 across four campuses.

## Current features

- Responsive student and faculty/staff experiences with distinct visual themes
- Four illustrated campus choices, cohort-specific journeys and a review step
- Copyable sequential UNVI participant ID and downloadable certificate
- Offline demo preview that is clearly marked and never presented as a saved registration
- Optional Instagram and private participant portrait uploads
- Required participation agreement stored with a timestamp, separate from optional photo, group-photo, social attribution and directory permissions
- Private participant portrait storage; gallery and group uploads do not have a cumulative per-participant quota
- Public community photo/video submissions without registration, using the floating + Add memory action in the gallery
- Repeat community upload batches (up to 10 files per batch), 50 MB photo / 200 MB video per-file safety caps, private storage and approval moderation
- Moderated galleries, likes, reports, group-photo approvals and staff appreciation wall
- Role-gated administration for registrations, consent history, photo moderation, reports and deletion requests
- Contact-free participant registration; no phone number or guardian identity collection

## Technology

- Vite, vanilla JavaScript and CSS
- Neon Postgres, Managed Better Auth, Neon Data API and private S3-compatible Object Storage
- Vercel Node.js API routes for server-side operations

## Run locally

Install Node.js 22 or newer.

```bash
npm install
cp .env.example .env
```

Set `VITE_NEON_URL` to the HTTPS Neon base URL (database host + database name, without a username, password or query parameters).

Server-only environment variables are required for API routes:

- `DATABASE_URL`: Neon pooled PostgreSQL connection string
- `NEON_AUTH_JWKS_URL`: the JWKS URL from Neon Auth
- `AWS_ENDPOINT_URL_S3`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_REGION`: a scoped Neon Object Storage credential for the `memory-media` bucket

Never put database passwords or Object Storage credentials in `VITE_*` variables or browser code.

Start the development server:

```bash
npm run dev
```

## Neon setup

The production Neon project is named `my-neon-project` (AWS us-east-2). It has a private `memory-media` bucket, Neon Auth, the Neon Data API and the UNVI database schema.

The SQL schema includes participant IDs, consent history, storage quotas, upload intents, media moderation, group-photo approvals, staff messages, reports and likes. The `next_registration_code()` database function issues IDs in the `UNVI-260001` format.

The original `supabase/migrations/` directory is retained as schema history only. The live application backend is implemented in the Vercel `api/` routes and talks directly to Neon.

The initial administrator is provisioned in Neon Auth and assigned the `super_admin` role. Public account creation is disabled. Admin access uses an email one-time code.

## Deploy to Vercel

Set the following variables in the Vercel project:

**Public (Production and Preview):**
- `VITE_NEON_URL`

**Server-only (Production and Preview, using branch-specific values for preview branches):**
- `DATABASE_URL`
- `NEON_AUTH_JWKS_URL`
- `AWS_ENDPOINT_URL_S3`
- `AWS_ACCESS_KEY_ID`
- `AWS_SECRET_ACCESS_KEY`
- `AWS_REGION`

Deploy the `main` branch only after the Neon-backed branch has passed build and end-to-end checks. Participant records are created server-side; media uploads use short-lived presigned URLs and are finalized by server routes after object verification.

## Privacy and security

- Participant codes are identifiers, not passwords; a separate random manage token is stored only as a SHA-256 hash.
- Contact numbers and guardian identity details are not collected.
- Under-18 participation uses a permission attestation without collecting guardian identity.
- Media stays in a private bucket until moderated. Public views use short-lived signed download URLs.
- Admin endpoints verify Neon Auth JWTs and check the application role on every request.


## Cloudflare Pages deployment

This branch is deployed from the GitHub repository using Cloudflare Pages. Build command: `npm run build`. Output directory: `dist`. Production branch: `design/gallery-groups-cleanup`. The public browser configuration is supplied through Cloudflare Pages build environment variables; server-side API credentials remain on the existing Vercel API.
