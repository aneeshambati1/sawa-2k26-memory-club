-- SAWA 2K26 — keep participant IDs unique across existing registrations.
-- This is forward-only so it also runs on Supabase projects that already applied
-- 008_completion_core.sql before the sequence high-water safeguard was added.
begin;

create sequence if not exists public.registration_number_seq
  start with 260001
  increment by 1
  no cycle;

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
        select max(substring(participant_code from '^SAWA-([0-9]+)$')::bigint)
        from public.participants
      ),
      260000::bigint
    )
  ),
  true
)
from public.registration_number_seq as sequence_state;

commit;
