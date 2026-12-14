-- SAWA 2K26 — opaque public staff-directory references.
-- Keeps the private participant code out of public appreciation-wall URLs and lists.
begin;

alter table public.participants
  add column if not exists public_directory_id uuid not null default gen_random_uuid();

create unique index if not exists participants_public_directory_id_idx
  on public.participants(public_directory_id);

commit;
