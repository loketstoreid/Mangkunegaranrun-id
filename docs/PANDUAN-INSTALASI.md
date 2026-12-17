# Panduan Instalasi & Deployment — Mangkunegaran Run 2027

Panduan lengkap memasang website + backend Supabase, dari nol sampai siap
menerima pendaftaran peserta.

---

## 1. Persyaratan

- Akun Supabase (free tier cukup): https://supabase.com
- Hosting statis untuk file HTML/JS/CSS (Netlify, Vercel, GitHub Pages,
  shared hosting cPanel, atau VPS nginx) — tanpa build step.
- Browser modern (Chrome/Edge/Firefox/Safari terbaru).

## 2. Setup Project Supabase (±10 menit)

### 2.1 Buat project baru (instalasi baru)

1. Login Supabase → **New Project**.
2. Nama: `mangkunegaran-run-2027`; password DB kuat; region terdekat
   (mis. Singapore). Simpan password DB di tempat aman.
3. Tunggu project aktif.

> Jika Anda memakai project yang SUDAH berjalan (dari versi lama),
> lewati ke bagian 2.3 dan gunakan `fix-schema.sql`.

### 2.2 Jalankan skema database

1. Menu **SQL Editor** → **New query**.
2. Salin seluruh isi `supabase/schema.sql` → **Run**.
3. Skrip idempotent (aman diulang). Ia membuat:
   - Tabel `profiles` (role admin/user, terikat `auth.users`),
   - Tabel `participants` + 4 status pembayaran + nomor registrasi unik,
   - Trigger nomor registrasi otomatis `MNRN27-YYYYMM-00001`,
   - Fungsi `is_admin()` (SECURITY DEFINER),
   - RLS + policy (INSERT publik; SELECT/UPDATE hanya admin),
   - Bucket **PRIVATE** `payment-proofs` + policy upload ketat
     (hanya folder `proofs/`, MIME gambar, ≤5 MB),
   - **GRANT privileges** untuk role `anon`/`authenticated`
     (bagian G — ini kunci; tanpa GRANT semua operasi gagal 42501).

### 2.3 Project yang sudah terlanjur berjalan (versi lama)

Jalankan `supabase/fix-schema.sql` di SQL Editor. File ini:

- Menambahkan GRANT yang hilang (penyebab utama versi lama gagal simpan),
- Menambah kolom `nomor_registrasi`, `admin_note`, `verified_at`, `verified_by`,
- Menambahkan status `unpaid` ke constraint CHECK,
- Mengganti policy upload storage dengan versi ketat (folder/MIME/ukuran),
- Backfill nomor registrasi untuk peserta lama.

### 2.4 Konfigurasi frontend

Buka `supabase/config.js`:

```js
window.SUPABASE_CONFIG = {
  url: "https://YOUR-PROJECT-REF.supabase.co",
  anonKey: "PUBLISHABLE/ANON-KEY-ANDA"
};
```

Dapatkan nilainya di **Settings → API**:
- `Project URL`
- `anon public` / `publishable` key (awalan `eyJ…` atau `sb_publishable_…`).

> **PENTING**: JANGAN taruh `service_role` key di frontend — cukup anon key,
> aman karena seluruh tabel dilindungi RLS. Project aktif event ini sudah
> terisi dan berfungsi.

### 2.5 Matikan pendaftaran mandiri (opsional)

Admin dashboard tidak memakai sign-up mandiri; akun admin dibuat lewat
dashboard Supabase. Pastikan **Authentication → Providers → Email** aktif,
dan bila tidak ingin ada user anonim mendaftar sendiri, matikan
**Allow new users to sign up** (Authentication → Settings).

## 3. Membuat Akun Admin

Lihat `docs/PANDUAN-ADMIN.md` bagian 1 (ringkas: buat user di
Authentication → Users dengan auto-confirm, lalu jalankan SQL role admin).

## 4. Deployment

### Netlify / Vercel (paling mudah)

1. Unggah seluruh isi folder proyek (drag-and-drop / GitHub).
2. Tidak ada environment variable — konfigurasi ada di `supabase/config.js`.
3. Situs langsung jalan.

### Shared hosting (cPanel)

1. Upload ZIP isi proyek ke `public_html`, extract.
2. Pastikan `index.html` ada di root `public_html`.
3. Selesai — tidak perlu PHP/database hosting lokal.

### VPS nginx

```nginx
server {
  listen 80;
  server_name domain-anda.id;
  root /var/www/mangkunegaran-run;
  index index.html;
  location / { try_files $uri $uri/ =404; }
}
```

## 5. Pengujian Setelah Instalasi

Lakukan urutan uji berikut (semua sudah lolos QA internal sebelum dikirim):

1. Buka `index.html` → semua gambar tampil (banner, logo, ikon pembayaran).
2. Klik **Daftar** pada tiket Regular → `form.html?category=…` terbuka
   dengan kategori terpilih.
3. Isi 3 langkah form → total tagihan benar (mis. 5K = Rp 355.000).
4. Unggah file bukti:
   - file `.txt` → ditolak "Format file harus JPG/JPEG/PNG/WEBP",
   - file JPG < 5 MB → pratinjau muncul.
5. **Konfirmasi Pendaftaran** → loading → halaman sukses dengan
   **nomor registrasi MNRN27-…** (bila insert DB berhasil).
   Jika muncul pesan error merah, data BELUM tersimpan dan
   `fix-schema.sql` kemungkinan belum dijalankan.
6. Cek **Storage → payment-proofs/proofs/**: file `proof-…` tersimpan.
7. Cek **Table Editor → participants**: baris baru + nomor registrasi.
8. Login admin → dashboard menampilkan peserta + bukti pembayaran.
9. Verifikasi / tolak → status berubah di tabel & statistik.

## 6. Pemecahan Masalah

| Gejala | Sebab | Solusi |
| --- | --- | --- |
| Form gagal: "permission denied for table participants" (42501) | GRANT belum dijalankan | Jalankan `supabase/fix-schema.sql` |
| Form gagal: "column nomor_registrasi does not exist" | Skema lama | Jalankan `supabase/fix-schema.sql` |
| Upload bukti gagal: "new row violates row-level security" | Policy upload lama masih terpasang | Jalankan ulang bagian storage di `fix-schema.sql` |
| Admin login OK tapi langsung logout | Akun belum ber-role admin | Jalankan SQL role admin (PANDUAN-ADMIN.md) |
| Dashboard kosong padahal ada pendaftar | Role bukan admin (RLS menolak select) | Sama dengan di atas |
| Bukti pembayaran tidak tampil di modal | File terhapus / bucket public diubah | Pastikan bucket tetap PRIVATE; signed URL dibuat otomatis |
| Gambar tidak muncul setelah pindah hosting | Struktur folder assets tidak ikut ter-upload | Unggah folder `assets/` lengkap, path relatif konsisten |

## 7. Yang Masih Perlu Konfigurasi Eksternal

- **SMTP email (opsional)** — Supabase bawaan mengirim dari email
  internal; untuk domain sendiri, isi SMTP di Authentication → Settings.
- **Domain & SSL** — dikelola hosting Anda.
- **QRIS dinamis/nominal otomatis** — saat ini QRIS statis (gambar resmi
  event); integrasi payment gateway (Midtrans/Xendit) memerlukan akun
  merchant sendiri dan berada di luar lingkup proyek ini.
- **Backup database** — aktifkan di Supabase → Database → Backups
  (paid plan untuk backup harian; ekspor manual CSV kapan saja).
