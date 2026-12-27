-- Jalankan di Supabase SQL Editor. Data bersama versi lama tetap disimpan
-- tanpa menetapkan pemilik secara otomatis.
begin;
do $$
begin
  if to_regclass('public.categories') is not null then
    drop policy if exists "Akses penuh categories untuk publik" on public.categories;
    revoke all on public.categories from anon, authenticated;
  end if;
  if to_regclass('public.items') is not null then
    drop policy if exists "Akses penuh items untuk publik" on public.items;
    revoke all on public.items from anon, authenticated;
  end if;
end $$;

create table if not exists public.stokin_inventory (
  owner_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  revision integer not null default 1 check (revision > 0),
  payload jsonb not null check (
    (jsonb_typeof(payload->'items') = 'array' and
     jsonb_typeof(payload->'cats') = 'array' and
     jsonb_typeof(payload->'history') = 'array') is true)
);
alter table public.stokin_inventory enable row level security;
revoke all on public.stokin_inventory from anon, authenticated;
grant select, insert, update on public.stokin_inventory to authenticated;
drop policy if exists own_inventory on public.stokin_inventory;
create policy own_inventory on public.stokin_inventory for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime'
      and schemaname='public' and tablename='stokin_inventory') then
    alter publication supabase_realtime add table public.stokin_inventory;
  end if;
end $$;
commit;
