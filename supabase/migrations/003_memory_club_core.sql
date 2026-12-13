-- ============================================================
-- SAWA 2K26 — THE MEMORY CLUB
-- Migration 003: Core feature schema
-- Run AFTER 001_initial_schema.sql and 002_registration_rate_limit.sql
-- Adds: separate Common Gallery consent, consent timestamps,
--       server identity, manage-token hash, guardian consent,
--       media purposes/tags, group approvals, deletion requests,
--       staff appreciation messages, admin roles, private storage,
--       public stats, tuned rate limiting.
-- ============================================================

begin;

-- ---------- 1. PARTICIPANTS: new columns ----------
alter table public.participants
  add column if not exists consent_common_gallery boolean not null default false,
  add column if not exists consent_gallery_at timestamptz,
  add column if not exists consent_contact_at timestamptz,
  add column if not exists consent_directory_at timestamptz,
  add column if not exists consent_common_gallery_at timestamptz,
  add column if not exists identity_title text,
  add column if not exists identity_message text,
  add column if not exists manage_token_hash text,
  add column if not exists under_18 boolean not null default false,
  add column if not exists guardian_name text,
  add column if not exists guardian_phone text,
  add column if not exists guardian_consent boolean not null default false,
  add column if not exists status text not null default 'active',
  add column if not exists deletion_requested_at timestamptz,
  add column if not exists updated_at timestamptz not null default now();

do $$ begin
  alter table public.participants
    add constraint participants_status_check
    check (status in ('active', 'deletion_requested', 'deleted'));
exception when duplicate_object then null; end $$;

-- A student who is under 18 must have guardian consent recorded.
do $$ begin
  alter table public.participants
    add constraint participants_minor_guardian_check
    check (
      participant_type <> 'Student'
      or under_18 = false
      or (guardian_consent = true and guardian_name is not null)
    );
exception when duplicate_object then null; end $$;

-- Common Gallery opt-in requires an Instagram username to be meaningful.
do $$ begin
  alter table public.participants
    add constraint participants_common_gallery_instagram_check
    check (consent_common_gallery = false or instagram is not null);
exception when duplicate_object then null; end $$;

-- updated_at maintenance
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists participants_set_updated_at on public.participants;
create trigger participants_set_updated_at
  before update on public.participants
  for each row execute function public.set_updated_at();

-- ---------- 2. MEDIA: purposes, tags, moderation detail ----------
alter table public.media
  add column if not exists purpose text not null default 'portrait',
  add column if not exists bucket text not null default 'memory-media',
  add column if not exists campus text,
  add column if not exists cohort text,
  add column if not exists caption text,
  add column if not exists reviewed_by uuid,
  add column if not exists reviewed_at timestamptz,
  add column if not exists rejection_reason text;

do $$ begin
  alter table public.media
    add constraint media_purpose_check
    check (purpose in (
      'portrait', 'group', 'fest_photo', 'fest_video',
      'staff_portrait', 'staff_team'
    ));
exception when duplicate_object then null; end $$;

-- ---------- 3. GROUP PHOTOS: invitation metadata ----------
-- No arbitrary group-size limit: any number of participants may be
-- linked to one media row, each with their own approval.
alter table public.group_photo_members
  add column if not exists invited_by uuid
    references public.participants(id) on delete set null,
  add column if not exists approved_at timestamptz;

-- ---------- 4. NEW TABLES ----------

-- Immutable consent history (granted AND withdrawn events).
create table if not exists public.consent_events (
  id uuid primary key default gen_random_uuid(),
  participant_id uuid not null
    references public.participants(id) on delete cascade,
  consent_type text not null,
  granted boolean not null,
  created_at timestamptz not null default now(),
  constraint consent_events_type_check
    check (consent_type in
      ('gallery', 'contact', 'directory', 'common_gallery', 'guardian'))
);

-- Right-to-erasure workflow.
create table if not exists public.deletion_requests (
  id uuid primary key default gen_random_uuid(),
  participant_id uuid not null
    references public.participants(id) on delete cascade,
  reason text,
  status text not null default 'pending',
  requested_at timestamptz not null default now(),
  processed_at timestamptz,
  processed_by uuid,
  notes text,
  constraint deletion_requests_status_check
    check (status in ('pending', 'processing', 'completed', 'cancelled'))
);

-- Moderated appreciation messages for the staff wall.
create table if not exists public.staff_messages (
  id uuid primary key default gen_random_uuid(),
  staff_participant_id uuid not null
    references public.participants(id) on delete cascade,
  author_name text not null,
  message text not null,
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  reviewed_by uuid,
  reviewed_at timestamptz,
  constraint staff_messages_status_check
    check (status in ('pending', 'approved', 'rejected')),
  constraint staff_messages_author_len
    check (char_length(author_name) between 1 and 80),
  constraint staff_messages_message_len
    check (char_length(message) between 1 and 500)
);

-- Admin roles. No public signup: rows are inserted only by a
-- super admin (or by you, once, via the SQL editor).
create table if not exists public.admin_roles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null,
  created_at timestamptz not null default now(),
  created_by uuid,
  constraint admin_roles_role_check
    check (role in (
      'super_admin', 'registration_admin', 'photo_moderator',
      'staff_coordinator', 'gallery_manager'
    ))
);

alter table public.consent_events enable row level security;
alter table public.deletion_requests enable row level security;
alter table public.staff_messages enable row level security;
alter table public.admin_roles enable row level security;

-- ---------- 5. INDEXES ----------
create unique index if not exists participants_manage_token_hash_idx
  on public.participants(manage_token_hash)
  where manage_token_hash is not null;

create index if not exists participants_common_gallery_idx
  on public.participants(campus)
  where consent_common_gallery = true and status = 'active';

create index if not exists media_moderation_idx
  on public.media(moderation_status);

create index if not exists media_purpose_idx
  on public.media(purpose);

create index if not exists consent_events_participant_idx
  on public.consent_events(participant_id);

create index if not exists deletion_requests_status_idx
  on public.deletion_requests(status);

create index if not exists staff_messages_staff_idx
  on public.staff_messages(staff_participant_id, status);

-- ---------- 6. PRIVATE STORAGE ----------
-- One private bucket for ALL media. No storage.objects policies are
-- created: anon/authenticated get nothing. Only server-side Edge
-- Functions (service role) read/write files, and they hand out
-- short-lived signed URLs for approved content.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'memory-media',
  'memory-media',
  false,
  52428800,
  array['image/jpeg', 'image/png', 'image/webp', 'video/mp4']
)
on conflict (id) do nothing;

-- ---------- 7. PUBLIC STATS (aggregate only, no personal data) ----------
create or replace function public.get_public_stats()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with active as (
    select participant_type, campus
    from public.participants
    where status = 'active'
  ),
  per_campus as (
    select campus, count(*) as n from active group by campus
  )
  select jsonb_build_object(
    'students', (select count(*) from active where participant_type = 'Student'),
    'staff',    (select count(*) from active where participant_type = 'Staff'),
    'total',    (select count(*) from active),
    'campuses', coalesce(
      (select jsonb_object_agg(campus, n) from per_campus), '{}'::jsonb
    )
  );
$$;

revoke all on function public.get_public_stats() from public, anon, authenticated;
grant execute on function public.get_public_stats() to anon, authenticated;

-- ---------- 8. RATE LIMIT: tuned for shared campus WiFi ----------
-- 40/hour/IP instead of 5 (one campus NAT IP serves many students).
-- Abuse is additionally deterred by a honeypot + form-time check
-- enforced in the Edge Function.
create or replace function public.allow_registration_attempt(
  p_rate_key text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  current_count integer;
begin
  insert into public.registration_rate_limits (
    rate_key, window_started_at, request_count
  )
  values (p_rate_key, now(), 1)
  on conflict (rate_key)
  do update set
    request_count = case
      when public.registration_rate_limits.window_started_at
           < now() - interval '1 hour'
      then 1
      else public.registration_rate_limits.request_count + 1
    end,
    window_started_at = case
      when public.registration_rate_limits.window_started_at
           < now() - interval '1 hour'
      then now()
      else public.registration_rate_limits.window_started_at
    end
  returning request_count into current_count;

  return current_count <= 40;
end;
$$;

revoke all on function public.allow_registration_attempt(text)
  from public, anon, authenticated;
grant execute on function public.allow_registration_attempt(text)
  to service_role;

-- Housekeeping: callable by server functions / admins.
create or replace function public.purge_old_rate_limits()
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.registration_rate_limits
  where window_started_at < now() - interval '24 hours';
$$;

revoke all on function public.purge_old_rate_limits()
  from public, anon, authenticated;
grant execute on function public.purge_old_rate_limits()
  to service_role;

commit;
