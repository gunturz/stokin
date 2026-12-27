-- Uji hanya pada cluster PostgreSQL sementara yang kosong.
create role anon;
create role authenticated;
create schema auth;
create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
create function auth.uid() returns uuid language sql as $$select current_setting('test.uid')::uuid$$;
grant usage on schema auth to authenticated;
create publication supabase_realtime;
insert into auth.users values ('00000000-0000-0000-0000-000000000001','old@example.invalid',now());
\ir supabase_schema.sql
insert into auth.users values ('00000000-0000-0000-0000-000000000002','new@example.invalid',now());
\ir supabase_schema.sql
set role authenticated;
set test.uid='00000000-0000-0000-0000-000000000001';
do $$begin
  assert public.stokin_status()='active';
  insert into public.stokin_inventory(payload) values ('{"cats":[],"items":[],"history":[]}');
end$$;
set test.uid='00000000-0000-0000-0000-000000000002';
do $$begin
  assert public.stokin_status()='pending';
  assert (select count(*) from public.stokin_access)=1;
  assert not has_table_privilege('authenticated','public.stokin_access','UPDATE');
  assert not has_table_privilege('authenticated','public.stokin_payments','INSERT');
  begin
    insert into public.stokin_inventory(payload) values ('{"cats":[],"items":[],"history":[]}');
    raise exception 'Unexpected insert';
  exception when insufficient_privilege then null;
  end;
end$$;
reset role;
insert into public.stokin_payments(reference,owner_id) values ('proof-1',auth.uid());
set role authenticated;
do $$begin
  assert public.stokin_status()='active';
  assert (select count(*) from public.stokin_inventory)=0;
  insert into public.stokin_inventory(payload) values ('{"cats":[],"items":[],"history":[]}');
end$$;
reset role;
do $$declare expiry timestamptz; begin
  select valid_until into expiry from public.stokin_access where owner_id=auth.uid();
  assert expiry > now()+interval '27 days';
  insert into public.stokin_payments(reference,owner_id) values ('proof-1',auth.uid()) on conflict do nothing;
  assert (select valid_until from public.stokin_access where owner_id=auth.uid())=expiry;
  insert into public.stokin_payments(reference,owner_id) values ('proof-2',auth.uid());
  assert (select valid_until from public.stokin_access where owner_id=auth.uid())>expiry+interval '27 days';
end$$;
update public.stokin_access set valid_until=now()-interval '1 day' where owner_id=auth.uid();
set role authenticated;
do $$begin
  assert public.stokin_status()='expired';
  assert (select count(*) from public.stokin_inventory)=0;
end$$;
reset role;
insert into public.stokin_payments(reference,owner_id) values ('proof-3',auth.uid());
set role authenticated;
do $$begin
  assert public.stokin_status()='active';
  assert (select count(*) from public.stokin_inventory)=1;
end$$;
select 'PASS access, RLS, expiry and renewal';
