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

echo "Applying pending migrations in numeric order..."
supabase db push --linked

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
    --project-ref "${SUPABASE_PROJECT_REF}" \
    --no-verify-jwt
done

echo "UNVI 2K26 Supabase migration and function deployment completed."
