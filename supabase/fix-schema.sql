
-- ============================================================
-- MANGKUNEGARAN RUN 2027
-- SUPABASE FIX SCHEMA - EXISTING DATABASE
-- Registration RPC + RLS + Storage + Admin
-- PostgreSQL / Supabase
-- ============================================================

begin;

-- ============================================================
-- 1. EXTENSION DAN HAK AKSES SCHEMA
-- ============================================================

create extension if not exists pgcrypto;

grant usage on schema public to anon, authenticated;
grant usage on schema storage to anon, authenticated;

-- ============================================================
-- 2. PASTIKAN KOLOM PROFILES
-- ============================================================

alter table public.profiles
  add column if not exists email text,
  add column if not exists role text not null default 'user',
  add column if not exists full_name text,
  add column if not exists created_at timestamptz not null default now();

-- ============================================================
-- 3. PASTIKAN KOLOM PARTICIPANTS
-- ============================================================

alter table public.participants
  add column if not exists nomor_registrasi text,
  add column if not exists admin_note text,
  add column if not exists verified_at timestamptz,
  add column if not exists verified_by uuid
    references public.profiles(id) on delete set null,
  add column if not exists payment_proof_path text,
  add column if not exists payment_status text not null default 'unpaid',
  add column if not exists updated_at timestamptz not null default now();

-- ============================================================
-- 4. PERBAIKI CHECK CONSTRAINT STATUS PEMBAYARAN
-- ============================================================

do $$
declare
  v_constraint record;
begin
  for v_constraint in
    select conname
    from pg_constraint
    where conrelid = 'public.participants'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%payment_status%'
  loop
    execute format(
      'alter table public.participants drop constraint %I',
      v_constraint.conname
    );
  end loop;
end
$$;

alter table public.participants
  add constraint participants_payment_status_check
  check (
    payment_status in (
      'unpaid',
      'pending',
      'verified',
      'rejected'
    )
  );

-- ============================================================
-- 5. NOMOR REGISTRASI UNIK
-- ============================================================

create unique index if not exists
  participants_nomor_registrasi_unique_idx
on public.participants(nomor_registrasi)
where nomor_registrasi is not null;

create index if not exists idx_participants_email
  on public.participants(email);

create index if not exists idx_participants_status
  on public.participants(payment_status);

create index if not exists idx_participants_created
  on public.participants(created_at desc);

-- ============================================================
-- 6. BACKFILL NOMOR REGISTRASI PESERTA LAMA
-- ============================================================

with existing_max as (
  select
    to_char(created_at, 'YYYYMM') as month_key,
    coalesce(
      max(
        substring(nomor_registrasi from '[0-9]+$')::integer
      ),
      0
    ) as max_seq
  from public.participants
  where nomor_registrasi ~ '^MNRN27-[0-9]{6}-[0-9]+$'
  group by to_char(created_at, 'YYYYMM')
),
numbered as (
  select
    p.id,
    to_char(p.created_at, 'YYYYMM') as month_key,
    row_number() over (
      partition by to_char(p.created_at, 'YYYYMM')
      order by p.created_at, p.id
    ) as seq,
    coalesce(m.max_seq, 0) as max_seq
  from public.participants p
  left join existing_max m
    on m.month_key = to_char(p.created_at, 'YYYYMM')
  where p.nomor_registrasi is null
)
update public.participants p
set nomor_registrasi =
  'MNRN27-' || n.month_key || '-' ||
  lpad((n.max_seq + n.seq)::text, 5, '0')
from numbered n
where p.id = n.id;

-- ============================================================
-- 7. TRIGGER UPDATED_AT
-- ============================================================

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_participants_updated
on public.participants;

create trigger trg_participants_updated
before update on public.participants
for each row
execute function public.set_updated_at();

-- ============================================================
-- 8. TRIGGER NOMOR REGISTRASI OTOMATIS
-- ============================================================

create or replace function public.assign_registration_number()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_prefix text;
  v_seq integer;
begin
  if new.nomor_registrasi is null then

    v_prefix :=
      'MNRN27-' || to_char(now(), 'YYYYMM') || '-';

    -- Kunci transaksi untuk mencegah nomor bentrok
    -- ketika beberapa peserta mendaftar bersamaan.
    perform pg_advisory_xact_lock(
      hashtext(v_prefix)::bigint
    );

    select coalesce(
      max(
        substring(nomor_registrasi from '[0-9]+$')::integer
      ),
      0
    ) + 1
    into v_seq
    from public.participants
    where nomor_registrasi like v_prefix || '%'
      and nomor_registrasi ~ '^MNRN27-[0-9]{6}-[0-9]+$';

    new.nomor_registrasi :=
      v_prefix || lpad(v_seq::text, 5, '0');

  end if;

  return new;
end;
$$;

drop trigger if exists trg_participants_regno
on public.participants;

create trigger trg_participants_regno
before insert on public.participants
for each row
execute function public.assign_registration_number();

-- ============================================================
-- 9. FUNCTION IS_ADMIN
-- ============================================================

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.role = 'admin'
  );
$$;

revoke all on function public.is_admin() from public;

grant execute on function public.is_admin()
to authenticated;

-- ============================================================
-- 10. FUNCTION PENDAFTARAN PUBLIK MELALUI RPC
-- ============================================================

create or replace function public.register_participant(
  p_participant jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_participant public.participants%rowtype;
  v_category text;
  v_proof_path text;
  v_price numeric;
  v_birth_date date;
begin

  if p_participant is null
     or jsonb_typeof(p_participant) <> 'object' then
    raise exception 'Data pendaftaran tidak valid.'
      using errcode = '22023';
  end if;

  v_category := p_participant->>'kategori';

  v_proof_path :=
    nullif(trim(p_participant->>'payment_proof_path'), '');

  if v_category not in ('5K', '10K', '21K') then
    raise exception 'Kategori lomba tidak valid.'
      using errcode = '22023';
  end if;

  if nullif(trim(p_participant->>'nama'), '') is null
     or nullif(trim(p_participant->>'email'), '') is null
     or nullif(trim(p_participant->>'whatsapp'), '') is null then
    raise exception 'Nama, email, dan WhatsApp wajib diisi.'
      using errcode = '22023';
  end if;

  if v_proof_path is not null
     and v_proof_path !~ '^payment-proofs/proofs/[A-Za-z0-9._-]+$' then
    raise exception 'Lokasi bukti pembayaran tidak valid.'
      using errcode = '22023';
  end if;

  if nullif(p_participant->>'harga', '') is null then
    v_price := 0;
  else
    v_price := (p_participant->>'harga')::numeric;
  end if;

  if v_price < 0 then
    raise exception 'Harga tidak valid.'
      using errcode = '22023';
  end if;

  if nullif(p_participant->>'tanggal_lahir', '') is not null then
    v_birth_date :=
      (p_participant->>'tanggal_lahir')::date;
  end if;

  insert into public.participants (
    nama,
    email,
    whatsapp,
    gender,
    tanggal_lahir,
    kewarganegaraan,
    kota,
    alamat,
    jersey,
    kategori,
    referensi,
    harga,
    payment_proof_path,
    payment_status
  )
  values (
    trim(p_participant->>'nama'),
    lower(trim(p_participant->>'email')),
    trim(p_participant->>'whatsapp'),
    nullif(trim(p_participant->>'gender'), ''),
    v_birth_date,
    nullif(trim(p_participant->>'kewarganegaraan'), ''),
    nullif(trim(p_participant->>'kota'), ''),
    nullif(trim(p_participant->>'alamat'), ''),
    nullif(trim(p_participant->>'jersey'), ''),
    v_category,
    nullif(trim(p_participant->>'referensi'), ''),
    v_price,
    v_proof_path,
    case
      when v_proof_path is null then 'unpaid'
      else 'pending'
    end
  )
  returning * into v_participant;

  return jsonb_build_object(
    'id', v_participant.id,
    'nomor_registrasi', v_participant.nomor_registrasi,
    'payment_status', v_participant.payment_status
  );

end;
$$;

revoke all on function
  public.register_participant(jsonb)
from public;

grant execute on function
  public.register_participant(jsonb)
to anon, authenticated;

-- ============================================================
-- 11. TRIGGER PEMBUATAN PROFILE USER
-- ============================================================

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin

  insert into public.profiles (
    id,
    email,
    role
  )
  values (
    new.id,
    new.email,
    'user'
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created
on auth.users;

create trigger on_auth_user_created
after insert on auth.users
for each row
execute function public.handle_new_user();

-- ============================================================
-- 12. AKTIFKAN RLS
-- ============================================================

alter table public.profiles
  enable row level security;

alter table public.participants
  enable row level security;

-- ============================================================
-- 13. POLICY PROFILES
-- ============================================================

drop policy if exists profiles_select_self_or_admin
on public.profiles;

create policy profiles_select_self_or_admin
on public.profiles
for select
to authenticated
using (
  (select auth.uid()) = id
  or (select public.is_admin())
);

-- ============================================================
-- 14. POLICY PARTICIPANTS
-- ============================================================

drop policy if exists participants_insert_public
on public.participants;

drop policy if exists participants_select_admin
on public.participants;

drop policy if exists participants_update_admin
on public.participants;

-- Tidak ada akses INSERT langsung untuk anon.
-- Pendaftaran dilakukan melalui RPC register_participant.

create policy participants_select_admin
on public.participants
for select
to authenticated
using (
  (select public.is_admin())
);

create policy participants_update_admin
on public.participants
for update
to authenticated
using (
  (select public.is_admin())
)
with check (
  (select public.is_admin())
);

-- ============================================================
-- 15. GRANT TABLE PRIVILEGES
-- ============================================================

revoke all on public.participants from anon;

grant select, update
on public.participants
to authenticated;

revoke all on public.profiles from anon;

grant select
on public.profiles
to authenticated;

-- ============================================================
-- 16. STORAGE BUCKET PRIVATE
-- ============================================================

insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'payment-proofs',
  'payment-proofs',
  false,
  5242880,
  array[
    'image/jpeg',
    'image/png',
    'image/webp'
  ]
)
on conflict (id)
do update set
  public = false,
  file_size_limit = 5242880,
  allowed_mime_types = array[
    'image/jpeg',
    'image/png',
    'image/webp'
  ];

-- ============================================================
-- 17. STORAGE POLICY UPLOAD PESERTA
-- ============================================================

drop policy if exists payment_proofs_insert_public
on storage.objects;

create policy payment_proofs_insert_public
on storage.objects
for insert
to anon, authenticated
with check (
  bucket_id = 'payment-proofs'
  and (storage.foldername(name))[1] = 'proofs'
  and name ~ '^proofs/[A-Za-z0-9._-]+$'
  and lower(coalesce(metadata->>'mimetype', ''))
      in ('image/jpeg', 'image/png', 'image/webp')
  and coalesce(metadata->>'size', '0') ~ '^[0-9]+$'
  and coalesce(metadata->>'size', '0')::bigint <= 5242880
);

-- ============================================================
-- 18. STORAGE POLICY ADMIN MELIHAT BUKTI
-- ============================================================

drop policy if exists payment_proofs_select_admin
on storage.objects;

create policy payment_proofs_select_admin
on storage.objects
for select
to authenticated
using (
  bucket_id = 'payment-proofs'
  and (select public.is_admin())
);

-- ============================================================
-- 19. STORAGE POLICY ADMIN MENGHAPUS BUKTI
-- ============================================================

drop policy if exists payment_proofs_delete_admin
on storage.objects;

create policy payment_proofs_delete_admin
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'payment-proofs'
  and (select public.is_admin())
);

commit;

-- ============================================================
-- 20. PEMERIKSAAN SETELAH SQL BERHASIL DIJALANKAN
-- ============================================================

select
  routine_name,
  routine_type
from information_schema.routines
where routine_schema = 'public'
  and routine_name in (
    'register_participant',
    'is_admin'
  );

select
  column_name,
  data_type
from information_schema.columns
where table_schema = 'public'
  and table_name = 'participants'
order by ordinal_position;

select
  id,
  name,
  public,
  file_size_limit
from storage.buckets
where id = 'payment-proofs';

-- ============================================================
-- SELESAI
-- ============================================================
