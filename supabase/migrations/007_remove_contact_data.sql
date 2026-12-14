-- Remove unnecessary personal contact data and retain only the participant's
-- minor-permission attestation, without collecting guardian identity.
begin;

alter table public.participants
  drop constraint if exists participants_minor_guardian_check,
  drop column if exists phone,
  drop column if exists consent_contact,
  drop column if exists consent_contact_at,
  drop column if exists guardian_name,
  drop column if exists guardian_phone,
  rename column guardian_consent to minor_permission_confirmed;

alter table public.participants
  add constraint participants_minor_permission_check
  check (
    participant_type <> 'Student'
    or under_18 = false
    or minor_permission_confirmed = true
  );

alter table public.consent_events
  drop constraint if exists consent_events_type_check,
  add constraint consent_events_type_check
    check (consent_type in (
      'gallery', 'contact', 'directory', 'common_gallery',
      'guardian', 'minor_permission'
    ));

commit;
