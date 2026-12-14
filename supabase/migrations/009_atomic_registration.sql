-- SAWA 2K26 — one atomic, server-only participant registration operation.
-- Requires migrations 001–008, including the sequential registration sequence.
begin;

create or replace function public.register_participant_atomic(
  p_participant jsonb,
  p_consent_events jsonb default '[]'::jsonb
)
returns table (
  participant_id uuid,
  participant_code text
)
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_id uuid;
  v_code text;
begin
  if p_participant is null or jsonb_typeof(p_participant) <> 'object' then
    raise exception 'Invalid participant payload';
  end if;

  v_code := 'SAWA-' || nextval('public.registration_number_seq')::text;

  insert into public.participants (
    participant_code,
    participant_type,
    full_name,
    campus,
    level,
    stream,
    cohort,
    role,
    department,
    instagram,
    consent_gallery,
    consent_directory,
    consent_common_gallery,
    consent_group,
    consent_social,
    consent_gallery_at,
    consent_directory_at,
    consent_common_gallery_at,
    consent_group_at,
    consent_social_at,
    identity_title,
    identity_message,
    manage_token_hash,
    under_18,
    minor_permission_confirmed,
    status
  )
  values (
    v_code,
    (p_participant ->> 'participant_type')::public.participant_type,
    p_participant ->> 'full_name',
    p_participant ->> 'campus',
    nullif(p_participant ->> 'level', ''),
    nullif(p_participant ->> 'stream', ''),
    nullif(p_participant ->> 'cohort', ''),
    nullif(p_participant ->> 'role', ''),
    nullif(p_participant ->> 'department', ''),
    nullif(p_participant ->> 'instagram', ''),
    coalesce((p_participant ->> 'consent_gallery')::boolean, false),
    coalesce((p_participant ->> 'consent_directory')::boolean, false),
    coalesce((p_participant ->> 'consent_common_gallery')::boolean, false),
    coalesce((p_participant ->> 'consent_group')::boolean, false),
    coalesce((p_participant ->> 'consent_social')::boolean, false),
    nullif(p_participant ->> 'consent_gallery_at', '')::timestamptz,
    nullif(p_participant ->> 'consent_directory_at', '')::timestamptz,
    nullif(p_participant ->> 'consent_common_gallery_at', '')::timestamptz,
    nullif(p_participant ->> 'consent_group_at', '')::timestamptz,
    nullif(p_participant ->> 'consent_social_at', '')::timestamptz,
    nullif(p_participant ->> 'identity_title', ''),
    nullif(p_participant ->> 'identity_message', ''),
    p_participant ->> 'manage_token_hash',
    coalesce((p_participant ->> 'under_18')::boolean, false),
    coalesce((p_participant ->> 'minor_permission_confirmed')::boolean, false),
    'active'
  )
  returning id into v_id;

  if p_consent_events is not null and jsonb_typeof(p_consent_events) = 'array'
     and jsonb_array_length(p_consent_events) > 0 then
    insert into public.consent_events (participant_id, consent_type, granted)
    select
      v_id,
      item.value ->> 'consent_type',
      coalesce((item.value ->> 'granted')::boolean, false)
    from jsonb_array_elements(p_consent_events) as item(value);
  end if;

  return query select v_id, v_code;
end;
$$;

revoke all on function public.register_participant_atomic(jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.register_participant_atomic(jsonb, jsonb)
  to service_role;

commit;
