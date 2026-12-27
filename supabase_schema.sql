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
-- Pengguna hanya dapat membaca status sendiri.
create table if not exists public.stokin_access (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  email text,
  active boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.stokin_access add column if not exists restriction text
  check (restriction in ('suspended','rejected'));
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
    where owner_id=new.owner_id and restriction is null and (not active or valid_until is not null);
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
  select case when restriction is not null then restriction when not active then 'pending'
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
-- Hak admin hanya ditetapkan oleh pemilik proyek melalui SQL Editor.
create table if not exists public.stokin_admins (
  owner_id uuid primary key references auth.users(id) on delete cascade
);
alter table public.stokin_admins enable row level security;
revoke all on public.stokin_admins from public,anon,authenticated;

create table if not exists public.stokin_admin_log (
  id bigint generated always as identity primary key,
  actor uuid not null,
  customer uuid not null,
  action text not null,
  logged_at timestamptz not null default now()
);
alter table public.stokin_admin_log enable row level security;
revoke all on public.stokin_admin_log from public,anon,authenticated;

-- Satu transaksi untuk mengubah akses dan membaca rekap terbaru.
create or replace function public.stokin_admin(
  operation text default 'list', customer_id uuid default null,
  receipt text default null, expected_until timestamptz default null
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  target public.stokin_access%rowtype;
begin
  if not exists (
    select 1 from public.stokin_admins a join auth.users u on u.id=a.owner_id
    where a.owner_id=actor_id and u.email_confirmed_at is not null
  ) then
    raise exception 'Akun ini tidak memiliki akses admin.' using errcode='42501';
  end if;
  if operation is distinct from 'list' then
    select * into target from public.stokin_access where owner_id=customer_id for update;
    if not found or exists(select 1 from public.stokin_admins where owner_id=customer_id) then
      raise exception 'Pelanggan tidak ditemukan.';
    end if;
    if target.valid_until is distinct from expected_until then
      raise exception 'Masa aktif telah berubah. Muat ulang data terlebih dahulu.';
    end if;
    if operation='pay' then
      if target.restriction is not null then raise exception 'Pulihkan akses terlebih dahulu.'; end if;
      if receipt is null or length(btrim(receipt)) not between 1 and 100 then
        raise exception 'Masukkan referensi pembayaran yang valid.';
      end if;
      insert into public.stokin_payments(reference,owner_id) values (btrim(receipt),customer_id);
    elsif operation='reject' and not target.active and target.restriction is null then
      update public.stokin_access set restriction='rejected' where owner_id=customer_id;
    elsif operation='suspend' and target.active and target.restriction is null then
      update public.stokin_access set restriction='suspended' where owner_id=customer_id;
    elsif operation='restore' and target.restriction is not null then
      update public.stokin_access set restriction=null where owner_id=customer_id;
    else
      raise exception 'Tindakan tidak sesuai status akun. Muat ulang data.';
    end if;
    insert into public.stokin_admin_log(actor,customer,action) values(actor_id,customer_id,operation);
  end if;
  return jsonb_build_object(
    'now',now(),
    'customers',coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',s.owner_id,'email',s.email,'verified',u.email_confirmed_at is not null,
        'until',s.valid_until,'created',s.created_at,
        'status',coalesce(s.restriction,case when not s.active then 'pending'
           when s.valid_until<=now() then 'expired' else 'active' end)
      ) order by s.created_at desc)
      from public.stokin_access s join auth.users u on u.id=s.owner_id
      where not exists (select 1 from public.stokin_admins a where a.owner_id=s.owner_id)
    ),'[]'::jsonb),
    'payments',coalesce((
      select jsonb_agg(jsonb_build_object('email',s.email,'reference',p.reference,
        'time',p.approved_at) order by p.approved_at desc)
      from public.stokin_payments p join public.stokin_access s on p.owner_id=s.owner_id
    ),'[]'::jsonb)
  );
end;
$$;
revoke all on function public.stokin_admin(text,uuid,text,timestamptz) from public,anon,authenticated;
grant execute on function public.stokin_admin(text,uuid,text,timestamptz) to authenticated;
commit;
