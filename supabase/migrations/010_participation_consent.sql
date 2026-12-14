-- UNVI 2K26 — Migration 010: required participation agreement
-- Additive only. Optional media and directory permissions remain separate.
begin;
alter table public.participants
  add column if not exists consent_participation boolean not null default false,
  add column if not exists consent_participation_at timestamptz;
comment on column public.participants.consent_participation is
  'Required agreement to participate in the UNVI 2K26 Memory Club; separate from optional media and directory permissions.';
comment on column public.participants.consent_participation_at is
  'UTC timestamp when the participant accepted the participation agreement.';
commit;
