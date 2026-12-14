-- ============================================================
-- UNVI 2K26 — Migration 009: participant ID brand transition
-- New registrations receive UNVI- IDs.
-- Previously issued SAWA- IDs remain valid and unchanged.
-- Apply after migrations 001–008.
-- ============================================================

begin;

create or replace function public.next_registration_code()
returns text
language plpgsql
security definer
set search_path = public
as $$
begin
  return 'UNVI-' || nextval('public.registration_number_seq')::text;
end;
$$;

revoke all on function public.next_registration_code() from public, anon, authenticated;
grant execute on function public.next_registration_code() to service_role;

alter table public.participants
  drop constraint if exists participants_code_format_check;

alter table public.participants
  add constraint participants_code_format_check
  check (
    participant_code ~ '^(UNVI|SAWA)-([A-HJ-NP-Z2-9]{6}|[0-9]{6,})$'
  );

comment on function public.next_registration_code() is
  'Issues new sequential UNVI participant IDs. Legacy SAWA IDs remain valid for existing participants.';

commit;
