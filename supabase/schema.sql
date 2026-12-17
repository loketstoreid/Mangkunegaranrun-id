-- =====================================================================
-- MANGKUNEGARAN RUN 2027 — SUPABASE DATABASE, AUTH, RLS & STORAGE
-- Versi FINAL — idempotent, aman dijalankan berulang kali.
-- =====================================================================
-- ISI FILE INI:
--   Bagian A: Tabel profiles (admin & role)
--   Bagian B: Tabel participants (4 status pembayaran + nomor registrasi)
--   Bagian C: Trigger updated_at & nomor registrasi otomatis
--   Bagian D: Function is_admin() + pemeriksaan role aman
--   Bagian E: RLS (Row Level Security) participants & profiles
--   Bagian F: Storage bucket PRIVATE payment-proofs + policy ketat
--   Bagian G: GRANT privileges (BUG FIX UTAMA — versi lama tidak
--             memiliki GRANT sehingga form pendaftaran selalu gagal
--             dengan error 42501 "permission denied for table")
-- =====================================================================

-- ============ 0. EXTENSION ============
create extension if not exists pgcrypto;

-- ============ A. TABEL PROFILES ============
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  role text not null default 'user'
    check (role in ('user', 'admin')),
  full_name text,
  created_at timestamptz not null default now()
);

alter table public.profiles
  add column if not exists email text,
  add column if not exists role text not null default 'user',
  add column if not exists full_name text,
  add column if not exists created_at timestamptz not null default now();

-- ============ B. TABEL PARTICIPANTS ============
-- Status pembayaran (4 nilai, sesuai alur verifikasi admin):
--   unpaid    = Belum Membayar
--   pending   = Menunggu Verifikasi (bukti sudah diunggah)
--   verified  = Pembayaran Berhasil
--   rejected  = Pembayaran Ditolak
create table if not exists public.participants (
  id uuid primary key default gen_random_uuid(),

  -- Identitas peserta
  nama text not null,
  email text not null,
  whatsapp text not null,
  gender text,
  tanggal_lahir date,
  kewarganegaraan text,
  kota text,
  alamat text,
  jersey text,

  -- Pendaftaran & pembayaran
  kategori text not null default '5K'
    check (kategori in ('5K', '10K', '21K')),
  nomor_registrasi text unique,
  referensi text,
  harga numeric(12,2) not null default 0,

  -- Bukti pembayaran (file di bucket PRIVATE payment-proofs)
  payment_proof_path text,
  payment_status text not null default 'unpaid'
    check (payment_status in ('unpaid', 'pending', 'verified', 'rejected')),

  -- Catatan admin (mis. alasan penolakan bukti pembayaran)
  admin_note text,
  verified_at timestamptz,
  verified_by uuid references public.profiles(id) on delete set null,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Migrasi data lama (bila tabel versi sebelumnya sudah ada):
-- status lama 'pending' tetap valid; tidak ada nilai lama lain yang
-- berubah. Kolom baru ditambahkan dengan default aman.
alter table public.participants
  add column if not exists nomor_registrasi text,
  add column if not exists admin_note text,
  add column if not exists verified_at timestamptz,
  add column if not exists verified_by uuid references public.profiles(id) on delete set null;

-- Buat kolom nomor_registrasi unik bila belum (dibungkus DO agar
-- idempotent meski constraint sudah ada).
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'participants_nomor_registrasi_key'
  ) then
    alter table public.participants
      add constraint participants_nomor_registrasi_key unique (nomor_registrasi);
  end if;
end
$$;

create index if not exists idx_participants_email
  on public.participants(email);
create index if not exists idx_participants_status
  on public.participants(payment_status);
create index if not exists idx_participants_created
  on public.participants(created_at desc);
create index if not exists idx_participants_regno
  on public.participants(nomor_registrasi);

-- ============ C. TRIGGER updated_at + NOMOR REGISTRASI ============
create or replace function public.set_updated_at()
returns trigger
language plpgsql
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
  for each row execute function public.set_updated_at();

-- Nomor registrasi: MNRN27-<tahun><bulan>-<sequence 5 digit>
-- Dihitung di database agar unik meski dua peserta submit bersamaan.
create or replace function public.assign_registration_number()
returns trigger
language plpgsql
as $$
declare
  seq int;
  prefix text;
begin
  if new.nomor_registrasi is null then
    prefix := 'MNRN27-' || to_char(now(), 'YYYYMM') || '-';
    select count(*) + 1 into seq from public.participants
      where nomor_registrasi like prefix || '%';
    loop
      begin
        new.nomor_registrasi := prefix || lpad(seq::text, 5, '0');
        exit;
      exception when unique_violation then
        seq := seq + 1;
      end;
    end loop;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_participants_regno
on public.participants;
create trigger trg_participants_regno
  before insert on public.participants
  for each row execute function public.assign_registration_number();
-- Pendaftaran publik melalui RPC. Peserta tidak diberi hak SELECT tabel.
create or replace function public.register_participant(p_participant jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_participant public.participants%rowtype;
  v_category text;
  v_proof_path text;
begin
  if p_participant is null or jsonb_typeof(p_participant) <> 'object' then
    raise exception 'Data pendaftaran tidak valid.' using errcode = '22023';
  end if;

  v_category := p_participant->>'kategori';
  v_proof_path := nullif(trim(p_participant->>'payment_proof_path'), '');

  if v_category not in ('5K', '10K', '21K') then
    raise exception 'Kategori lomba tidak valid.' using errcode = '22023';
  end if;
  if nullif(trim(p_participant->>'nama'), '') is null
     or nullif(trim(p_participant->>'email'), '') is null
     or nullif(trim(p_participant->>'whatsapp'), '') is null then
    raise exception 'Nama, email, dan WhatsApp wajib diisi.' using errcode = '22023';
  end if;
  if v_proof_path is not null and v_proof_path !~ '^payment-proofs/proofs/[A-Za-z0-9._-]+$' then
    raise exception 'Lokasi bukti pembayaran tidak valid.' using errcode = '22023';
  end if;

  insert into public.participants (
    nama, email, whatsapp, gender, tanggal_lahir, kewarganegaraan,
    kota, alamat, jersey, kategori, referensi, harga,
    payment_proof_path, payment_status
  ) values (
    trim(p_participant->>'nama'),
    lower(trim(p_participant->>'email')),
    trim(p_participant->>'whatsapp'),
    nullif(trim(p_participant->>'gender'), ''),
    nullif(p_participant->>'tanggal_lahir', '')::date,
    nullif(trim(p_participant->>'kewarganegaraan'), ''),
    nullif(trim(p_participant->>'kota'), ''),
    nullif(trim(p_participant->>'alamat'), ''),
    nullif(trim(p_participant->>'jersey'), ''),
    v_category,
    nullif(trim(p_participant->>'referensi'), ''),
    greatest(coalesce(nullif(p_participant->>'harga', '')::numeric, 0), 0),
    v_proof_path,
    case when v_proof_path is null then 'unpaid' else 'pending' end
  ) returning * into v_participant;

  return jsonb_build_object(
    'id', v_participant.id,
    'nomor_registrasi', v_participant.nomor_registrasi,
    'payment_status', v_participant.payment_status
  );
end;
$$;

revoke all on function public.register_participant(jsonb) from public;
grant execute on function public.register_participant(jsonb) to anon, authenticated;


-- ============ D. FUNCTION PEMERIKSA ADMIN ============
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
to anon, authenticated;

-- ============ TRIGGER PROFIL OTOMATIS SAAT USER BARU ============
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, role)
  values (new.id, new.email, 'user')
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created
on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============ E. RLS ============
alter table public.profiles enable row level security;
alter table public.participants enable row level security;

-- profiles: user hanya melihat barisnya sendiri; admin melihat semua.
drop policy if exists profiles_select_self_or_admin on public.profiles;
create policy profiles_select_self_or_admin
  on public.profiles
  for select
  to authenticated
  using (
    (select auth.uid()) = id
    or (select public.is_admin())
  );
-- TIDAK ada policy UPDATE profiles dari frontend — user tidak bisa
-- menaikkan role dirinya sendiri menjadi admin.

-- participants INSERT: publik (anon) boleh mendaftar.
drop policy if exists participants_insert_public on public.participants;
create policy participants_insert_public
  on public.participants
  for insert
  to anon, authenticated
  with check (
    payment_status in ('unpaid', 'pending')
    and kategori in ('5K', '10K', '21K')
  );

-- participants SELECT: hanya admin.
drop policy if exists participants_select_admin on public.participants;
create policy participants_select_admin
  on public.participants
  for select
  to authenticated
  using ((select public.is_admin()));

-- participants UPDATE: hanya admin (verifikasi/tolak/catatan).
drop policy if exists participants_update_admin on public.participants;
create policy participants_update_admin
  on public.participants
  for update
  to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

-- Tidak ada policy DELETE — data peserta tidak dapat dihapus dari frontend.

-- ============ F. STORAGE BUCKET PRIVATE ============
insert into storage.buckets (id, name, public)
values ('payment-proofs', 'payment-proofs', false)
on conflict (id) do update set public = false;

-- UPLOAD bukti pembayaran oleh peserta (anon/authenticated).
-- Ketat: hanya bucket payment-proofs, hanya folder 'proofs/',
-- hanya tipe MIME gambar yang diizinkan, ukuran maksimum 5 MB,
-- nama file harus polos (tanpa path traversal).
drop policy if exists payment_proofs_insert_public on storage.objects;
create policy payment_proofs_insert_public
  on storage.objects
  for insert
  to anon, authenticated
  with check (
    bucket_id = 'payment-proofs'
    and (storage.foldername(name))[1] = 'proofs'
    and name ~ '^proofs/[A-Za-z0-9._-]+$'
    and upper(coalesce(metadata->>'mimetype', '')) in (
      'IMAGE/JPEG', 'IMAGE/JPG', 'IMAGE/PNG', 'IMAGE/WEBP'
    )
    and coalesce(metadata->>'size', '0')::bigint <= 5242880
  );

-- ADMIN membaca bukti pembayaran (untuk preview & unduh).
drop policy if exists payment_proofs_select_admin on storage.objects;
create policy payment_proofs_select_admin
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'payment-proofs'
    and (select public.is_admin())
  );

-- ADMIN menghapus/mengganti bukti pembayaran.
drop policy if exists payment_proofs_delete_admin on storage.objects;
create policy payment_proofs_delete_admin
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'payment-proofs'
    and (select public.is_admin())
  );

-- ============ G. GRANT (BUG FIX UTAMA) ============
-- Tanpa GRANT ini, role anon/authenticated tidak boleh menyentuh tabel
-- sama sekali (error 42501 permission denied) — itulah sebabnya versi
-- lama gagal menyimpan data peserta secara diam-diam.
revoke insert, select, update on public.participants from anon;
grant select, update on public.participants to authenticated;
grant select on public.profiles to anon, authenticated;
grant usage on schema public to anon, authenticated;
grant usage, select on all sequences in schema public to anon, authenticated;

-- ============ SELESAI ============
-- Buat akun admin setelah schema ini dijalankan:
-- 1. Dashboard Supabase → Authentication → Users → Add user
--    (Auto Confirm User = YA).
-- 2. Jalankan di SQL Editor (ganti emailnya):
--
--    insert into public.profiles (id, email, role)
--    select id, email, 'admin' from auth.users
--    where lower(email) = lower('EMAIL-ADMIN-ANDA')
--    on conflict (id) do update set role = 'admin';
--
--    -- Jika peserta sudah ada sebelum schema ini, backfill nomor registrasi:
--    update public.participants
--    set nomor_registrasi = 'MNRN27-' || to_char(created_at, 'YYYYMM') || '-'
--      || lpad((row_number() over (partition by to_char(created_at, 'YYYYMM')
--                                   order by created_at))::text, 5, '0')
--    where nomor_registrasi is null;
