-- =====================================================================
-- FIX-SCHEMA — PERBAIKAN CEPAT UNTUK PROJECT SUPABASE YANG SUDAH ADA
-- =====================================================================
-- Jalankan file ini di Supabase Dashboard → SQL Editor → Run.
-- Aman (idempotent): boleh dijalankan berulang kali.
--
-- Memperbaiki 4 masalah yang ditemukan saat audit pada project aktif:
-- 1. GRANT privileges tidak ada → semua operasi tabel gagal 42501
--    ("permission denied for table") — penyebab form pendaftaran
--    gagal menyimpan data diam-diam.
-- 2. Kolom baru: nomor_registrasi, admin_note, verified_at, verified_by.
-- 3. Status pembayaran 'unpaid' (Belum Membayar) ditambahkan ke CHECK.
-- 4. Storage policy upload diketatkan: hanya folder 'proofs/', MIME
--    gambar, ukuran maksimum 5 MB, nama file polos.
-- =====================================================================

-- ---------- 1. GRANT privileges (kunci perbaikan) ----------
grant usage on schema public to anon, authenticated;
revoke insert, select, update on public.participants from anon;
grant select, update on public.participants to authenticated;
grant select on public.profiles to anon, authenticated;
grant usage, select on all sequences in schema public to anon, authenticated;

grant execute on function public.is_admin() to anon, authenticated;

-- ---------- 2. Kolom baru ----------
alter table public.participants
  add column if not exists nomor_registrasi text,
  add column if not exists admin_note text,
  add column if not exists verified_at timestamptz,
  add column if not exists verified_by uuid references public.profiles(id) on delete set null;

create index if not exists idx_participants_regno on public.participants(nomor_registrasi);

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'participants_nomor_registrasi_key'
  ) then
    alter table public.participants
      add constraint participants_nomor_registrasi_key unique (nomor_registrasi);
  end if;
end
$$;

-- ---------- 3. CHECK payment_status dengan 'unpaid' ----------
-- Tabel baru dibuat lengkap oleh schema.sql; untuk tabel lama kita
-- perlu re-create constraint CHECK agar 'unpaid' diterima.
do $$
declare
  old text;
begin
  select pg_get_constraintdef(oid) into old
  from pg_constraint
  where conrelid = 'public.participants'::regclass
    and contype = 'c'
    and pg_get_constraintdef(oid) ilike '%payment_status%';

  if old is not null and old not ilike '%unpaid%' then
    -- constraint lama hanya {pending,verified,rejected} → ganti
    execute 'alter table public.participants drop constraint '
      || (select conname from pg_constraint
          where conrelid = 'public.participants'::regclass
            and contype = 'c'
            and pg_get_constraintdef(oid) ilike '%payment_status%');
    execute 'alter table public.participants add constraint '
      || 'participants_payment_status_check check (payment_status in '
      || '(''unpaid'', ''pending'', ''verified'', ''rejected''))';
  end if;
end
$$;

-- Peserta lama tanpa bukti upload → tandai 'unpaid' agar konsisten
update public.participants
set payment_status = 'unpaid'
where payment_proof_path is null
  and payment_status = 'pending';

-- ---------- 4. Nomor registrasi untuk peserta lama ----------
with numbered as (
  select id, row_number() over (
    partition by to_char(created_at, 'YYYYMM') order by created_at, id
  ) as seq
  from public.participants where nomor_registrasi is null
)
update public.participants p
set nomor_registrasi = 'MNRN27-' || to_char(p.created_at, 'YYYYMM') || '-' || lpad(n.seq::text, 5, '0')
from numbered n where p.id = n.id;

-- Trigger nomor registrasi otomatis (peserta baru)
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

drop trigger if exists trg_participants_regno on public.participants;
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


-- updated_at otomatis
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_participants_updated on public.participants;
create trigger trg_participants_updated
  before update on public.participants
  for each row execute function public.set_updated_at();

-- is_admin() dipastikan ada & ter-grant
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.role = 'admin'
  );
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated;

-- ---------- 5. RLS & policy participants (diperbarui) ----------
alter table public.participants enable row level security;
alter table public.profiles enable row level security;

drop policy if exists participants_insert_public on public.participants;
create policy participants_insert_public
  on public.participants
  for insert
  to anon, authenticated
  with check (
    payment_status in ('unpaid', 'pending')
    and kategori in ('5K', '10K', '21K')
  );

drop policy if exists participants_select_admin on public.participants;
create policy participants_select_admin
  on public.participants
  for select
  to authenticated
  using ((select public.is_admin()));

drop policy if exists participants_update_admin on public.participants;
create policy participants_update_admin
  on public.participants
  for update
  to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

drop policy if exists profiles_select_self_or_admin on public.profiles;
create policy profiles_select_self_or_admin
  on public.profiles
  for select
  to authenticated
  using ((select auth.uid()) = id or (select public.is_admin()));

-- ---------- 6. Storage policy ketat ----------
insert into storage.buckets (id, name, public)
values ('payment-proofs', 'payment-proofs', false)
on conflict (id) do update set public = false;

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

drop policy if exists payment_proofs_select_admin on storage.objects;
create policy payment_proofs_select_admin
  on storage.objects
  for select
  to authenticated
  using (bucket_id = 'payment-proofs' and (select public.is_admin()));

drop policy if exists payment_proofs_delete_admin on storage.objects;
create policy payment_proofs_delete_admin
  on storage.objects
  for delete
  to authenticated
  using (bucket_id = 'payment-proofs' and (select public.is_admin()));

-- ---------- 7. Verifikasi ----------
-- Setelah Run, cek dengan:
--   select grantee, privilege_type
--   from information_schema.role_table_grants
--   where table_name = 'participants' order by grantee;
--
--   select column_name from information_schema.columns
--   where table_name = 'participants' and column_name in
--     ('nomor_registrasi', 'admin_note', 'verified_at', 'verified_by');
