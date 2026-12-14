-- ============================================================
-- SAWA 2K26 — THE MEMORY CLUB
-- Migration 008: completion core
-- Run AFTER 007_remove_contact_data.sql. Additive only.
-- Verified against 001, 003, 004, 005, 006, 007.
-- ============================================================

begin;

-- ---------- 1. Sequential registration numbers ----------
create sequence if not exists public.registration_number_seq
  start with 260001
  increment by 1
  no cycle;

-- Keep the next issued code above existing numeric participant IDs and the
-- sequence's current high-water mark. On a new database, this preserves
-- SAWA-260001 as the first code rather than accidentally skipping it.
select setval(
  'public.registration_number_seq',
  greatest(
    case
      when sequence_state.is_called then sequence_state.last_value
      else sequence_state.last_value - 1
    end,
    260000::bigint,
    coalesce(
      (
        select max(substring(participant_code from '^SAWA-([0-9]+)

grant usage, select on sequence public.registration_number_seq to service_role;

create or replace function public.next_registration_code()
returns text
language plpgsql
security definer
set search_path = public
as $$
begin
  return 'SAWA-' || nextval('public.registration_number_seq')::text;
end;
$$;

revoke all on function public.next_registration_code() from public, anon, authenticated;
grant execute on function public.next_registration_code() to service_role;

-- Accept legacy random codes AND new sequential codes.
alter table public.participants
  drop constraint if exists participants_code_format_check;

alter table public.participants
  add constraint participants_code_format_check
  check (participant_code ~ '^SAWA-([A-HJ-NP-Z2-9]{6}|[0-9]{6,})$');

-- ---------- 2. Group-photo and social-attribution consents ----------
alter table public.participants
  add column if not exists consent_group boolean not null default false,
  add column if not exists consent_group_at timestamptz,
  add column if not exists consent_social boolean not null default false,
  add column if not exists consent_social_at timestamptz;

alter table public.participants
  drop constraint if exists participants_social_instagram_check;

alter table public.participants
  add constraint participants_social_instagram_check
  check (consent_social = false or instagram is not null);

-- Common Gallery no longer forces an Instagram username:
-- a participant may share a photo without social attribution.
alter table public.participants
  drop constraint if exists participants_common_gallery_instagram_check;

alter table public.consent_events
  drop constraint if exists consent_events_type_check;

alter table public.consent_events
  add constraint consent_events_type_check
  check (consent_type in (
    'gallery', 'contact', 'directory', 'common_gallery',
    'guardian', 'minor_permission', 'group', 'social'
  ));

create index if not exists participants_group_consent_idx
  on public.participants(campus)
  where consent_group = true and status = 'active';

-- ---------- 3. Media: video, batches, size, removal ----------
alter table public.media
  add column if not exists size_bytes bigint not null default 0,
  add column if not exists batch_id uuid,
  add column if not exists mime_type text,
  add column if not exists duration_seconds integer,
  add column if not exists removed_at timestamptz,
  add column if not exists removed_by uuid,
  add column if not exists removal_reason text;

alter table public.media
  drop constraint if exists media_purpose_check;

alter table public.media
  add constraint media_purpose_check
  check (purpose in (
    'portrait', 'staff_portrait', 'group',
    'gallery_photo', 'gallery_video',
    'fest_photo', 'fest_video', 'staff_team'
  ));

create index if not exists media_batch_idx
  on public.media(batch_id);

create index if not exists media_gallery_live_idx
  on public.media(purpose, created_at desc)
  where moderation_status = 'approved' and removed_at is null;

-- ---------- 4. Per-participant storage accounting ----------
create table if not exists public.storage_usage (
  participant_id uuid primary key
    references public.participants(id) on delete cascade,
  bytes_used bigint not null default 0,
  file_count integer not null default 0,
  updated_at timestamptz not null default now(),
  constraint storage_usage_non_negative
    check (bytes_used >= 0 and file_count >= 0)
);

alter table public.storage_usage enable row level security;

-- ---------- 5. Gallery likes ----------
create table if not exists public.media_likes (
  id uuid primary key default gen_random_uuid(),
  media_id uuid not null references public.media(id) on delete cascade,
  visitor_key text not null,
  created_at timestamptz not null default now(),
  constraint media_likes_visitor_key_len check (char_length(visitor_key) between 8 and 128),
  constraint media_likes_unique_visitor unique (media_id, visitor_key)
);

create index if not exists media_likes_media_idx
  on public.media_likes(media_id);

alter table public.media_likes enable row level security;

create or replace function public.media_like_counts(p_media_ids uuid[])
returns table (media_id uuid, like_count integer)
language sql
stable
security definer
set search_path = public
as $$
  select m.media_id, count(*)::integer
  from public.media_likes m
  where m.media_id = any(p_media_ids)
  group by m.media_id;
$$;

revoke all on function public.media_like_counts(uuid[]) from public, anon, authenticated;
grant execute on function public.media_like_counts(uuid[]) to service_role;

-- ---------- 6. Reports ----------
create table if not exists public.media_reports (
  id uuid primary key default gen_random_uuid(),
  media_id uuid not null references public.media(id) on delete cascade,
  reporter_key text not null,
  reason text not null,
  details text,
  status text not null default 'open',
  created_at timestamptz not null default now(),
  reviewed_by uuid,
  reviewed_at timestamptz,
  resolution text,
  constraint media_reports_reason_check
    check (reason in ('inappropriate', 'not_me', 'no_consent', 'spam', 'other')),
  constraint media_reports_status_check
    check (status in ('open', 'reviewing', 'resolved', 'dismissed')),
  constraint media_reports_details_len
    check (details is null or char_length(details) <= 500),
  constraint media_reports_unique_reporter unique (media_id, reporter_key)
);

create index if not exists media_reports_status_idx
  on public.media_reports(status, created_at);

create index if not exists media_reports_media_idx
  on public.media_reports(media_id);

alter table public.media_reports enable row level security;

-- ---------- 7. Configurable upload limits ----------
create table if not exists public.upload_settings (
  id smallint primary key default 1,
  max_photo_bytes bigint not null default 52428800,
  max_video_bytes bigint not null default 209715200,
  max_files_per_batch integer not null default 5,
  max_video_seconds integer not null default 180,
  participant_quota_bytes bigint not null default 1073741824,
  allowed_photo_types text[] not null
    default array['image/jpeg','image/png','image/webp'],
  allowed_video_types text[] not null
    default array['video/mp4','video/webm','video/quicktime'],
  updated_at timestamptz not null default now(),
  constraint upload_settings_singleton check (id = 1),
  constraint upload_settings_photo_batch check (max_files_per_batch between 1 and 10)
);

insert into public.upload_settings (id) values (1)
on conflict (id) do nothing;

alter table public.upload_settings enable row level security;

-- ---------- 8. Admin policies for the new tables ----------
drop policy if exists storage_usage_admin_select on public.storage_usage;
create policy storage_usage_admin_select on public.storage_usage
  for select to authenticated
  using (public.has_admin_role(array['super_admin','registration_admin','gallery_manager']));

drop policy if exists likes_admin_select on public.media_likes;
create policy likes_admin_select on public.media_likes
  for select to authenticated
  using (public.has_admin_role(array['super_admin','gallery_manager','photo_moderator']));

drop policy if exists reports_admin_select on public.media_reports;
create policy reports_admin_select on public.media_reports
  for select to authenticated
  using (public.has_admin_role(array['super_admin','photo_moderator','gallery_manager']));

drop policy if exists reports_admin_update on public.media_reports;
create policy reports_admin_update on public.media_reports
  for update to authenticated
  using (public.has_admin_role(array['super_admin','photo_moderator','gallery_manager']))
  with check (public.has_admin_role(array['super_admin','photo_moderator','gallery_manager']));

drop policy if exists upload_settings_admin_select on public.upload_settings;
create policy upload_settings_admin_select on public.upload_settings
  for select to authenticated
  using (public.is_admin());

drop policy if exists upload_settings_super_update on public.upload_settings;
create policy upload_settings_super_update on public.upload_settings
  for update to authenticated
  using (public.has_admin_role(array['super_admin']))
  with check (public.has_admin_role(array['super_admin']));

-- ---------- 9. Bucket ceiling for video ----------
-- Per-file and per-type limits are enforced in the upload Edge Function
-- using upload_settings. The bucket stays PRIVATE.
update storage.buckets
set file_size_limit = 209715200,
    allowed_mime_types = array[
      'image/jpeg','image/png','image/webp',
      'video/mp4','video/webm','video/quicktime'
    ]
where id = 'memory-media';

commit;
)::bigint)
        from public.participants
      ),
      260000::bigint
    )
  ),
  true
)
from public.registration_number_seq as sequence_state;

grant usage, select on sequence public.registration_number_seq to service_role;

create or replace function public.next_registration_code()
returns text
language plpgsql
security definer
set search_path = public
as $$
begin
  return 'SAWA-' || nextval('public.registration_number_seq')::text;
end;
$$;

revoke all on function public.next_registration_code() from public, anon, authenticated;
grant execute on function public.next_registration_code() to service_role;

-- Accept legacy random codes AND new sequential codes.
alter table public.participants
  drop constraint if exists participants_code_format_check;

alter table public.participants
  add constraint participants_code_format_check
  check (participant_code ~ '^SAWA-([A-HJ-NP-Z2-9]{6}|[0-9]{6,})$');

-- ---------- 2. Group-photo and social-attribution consents ----------
alter table public.participants
  add column if not exists consent_group boolean not null default false,
  add column if not exists consent_group_at timestamptz,
  add column if not exists consent_social boolean not null default false,
  add column if not exists consent_social_at timestamptz;

alter table public.participants
  drop constraint if exists participants_social_instagram_check;

alter table public.participants
  add constraint participants_social_instagram_check
  check (consent_social = false or instagram is not null);

-- Common Gallery no longer forces an Instagram username:
-- a participant may share a photo without social attribution.
alter table public.participants
  drop constraint if exists participants_common_gallery_instagram_check;

alter table public.consent_events
  drop constraint if exists consent_events_type_check;

alter table public.consent_events
  add constraint consent_events_type_check
  check (consent_type in (
    'gallery', 'contact', 'directory', 'common_gallery',
    'guardian', 'minor_permission', 'group', 'social'
  ));

create index if not exists participants_group_consent_idx
  on public.participants(campus)
  where consent_group = true and status = 'active';

-- ---------- 3. Media: video, batches, size, removal ----------
alter table public.media
  add column if not exists size_bytes bigint not null default 0,
  add column if not exists batch_id uuid,
  add column if not exists mime_type text,
  add column if not exists duration_seconds integer,
  add column if not exists removed_at timestamptz,
  add column if not exists removed_by uuid,
  add column if not exists removal_reason text;

alter table public.media
  drop constraint if exists media_purpose_check;

alter table public.media
  add constraint media_purpose_check
  check (purpose in (
    'portrait', 'staff_portrait', 'group',
    'gallery_photo', 'gallery_video',
    'fest_photo', 'fest_video', 'staff_team'
  ));

create index if not exists media_batch_idx
  on public.media(batch_id);

create index if not exists media_gallery_live_idx
  on public.media(purpose, created_at desc)
  where moderation_status = 'approved' and removed_at is null;

-- ---------- 4. Per-participant storage accounting ----------
create table if not exists public.storage_usage (
  participant_id uuid primary key
    references public.participants(id) on delete cascade,
  bytes_used bigint not null default 0,
  file_count integer not null default 0,
  updated_at timestamptz not null default now(),
  constraint storage_usage_non_negative
    check (bytes_used >= 0 and file_count >= 0)
);

alter table public.storage_usage enable row level security;

-- ---------- 5. Gallery likes ----------
create table if not exists public.media_likes (
  id uuid primary key default gen_random_uuid(),
  media_id uuid not null references public.media(id) on delete cascade,
  visitor_key text not null,
  created_at timestamptz not null default now(),
  constraint media_likes_visitor_key_len check (char_length(visitor_key) between 8 and 128),
  constraint media_likes_unique_visitor unique (media_id, visitor_key)
);

create index if not exists media_likes_media_idx
  on public.media_likes(media_id);

alter table public.media_likes enable row level security;

create or replace function public.media_like_counts(p_media_ids uuid[])
returns table (media_id uuid, like_count integer)
language sql
stable
security definer
set search_path = public
as $$
  select m.media_id, count(*)::integer
  from public.media_likes m
  where m.media_id = any(p_media_ids)
  group by m.media_id;
$$;

revoke all on function public.media_like_counts(uuid[]) from public, anon, authenticated;
grant execute on function public.media_like_counts(uuid[]) to service_role;

-- ---------- 6. Reports ----------
create table if not exists public.media_reports (
  id uuid primary key default gen_random_uuid(),
  media_id uuid not null references public.media(id) on delete cascade,
  reporter_key text not null,
  reason text not null,
  details text,
  status text not null default 'open',
  created_at timestamptz not null default now(),
  reviewed_by uuid,
  reviewed_at timestamptz,
  resolution text,
  constraint media_reports_reason_check
    check (reason in ('inappropriate', 'not_me', 'no_consent', 'spam', 'other')),
  constraint media_reports_status_check
    check (status in ('open', 'reviewing', 'resolved', 'dismissed')),
  constraint media_reports_details_len
    check (details is null or char_length(details) <= 500),
  constraint media_reports_unique_reporter unique (media_id, reporter_key)
);

create index if not exists media_reports_status_idx
  on public.media_reports(status, created_at);

create index if not exists media_reports_media_idx
  on public.media_reports(media_id);

alter table public.media_reports enable row level security;

-- ---------- 7. Configurable upload limits ----------
create table if not exists public.upload_settings (
  id smallint primary key default 1,
  max_photo_bytes bigint not null default 52428800,
  max_video_bytes bigint not null default 209715200,
  max_files_per_batch integer not null default 5,
  max_video_seconds integer not null default 180,
  participant_quota_bytes bigint not null default 1073741824,
  allowed_photo_types text[] not null
    default array['image/jpeg','image/png','image/webp'],
  allowed_video_types text[] not null
    default array['video/mp4','video/webm','video/quicktime'],
  updated_at timestamptz not null default now(),
  constraint upload_settings_singleton check (id = 1),
  constraint upload_settings_photo_batch check (max_files_per_batch between 1 and 10)
);

insert into public.upload_settings (id) values (1)
on conflict (id) do nothing;

alter table public.upload_settings enable row level security;

-- ---------- 8. Admin policies for the new tables ----------
drop policy if exists storage_usage_admin_select on public.storage_usage;
create policy storage_usage_admin_select on public.storage_usage
  for select to authenticated
  using (public.has_admin_role(array['super_admin','registration_admin','gallery_manager']));

drop policy if exists likes_admin_select on public.media_likes;
create policy likes_admin_select on public.media_likes
  for select to authenticated
  using (public.has_admin_role(array['super_admin','gallery_manager','photo_moderator']));

drop policy if exists reports_admin_select on public.media_reports;
create policy reports_admin_select on public.media_reports
  for select to authenticated
  using (public.has_admin_role(array['super_admin','photo_moderator','gallery_manager']));

drop policy if exists reports_admin_update on public.media_reports;
create policy reports_admin_update on public.media_reports
  for update to authenticated
  using (public.has_admin_role(array['super_admin','photo_moderator','gallery_manager']))
  with check (public.has_admin_role(array['super_admin','photo_moderator','gallery_manager']));

drop policy if exists upload_settings_admin_select on public.upload_settings;
create policy upload_settings_admin_select on public.upload_settings
  for select to authenticated
  using (public.is_admin());

drop policy if exists upload_settings_super_update on public.upload_settings;
create policy upload_settings_super_update on public.upload_settings
  for update to authenticated
  using (public.has_admin_role(array['super_admin']))
  with check (public.has_admin_role(array['super_admin']));

-- ---------- 9. Bucket ceiling for video ----------
-- Per-file and per-type limits are enforced in the upload Edge Function
-- using upload_settings. The bucket stays PRIVATE.
update storage.buckets
set file_size_limit = 209715200,
    allowed_mime_types = array[
      'image/jpeg','image/png','image/webp',
      'video/mp4','video/webm','video/quicktime'
    ]
where id = 'memory-media';

commit;
