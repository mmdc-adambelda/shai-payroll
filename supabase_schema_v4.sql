-- ============================================================
-- S.H.A.I. v4.0 — Realtime leave balances
-- Run this once in the Supabase SQL Editor.
-- Lets the admin's employee view update as leave requests change.
-- ============================================================
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'leave_requests'
  ) then
    alter publication supabase_realtime add table public.leave_requests;
  end if;
end $$;
