-- ============================================================
-- SAWA 2K26 — THE MEMORY CLUB
-- Migration 004: Admin role helpers + RLS policies
-- Run AFTER 003_memory_club_core.sql
-- Defense-in-depth: the admin Edge Function uses the service role,
-- but these policies also allow safe, role-checked direct access
-- for signed-in admins — and keep everyone else out.
-- ============================================================

begin;

-- ---------- 1. ROLE HELPERS ----------
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.admin_roles where user_id = auth.uid()
  );
$$;

create or replace function public.has_admin_role(p_roles text[])
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.admin_roles
    where user_id = auth.uid()
      and (role = 'super_admin' or role = any(p_roles))
  );
$$;

revoke all on function public.is_admin() from public, anon;
revoke all on function public.has_admin_role(text[]) from public, anon;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.has_admin_role(text[]) to authenticated;

-- ---------- 2. ADMIN_ROLES ----------
drop policy if exists admin_roles_self_select on public.admin_roles;
create policy admin_roles_self_select on public.admin_roles
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists admin_roles_super_manage on public.admin_roles;
create policy admin_roles_super_manage on public.admin_roles
  for all to authenticated
  using (public.has_admin_role(array['super_admin']))
  with check (public.has_admin_role(array['super_admin']));

-- ---------- 3. PARTICIPANTS ----------
drop policy if exists participants_admin_select on public.participants;
create policy participants_admin_select on public.participants
  for select to authenticated
  using (
    public.has_admin_role(array[
      'super_admin', 'registration_admin', 'photo_moderator', 'gallery_manager'
    ])
    or (
      public.has_admin_role(array['staff_coordinator'])
      and participant_type = 'Staff'
    )
  );

drop policy if exists participants_admin_update on public.participants;
create policy participants_admin_update on public.participants
  for update to authenticated
  using (public.has_admin_role(array['super_admin', 'registration_admin']))
  with check (public.has_admin_role(array['super_admin', 'registration_admin']));

drop policy if exists participants_admin_delete on public.participants;
create policy participants_admin_delete on public.participants
  for delete to authenticated
  using (public.has_admin_role(array['super_admin']));

-- ---------- 4. MEDIA ----------
drop policy if exists media_admin_select on public.media;
create policy media_admin_select on public.media
  for select to authenticated
  using (
    public.has_admin_role(array[
      'super_admin', 'photo_moderator', 'gallery_manager'
    ])
    or (
      public.has_admin_role(array['staff_coordinator'])
      and purpose in ('staff_portrait', 'staff_team')
    )
  );

drop policy if exists media_admin_update on public.media;
create policy media_admin_update on public.media
  for update to authenticated
  using (
    public.has_admin_role(array[
      'super_admin', 'photo_moderator', 'gallery_manager'
    ])
    or (
      public.has_admin_role(array['staff_coordinator'])
      and purpose in ('staff_portrait', 'staff_team')
    )
  )
  with check (
    public.has_admin_role(array[
      'super_admin', 'photo_moderator', 'gallery_manager'
    ])
    or (
      public.has_admin_role(array['staff_coordinator'])
      and purpose in ('staff_portrait', 'staff_team')
    )
  );

drop policy if exists media_admin_insert on public.media;
create policy media_admin_insert on public.media
  for insert to authenticated
  with check (public.has_admin_role(array['super_admin', 'gallery_manager']));

drop policy if exists media_admin_delete on public.media;
create policy media_admin_delete on public.media
  for delete to authenticated
  using (public.has_admin_role(array['super_admin', 'gallery_manager']));

-- ---------- 5. GROUP PHOTO MEMBERS ----------
drop policy if exists group_members_admin_select on public.group_photo_members;
create policy group_members_admin_select on public.group_photo_members
  for select to authenticated
  using (public.has_admin_role(array[
    'super_admin', 'photo_moderator', 'gallery_manager'
  ]));

drop policy if exists group_members_admin_update on public.group_photo_members;
create policy group_members_admin_update on public.group_photo_members
  for update to authenticated
  using (public.has_admin_role(array[
    'super_admin', 'photo_moderator', 'gallery_manager'
  ]))
  with check (public.has_admin_role(array[
    'super_admin', 'photo_moderator', 'gallery_manager'
  ]));

-- ---------- 6. STAFF MESSAGES ----------
drop policy if exists staff_messages_admin_select on public.staff_messages;
create policy staff_messages_admin_select on public.staff_messages
  for select to authenticated
  using (public.has_admin_role(array[
    'super_admin', 'staff_coordinator', 'gallery_manager'
  ]));

drop policy if exists staff_messages_admin_update on public.staff_messages;
create policy staff_messages_admin_update on public.staff_messages
  for update to authenticated
  using (public.has_admin_role(array[
    'super_admin', 'staff_coordinator', 'gallery_manager'
  ]))
  with check (public.has_admin_role(array[
    'super_admin', 'staff_coordinator', 'gallery_manager'
  ]));

drop policy if exists staff_messages_admin_delete on public.staff_messages;
create policy staff_messages_admin_delete on public.staff_messages
  for delete to authenticated
  using (public.has_admin_role(array['super_admin']));

-- ---------- 7. DELETION REQUESTS ----------
drop policy if exists deletion_requests_admin_select on public.deletion_requests;
create policy deletion_requests_admin_select on public.deletion_requests
  for select to authenticated
  using (public.has_admin_role(array['super_admin', 'registration_admin']));

drop policy if exists deletion_requests_admin_update on public.deletion_requests;
create policy deletion_requests_admin_update on public.deletion_requests
  for update to authenticated
  using (public.has_admin_role(array['super_admin', 'registration_admin']))
  with check (public.has_admin_role(array['super_admin', 'registration_admin']));

-- ---------- 8. CONSENT EVENTS ----------
drop policy if exists consent_events_admin_select on public.consent_events;
create policy consent_events_admin_select on public.consent_events
  for select to authenticated
  using (public.has_admin_role(array['super_admin', 'registration_admin']));

-- ---------- 9. AUDIT LOG ----------
drop policy if exists audit_admin_insert on public.admin_audit_log;
create policy audit_admin_insert on public.admin_audit_log
  for insert to authenticated
  with check (public.is_admin() and admin_user_id = auth.uid());

drop policy if exists audit_admin_select on public.admin_audit_log;
create policy audit_admin_select on public.admin_audit_log
  for select to authenticated
  using (
    public.has_admin_role(array['super_admin'])
    or admin_user_id = auth.uid()
  );

commit;
