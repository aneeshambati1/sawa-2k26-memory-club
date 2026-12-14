#!/usr/bin/env bash
set -euo pipefail

if ! command -v supabase >/dev/null 2>&1; then
  echo "Supabase CLI is required. Install it from https://supabase.com/docs/guides/cli." >&2
  exit 1
fi

: "${SUPABASE_PROJECT_REF:?Set SUPABASE_PROJECT_REF to the target Supabase project reference.}"
if [[ ! "${SUPABASE_PROJECT_REF}" =~ ^[a-z0-9]{20}$ ]]; then
  echo "SUPABASE_PROJECT_REF should be the 20-character project ref shown in Supabase project settings." >&2
  exit 1
fi

echo "Linking Supabase project: ${SUPABASE_PROJECT_REF}"
if [[ -n "${SUPABASE_DB_PASSWORD:-}" ]]; then
  supabase link --project-ref "${SUPABASE_PROJECT_REF}" --password "${SUPABASE_DB_PASSWORD}"
else
  supabase link --project-ref "${SUPABASE_PROJECT_REF}"
fi

echo "Checking remote migration history..."
supabase migration list --remote="${SUPABASE_PROJECT_REF}"

echo "Previewing pending migrations (no database changes)..."
supabase db push --dry-run --remote="${SUPABASE_PROJECT_REF}"

if [[ ! -t 0 ]]; then
  echo "Refusing to apply migrations without an interactive terminal." >&2
  echo "Use the guarded GitHub Actions workflow for CI deployments." >&2
  exit 1
fi

read -r -p "Type APPLY to apply pending migrations and deploy the seven UNVI functions to ${SUPABASE_PROJECT_REF}: " confirmation
if [[ "${confirmation}" != "APPLY" ]]; then
  echo "Deployment cancelled. No remote changes were made."
  exit 0
fi

echo "Applying pending migrations..."
supabase db push --remote="${SUPABASE_PROJECT_REF}" --yes

functions=(
  admin
  group-photos
  manage-participant
  public-gallery
  register-participant
  staff-wall
  upload-photo
)

for function_name in "${functions[@]}"; do
  echo "Deploying ${function_name}..."
  supabase functions deploy "${function_name}" \
    --remote="${SUPABASE_PROJECT_REF}" \
    --no-verify-jwt \
    --yes
done

echo "UNVI 2K26 Supabase migration and function deployment completed."
