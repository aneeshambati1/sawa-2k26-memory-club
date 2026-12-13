-- Public staff-wall lookups use an opaque reference instead of exposing
-- the participant code used for private account management.
alter table public.participants
  add column if not exists public_directory_id uuid not null default gen_random_uuid();

create unique index if not exists participants_public_directory_id_idx
  on public.participants(public_directory_id);
