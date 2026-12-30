-- ============================================================
-- S.H.A.I. v5.0 — Role-based access control
-- Run this once in the Supabase SQL Editor (safe to re-run).
--
--   super_admin : full control
--   admin       : views everyone, exports reports, changes only their own records
--   manager     : unchanged
--   staff       : unchanged, but can no longer approve or re-role themselves
--
-- The write rules are RESTRICTIVE policies: they narrow whatever permissive
-- policies already exist, including any added by hand in the dashboard.
-- ============================================================

begin;

-- 1. Allow the new role
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('super_admin', 'admin', 'manager', 'staff'));

-- 2. Admin can read everyone's records (profiles are already readable)
do $$
declare t text;
begin
  foreach t in array array['attendance_records', 'timesheets', 'leave_requests',
                           'overtime_requests', 'payroll_records', 'holiday_auto_credits']
  loop
    execute format('drop policy if exists rbac_admin_read on public.%I', t);
    execute format(
      'create policy rbac_admin_read on public.%I for select using (public.get_my_role() = ''admin'')', t);
  end loop;
end $$;

-- 3. Who may write
do $$
declare
  r record;
  -- coalesce: a signed-in user with no profile row gets no rights
  my_role constant text := 'coalesce(public.get_my_role(), '''')';
  rule text;
begin
  for r in
    select * from (values
      -- table                 owner column  roles that may also write other rows
      ('profiles',             'id',         array['super_admin']),
      ('attendance_records',   'user_id',    array['super_admin', 'manager']),
      ('timesheets',           'user_id',    array['super_admin', 'manager']),
      ('leave_requests',       'user_id',    array['super_admin', 'manager']),
      ('overtime_requests',    'user_id',    array['super_admin', 'manager']),
      ('face_enrollments',     'user_id',    array['super_admin', 'manager']),
      ('payroll_records',      null,         array['super_admin', 'manager']),
      ('holiday_auto_credits', null,         array['super_admin', 'manager']),
      ('holidays',             null,         array['super_admin']),
      ('payroll_settings',     null,         array['super_admin']),
      ('admin_audit_logs',     null,         array['super_admin'])
    ) as x(tbl, owner_col, roles)
  loop
    rule := format('%s = any (%L::text[])', my_role, r.roles);
    if r.owner_col is not null then
      rule := format('(%I = auth.uid() or %s)', r.owner_col, rule);
    end if;

    execute format('drop policy if exists rbac_insert on public.%I', r.tbl);
    execute format('drop policy if exists rbac_update on public.%I', r.tbl);
    execute format('drop policy if exists rbac_delete on public.%I', r.tbl);
    execute format('create policy rbac_insert on public.%I as restrictive for insert with check (%s)', r.tbl, rule);
    execute format('create policy rbac_update on public.%I as restrictive for update using (%s) with check (%s)', r.tbl, rule, rule);
    execute format('create policy rbac_delete on public.%I as restrictive for delete using (%s)', r.tbl, rule);
  end loop;
end $$;

-- Only the super admin creates or removes profiles
drop policy if exists rbac_insert on public.profiles;
drop policy if exists rbac_delete on public.profiles;
create policy rbac_insert on public.profiles as restrictive for insert
  with check (public.get_my_role() = 'super_admin');
create policy rbac_delete on public.profiles as restrictive for delete
  using (public.get_my_role() = 'super_admin');

-- 4. On your own profile you may only change these; role, pay and leave
--    credits belong to the super admin. auth.uid() is null in the SQL Editor
--    and for server-side jobs, which stay unrestricted.
create or replace function public.rbac_guard_profile()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  self_editable constant text[] := array['force_password_change', 'phone'];
begin
  if auth.uid() is not null
     and coalesce(public.get_my_role(), '') <> 'super_admin'
     and (to_jsonb(new) - self_editable) is distinct from (to_jsonb(old) - self_editable)
  then
    raise exception 'Only the Super Admin can change these profile fields' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists rbac_guard_profile on public.profiles;
create trigger rbac_guard_profile before update on public.profiles
  for each row execute function public.rbac_guard_profile();

-- 5. Only super admin and managers approve. Everyone else can neither set an
--    approval status nor alter or delete a request once it is approved.
create or replace function public.rbac_guard_approval()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or coalesce(public.get_my_role(), '') in ('super_admin', 'manager') then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;

  if tg_op <> 'INSERT' and old.status in ('approved', 'processed') then
    raise exception 'Approved records can only be changed by a manager or the Super Admin' using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then return old; end if;

  if new.status is null or new.status not in ('draft', 'submitted', 'pending') then
    raise exception 'You are not allowed to approve or reject requests' using errcode = '42501';
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['timesheets', 'leave_requests', 'overtime_requests']
  loop
    execute format('drop trigger if exists rbac_guard_approval on public.%I', t);
    execute format(
      'create trigger rbac_guard_approval before insert or update or delete on public.%I
         for each row execute function public.rbac_guard_approval()', t);
  end loop;
end $$;

commit;

-- After running: assign roles in the app (Admin > ⚙ Edit employee > Role),
-- and check nobody else still holds super_admin:
--   select full_name, role from public.profiles where role <> 'staff' order by role;
