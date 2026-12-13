-- ============================================================
-- SAWA 2K26 — THE MEMORY CLUB
-- Migration 005: Fest-media ownership + reusable action rate limits
-- Run AFTER 004_admin_and_policies.sql
-- 1) Admin-uploaded fest photos/videos have no participant owner,
--    so media.participant_id must be nullable.
-- 2) A generic per-IP action limiter (namespaced keys) so uploads,
--    the staff wall and participant management each get their own
--    sensible budget without touching registration's limiter.
-- ============================================================

begin;

alter table public.media alter column participant_id drop not null;

create or replace function public.allow_action_attempt(
  p_rate_key text,
  p_max integer
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  current_count integer;
begin
  if p_max < 1 or p_max > 1000 then
    return false;
  end if;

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

  return current_count <= p_max;
end;
$$;

revoke all on function public.allow_action_attempt(text, integer)
  from public, anon, authenticated;
grant execute on function public.allow_action_attempt(text, integer)
  to service_role;

create index if not exists media_campus_approved_idx
  on public.media(campus)
  where moderation_status = 'approved';

create index if not exists media_cohort_approved_idx
  on public.media(cohort)
  where moderation_status = 'approved';

commit;
