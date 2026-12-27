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
-- Hanya admin lewat Dashboard/SQL Editor yang boleh mengubah akses.
create table if not exists public.stokin_access (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  email text,
  active boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.stokin_access enable row level security;
revoke all on public.stokin_access from public, anon, authenticated;
grant select on public.stokin_access to authenticated;
drop policy if exists read_own_access on public.stokin_access;
create policy read_own_access on public.stokin_access for select to authenticated
  using (owner_id = (select auth.uid()));

create or replace function public.stokin_register_access()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.stokin_access(owner_id,email) values (new.id,new.email)
    on conflict(owner_id) do update set email=excluded.email;
  return new;
end;
$$;
revoke all on function public.stokin_register_access() from public,anon,authenticated;
drop trigger if exists stokin_register_access on auth.users;
create trigger stokin_register_access after insert or update of email on auth.users
  for each row execute function public.stokin_register_access();

-- Baris yang sudah ada tidak berubah ketika skrip dijalankan ulang.
insert into public.stokin_access(owner_id,email,active)
  select id,email,true from auth.users on conflict(owner_id) do nothing;

-- Nilai NULL dengan active=true hanya untuk akun lama.
alter table public.stokin_access add column if not exists valid_until timestamptz;

-- Admin mencatat satu referensi unik untuk setiap pembayaran terverifikasi.
create table if not exists public.stokin_payments (
  reference text primary key check (length(btrim(reference)) > 0 and reference=btrim(reference)),
  owner_id uuid not null references public.stokin_access(owner_id) on delete cascade,
  approved_at timestamptz not null default now()
);
alter table public.stokin_payments enable row level security;
revoke all on public.stokin_payments from public,anon,authenticated;

create or replace function public.stokin_apply_payment()
returns trigger language plpgsql security definer set search_path = '' set timezone = 'Asia/Jakarta'
as $$
begin
  if not exists (select 1 from auth.users where id=new.owner_id and email_confirmed_at is not null) then
    raise exception 'Email belum dikonfirmasi';
  end if;
  update public.stokin_access
    set active=true, valid_until=greatest(now(),valid_until) + interval '1 month'
    where owner_id=new.owner_id and (not active or valid_until is not null);
  if not found then raise exception 'Akun lama sudah aktif tanpa batas waktu'; end if;
  return new;
end;
$$;
revoke all on function public.stokin_apply_payment() from public,anon,authenticated;
drop trigger if exists stokin_apply_payment on public.stokin_payments;
create trigger stokin_apply_payment after insert on public.stokin_payments
  for each row execute function public.stokin_apply_payment();

-- Pemeriksaan memakai jam server, termasuk saat kebijakan RLS diterapkan.
create or replace function public.stokin_status()
returns text language sql stable security invoker set search_path = ''
as $$
  select case when not active then 'pending'
              when valid_until is not null and valid_until <= now() then 'expired'
              else 'active' end
  from public.stokin_access where owner_id=auth.uid();
$$;
revoke all on function public.stokin_status() from public,anon;
grant execute on function public.stokin_status() to authenticated;

drop policy if exists require_activation on public.stokin_inventory;
create policy require_activation on public.stokin_inventory as restrictive for all to authenticated
  using ((select public.stokin_status())='active')
  with check ((select public.stokin_status())='active');
-- Sinyal publik tanpa data akun. Tersedia setelah transaksi migrasi selesai.
create or replace function public.stokin_registration_ready()
returns boolean language sql stable security invoker set search_path = ''
as $$ select true $$;
revoke all on function public.stokin_registration_ready() from public;
grant execute on function public.stokin_registration_ready() to anon,authenticated;
commit;
