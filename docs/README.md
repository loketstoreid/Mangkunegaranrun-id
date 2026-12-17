# MANGKUNEGARAN RUN 2027 — Website Event Final

Website event lari **Permata Bank MNRN 2027** (Mangkunegaran Run 2027):
halaman event, formulir pendaftaran, pembayaran QRIS + upload bukti,
dan dashboard admin untuk verifikasi pembayaran — semuanya terintegrasi
penuh dengan **Supabase** (Authentication, Database dengan RLS, dan
Storage bucket PRIVATE).

## Ringkasan

| Item | Keterangan |
| --- | --- |
| Nama event | Permata Bank MNRN 2027 |
| Penyelenggara | Mangkunegaran, Katadata, dan Yayasan DNC |
| Tanggal event | Minggu, 18 April 2027 |
| Lokasi | Solo, Jawa Tengah |
| Teknologi | HTML statis + vanilla JS + Tailwind (lokal) + Supabase |
| Kategori | 5K (Rp 350.000) · 10K (Rp 450.000) · 21K (Rp 650.000) + biaya layanan Rp 5.000 |
| Backend | Supabase (Auth + Postgres + RLS + Storage) |

## Halaman

| File | Fungsi |
| --- | --- |
| `index.html` | Halaman detail event (tiket, FAQ, fasilitas, narahubung) |
| `form.html` | Pendaftaran 3 langkah + upload bukti pembayaran ke server |
| `success.html` | Konfirmasi pendaftaran + nomor registrasi resmi |
| `admin.html` | Login admin (Supabase Auth) |
| `admin-dashboard.html` | Dashboard admin: statistik, daftar & detail peserta, lihat/perbesar/unduh bukti pembayaran, verifikasi/tolak + catatan |

## Struktur

```
MANGKUNEGARAN-RUN-2027/
├── index.html
├── form.html
├── success.html
├── admin.html
├── admin-dashboard.html
├── assets/
│   ├── image/          # banner, logo, ikon, QRIS, panduan jersey
│   ├── fonts/          # Inter (400–800, lokal)
│   ├── css/            # style.css, admin.css, fonts.css
│   ├── js/             # form.js, admin-login.js, admin-dashboard.js, script.js
│   └── vendor/js/      # tailwindcss.js + supabase.min.js (lokal, offline-ready)
├── supabase/
│   ├── config.js       # URL + anon key (aman untuk frontend)
│   ├── client.js       # singleton client + penerjemah error
│   ├── schema.sql      # skema lengkap (instalasi baru)
│   └── fix-schema.sql  # perbaikan cepat untuk project yang sudah ada
└── docs/
    ├── PANDUAN-INSTALASI.md
    ├── PANDUAN-ADMIN.md
    ├── PANDUAN-VERIFIKASI-PEMBAYARAN.md
    └── BUG-FIXED.md
```

## Alur Sistem

```
Peserta                    Supabase                      Admin
───────                    ────────                      ─────
Isi form 3 langkah  →  INSERT participants
                        (nomor registrasi otomatis
                         dari trigger database)
Upload bukti bayar   →  Storage bucket PRIVATE
                        payment-proofs/proofs/…
                        status = "pending"
                        (Menunggu Verifikasi)
                                     ←  Login admin (Auth + role admin)
                                     ←  Lihat daftar peserta
                                     ←  Lihat / perbesar / unduh bukti
                                     ←  VERIFIKASI  → status "verified"
                                         atau TOLAK + catatan → "rejected"
```

Status pembayaran (4):

| Status | Arti |
| --- | --- |
| `unpaid` | Belum Membayar (belum unggah bukti) |
| `pending` | Menunggu Verifikasi (bukti sudah diunggah) |
| `verified` | Pembayaran Berhasil (diverifikasi admin) |
| `rejected` | Pembayaran Ditolak (dengan catatan admin) |

## Setup Cepat

1. Buka Supabase dashboard → **SQL Editor** → jalankan `supabase/schema.sql`
   (atau `supabase/fix-schema.sql` bila project sudah berjalan).
2. Pastikan `supabase/config.js` berisi URL & anon key project Anda
   (project aktif sudah terisi).
3. Buat akun admin: **Authentication → Users → Add user** (auto-confirm),
   lalu jalankan SQL pemberian role admin (lihat `docs/PANDUAN-ADMIN.md`).
4. Unggah seluruh folder ke hosting statis (Netlify/Vercel/shared hosting/
   nginx) — tidak ada build step.

Detail lengkap: `docs/PANDUAN-INSTALASI.md`.

## Keamanan

- Password admin di-hash & dikelola Supabase Auth (bukan plaintext).
- RLS: peserta hanya bisa INSERT; hanya admin dapat SELECT/UPDATE.
- Bucket `payment-proofs` PRIVATE — hanya admin dapat membaca (signed URL 5 menit).
- Upload dibatasi: folder `proofs/`, MIME JPG/PNG/WEBP, maks 5 MB,
  nama file polos (anti path-traversal), deteksi signature file di browser.
- Tidak ada service-role key di frontend.
- Seluruh teks peserta di-escape (anti-XSS) di dashboard admin.

## Kredit

Desain & branding mengikuti rekonstruksi halaman Reg+ (Sisiplus by Katadata)
untuk keperluan event Mangkunegaran Run 2027. Tailwind CSS (MIT), Inter (SIL OFL).
