-- SAWA 2K26 — remove unnecessary participant contact and guardian identity data.
-- Under-18 permission remains as a yes/no attestation; no guardian name or phone is stored.
begin;

alter table public.participants
  drop constraint if exists participants_minor_guardian_check;

alter table public.participants
  drop column if exists phone,
  drop column if exists consent_contact,
  drop column if exists consent_contact_at,
  drop column if exists guardian_name,
  drop column if exists guardian_phone;

alter table public.participants
  rename column guardian_consent to minor_permission_confirmed;

alter table public.participants
  add constraint participants_minor_permission_check
  check (
    participant_type <> 'Student'
    or under_18 = false
    or minor_permission_confirmed = true
  ) not valid;

-- Keep legacy event labels valid for previously recorded history.
alter table public.consent_events
  drop constraint if exists consent_events_type_check;

alter table public.consent_events
  add constraint consent_events_type_check
  check (consent_type in (
    'gallery', 'contact', 'directory', 'common_gallery',
    'guardian', 'minor_permission'
  ));

commit;
