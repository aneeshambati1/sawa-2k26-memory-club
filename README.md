# UNVI 2K26 — The Memory Club

A registration, memory-card and photo-album experience for four UNVI 2K26 campuses.

## The simplest way to understand the app

There are only three moving parts:

1. **Website + API — Vercel.** The Vite frontend and the `/api` routes are deployed together. The API handles registrations, private sessions, uploads, moderation, and administrator actions.
2. **Records — Neon Postgres.** Participant profiles, consent choices, media records, group-photo approvals, likes, reports and administrator roles live here.
3. **Files — private Neon Object Storage.** Photos and videos are private objects. The website receives short-lived signed URLs after an action is allowed.

Cloudflare may be used for DNS or CDN services, but it is not a second application backend. The current Cloudflare Pages project has no Pages Functions, so its `pages.dev` address does not provide the app's same-origin `/api` routes. Use the Vercel deployment for the complete website. The old `workers.dev` Worker is separate and is not the source of truth for this app.

## Participant experience

- Students and faculty/staff use separate, guided registration journeys with the same step-by-step interaction pattern.
- Each registration receives a server-issued participant ID and a downloadable keepsake.
- Participant ID is an identifier, not a password. A separate private recovery credential protects account changes and recovery.
- Photos and videos remain private until the applicable review and consent rules allow them to appear.
- Group-photo tags require the tagged participant's approval.
- Public community uploads do not require registration, but still remain private until approved.
- No phone number or guardian identity is collected. The under-18 permission attestation remains.

## Back-office quick guide

The administrator menu is grouped by the job being done:

| Area | Use it for |
|---|---|
| **Start** | Overview — check registrations, staff, media awaiting review and open reports. |
| **People** | Registrations and staff appreciation notes. |
| **Media** | Review photos/videos, see published media, manage group photos and handle reports. |
| **Operations** | Deletion requests, publishing, storage and upload limits. |
| **System** | Administrator team and audit history (restricted to super administrators). |

Most days, start at **Overview**, then open **Media → Photo desk** to review pending submissions. Approving a media item is what makes it eligible for the public gallery. Pending items are intentionally private.

### When a gallery looks empty

1. Check **Media → Photo desk** for items awaiting approval.
2. Check **Media → Published** for approved items.
3. If there is no media record, the upload was not finalized. Ask the participant to upload again from My Memories or use the public **+ Add memory** form.
4. If the media record exists but the stored object is missing, investigate the upload/storage configuration rather than changing the gallery layout.

Do not make the object-storage bucket public as a shortcut. The app relies on private storage and short-lived signed URLs.

## Run locally

Use Node.js 22.x (the same major version used by CI and Vercel).

```bash
npm install
cp .env.example .env
npm run dev
```

Set `VITE_NEON_URL` to the HTTPS Neon base URL (database host and database name, without a username, password or query parameters).

Server-only environment variables are required for API routes:

- `DATABASE_URL` — Neon pooled PostgreSQL connection string
- `NEON_AUTH_JWKS_URL` — Neon Auth JWKS URL
- `AWS_ENDPOINT_URL_S3`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_REGION` — scoped Neon Object Storage credentials for the private media bucket
- `NEON_STORAGE_BUCKET` — private bucket name (`memory-media` locally/production; `memory-media-preview` in the shared Preview environment)

Run `npm run build` to create the production frontend bundle.

**Never put database passwords or Object Storage credentials in `VITE_*` variables or browser code.**

## Deploy

Deploy the full application through the connected Vercel project. Configure the public `VITE_NEON_URL` and the server-only variables above separately for Production and Preview. The current Vercel Preview environment uses a shared, isolated Neon test branch and private `memory-media-preview` bucket; preview deployments therefore share test data with one another, but never with Production. If a preview needs isolated test data, give that branch its own Neon database branch, Object Storage endpoint, bucket, and branch-scoped environment variables.

Do not switch the public address to a static Cloudflare Pages deployment unless its `/api` routes are deliberately connected to the same backend or Pages Functions have been added and verified.

## Database and privacy notes

- The live schema is in Neon. The `supabase/migrations/` folder is retained as historical schema/migration material; it is not the deployed request handler.
- The Neon database function `next_registration_code()` issues sequential `UNVI-260001`-style IDs.
- Participant manage credentials are stored as SHA-256 hashes.
- Admin access uses invited Neon Auth accounts and an email one-time code; public admin signup is disabled.
- API routes verify participant credentials or administrator JWTs and check the relevant role/consent on every protected action.
- Media is stored privately and only served through short-lived signed URLs.
