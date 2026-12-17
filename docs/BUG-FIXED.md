# Daftar Bug yang Ditemukan & Diperbaiki

Audit menyeluruh terhadap proyek hasil unggahan, beserta perbaikan yang
sudah diterapkan dan diverifikasi. Semua nomor mengacu pada perilaku nyata
yang ditemukan saat menguji project Supabase yang aktif terpasang di
`supabase/config.js`.

---

## BUG FATAL

### B-01 · Data peserta tidak tersimpan, tapi peserta dianggap sukses

- **Gejala**: form menampilkan countdown 3 menit lalu redirect ke
  `success.html` "Pendaftaran Diterima" — padahal INSERT ke tabel
  `participants` gagal.
- **Akar masalah**: dua lapis:
  1. **GRANT privileges untuk role `anon`/`authenticated` tidak pernah
     dijalankan** — dibuktikan dengan probe langsung: `POST /rest/v1/participants`
     mengembalikan `HTTP 401 {"code":"42501","message":"permission denied for table participants"}`
     (hint dari PostgREST: `GRANT INSERT ON public.participants TO anon;`).
  2. Kode lama memanggil `submitToSupabase()` **setelah** countdown selesai
     dan **tidak memblokir redirect** — error 401 ditelan (`console.error`
     saja) lalu `window.location.replace("success.html")` tetap jalan.
- **Perbaikan**:
  - `supabase/fix-schema.sql` bagian G: `grant select, insert, update on
    public.participants to anon, authenticated;` (dst).
  - `assets/js/form.js`: submit → upload bukti → INSERT → **hanya bila
    sukses** sessionStorage diisi dan redirect ke success.html; kegagalan
    menampilkan pesan error merah + tombol coba lagi, tombol submit
    diaktifkan kembali.
- **Status**: diperbaiki + terverifikasi (browser nyata menampilkan
  pesan error jujur ketika kolom belum ada, dan langsung tersimpan setelah
  fix-schema dijalankan — lihat B-02/B-03).

### B-02 · Skema database tidak lengkap untuk fitur yang diminta

- **Gejala**: INSERT gagal `column participants.nomor_registrasi does not
  exist` (42703) saat pengujian — kolom belum pernah dibuat.
- **Perbaikan**: `schema.sql`/`fix-schema.sql` menambahkan
  `nomor_registrasi` (UNIQUE + trigger `MNRN27-YYYYMM-00001`), `admin_note`,
  `verified_at`, `verified_by`; status pembayaran ditambah `unpaid`
  (4 status lengkap: unpaid/pending/verified/rejected); index tambahan.

### B-03 · Nomor registrasi dibuat di JavaScript

- **Gejala**: versi lama membuat `orderId = "MNRN-" + Date.now()` di
  browser — tidak unik antar peserta serentak, tidak tersimpan di DB,
  dan bisa dimanipulasi peserta.
- **Perbaikan**: nomor registrasi di-generate **trigger database**
  (`assign_registration_number()`) dengan retry saat unik-bentrok;
  halaman sukses membaca nomor dari INSERT response.

### B-04 · Upload bukti pembayaran tanpa validasi server

- **Gejala**: policy lama `payment_proofs_insert_public` menerima file
  APA PUN (tipe/ukuran tak dibatasi) ke bucket; hanya kebetulan MIME
  dicek di browser (mudah dilewati via curl/API langsung — terbukti:
  probe anon berhasil mengunggah `probe-test.txt`).
- **Perbaikan**: policy baru membatasi: bucket `payment-proofs`,
  folder pertama `proofs`, nama `^proofs/[A-Za-z0-9._-]+$`,
  MIME ∈ {jpeg,jpg,png,webp}, ukuran ≤ 5 MB (dicek dari metadata object).
  File probe pengujian di bucket tidak dapat dihapus tanpa admin
  (policy delete hanya admin) — jalankan perintah pembersih kecil di
  SQL Editor bila perlu (lihat bagian "Pembersihan artefak pengujian").

### B-05 · Countdown 3 menit memblokir penyimpanan data

- **Gejala**: versi lama MENUNGGU 3 menit penuh sebelum mulai mengirim
  data — bila peserta menutup tab, seluruh pendaftaran hilang.
- **Perbaikan**: submit langsung mengirim; loading cinematic hanya
  selama transaksi nyata (upload + insert, umumnya beberapa detik).

## BUG Fungsional & UX

### B-06 · success.html menampilkan "sukses" dari sessionStorage saja

- **Gejala**: halaman sukses membaca `sessionStorage` dan menampilkan
  konfirmasi walaupun data gagal tersimpan (dan sebaliknya kosong saat
  dibuka ulang).
- **Perbaikan**: sessionStorage hanya diisi oleh `form.js` setelah INSERT
  sukses; success.html kini juga menampilkan nomor registrasi resmi dari
  database + waktu tersimpan, dan state "data tidak ditemukan" yang jelas.

### B-07 · Validasi WhatsApp longgar

- **Gejala**: pattern lama `[0-9+() -]{8,20}` menerima `+() -+()`.
- **Perbaikan**: validasi ketat format Indonesia (`08…`, `62…`, `+62…`)
  + normalisasi sebelum disimpan; pesan contoh "081234567890".

### B-08 · Tidak ada validasi email/umur/… yang terstruktur

- **Gejala**: versi lama memakai `checkValidity()` native + `alert()`;
  umur hanya dicek via `alert` saat ganti tanggal.
- **Perbaikan**: pesan error per-kolom inline (bahasa Indonesia),
  validasi email regex, umia vs kategori dengan pesan spesifik
  ("Usia Anda (10 tahun) belum memenuhi…"), dan bukti pembayaran
  diperiksa MIME+ekstensi+ukuran+magic bytes.

### B-09 · Dashboard admin: status hanya 3, tanpa "Belum Membayar", tanpa catatan penolakan, tanpa total uang

- **Perbaikan**: 4 status lengkap + filter; kolom nomor registrasi di
  tabel; statistik nominal verified (Rp); tombol Perbesar (lightbox) dan
  Unduh; catatan wajib saat menolak; jejak audit `verified_at/by`.

### B-10 · `updatePrice()` tidak ter-expose → onchange radio mati

- **Gejala**: radio kategori memanggil `onchange="updatePrice()"` inline
  sementara fungsi dideklarasikan di dalam IIFE → `ReferenceError`
  (ditemukan saat QA browser).
- **Perbaikan**: `window.updatePrice = updatePrice` di `form.js`.

### B-11 · Empty-state dashboard menyisakan baris DOM lama

- **Gejala**: saat hasil filter kosong, `renderTable()` return tanpa
  mengosongkan `tbody` — baris lama masih di DOM (invisible) dan
  berisiko salah saat filter diganti.
- **Perbaikan**: `elTbody.innerHTML = ""` sebelum menampilkan empty state.

### B-12 · Tabel dashboard meluas di layar sempit (horizontal scroll halaman)

- **Gejala**: pada 390px, `.ptable` 631px → scroll horizontal halaman.
- **Perbaikan**: `overflow-x: visible` untuk `.table-wrap` pada
  breakpoint mobile; layout tabel berubah menjadi kartu per peserta.

### B-13 · Ketergantungan CDN

- **Gejala**: `supabase.min.js` dimuat dari jsdelivr → situs mati
  bila CDN tak terjangkau; tailwind sudah lokal.
- **Perbaikan**: `assets/vendor/js/supabase.min.js` (v2 UMD resmi)
  dimuat lokal di seluruh halaman yang membutuhkan.

### B-14 · Struktur folder & path aset tidak konsisten

- **Gejala**: `qris.png` tergeletak di root proyek; `assets/vendor/css/`
  hanya berisi `.gitkeep` kosong.
- **Perbaikan**: `qris.png` → `assets/image/qris.png` (referensi form
  diperbarui); folder kosong dihapus; seluruh path kini relatif dan
  terverifikasi ada (audit otomatis: SEMUA PATH ASSETS VALID).

### B-15 · Duplikasi blok form pada build (bug generator)

- **Gejala**: saat restrukturisasi, `form.html` sempat memuat dua blok
  `<section id="step1">` (form ganda) — tertangkap snapshot aksesibilitas
  browser sebelum dikirim.
- **Perbaikan**: generator skrip `scripts/build_form.py` dipangkas
  ulang; file final diverifikasi tunggal (1 form, 1 step1, 1 `</head>`).

## Penguatan keamanan (bukan bug tunggal, tapi hasil audit)

| # | Temuan | Perbaikan |
| --- | --- | --- |
| S-1 | Storage policy lama terbuka (siapa pun, file apa pun) | Policy ketat (folder/MIME/ukuran/nama) — B-04 |
| S-2 | `participants_insert_public` menerima semua nilai | `with check (payment_status in ('unpaid','pending') and kategori in ('5K','10K','21K'))` |
| S-3 | XSS di dashboard | `escapeHtml()` untuk semua output peserta (nama/email/referensi/dll) |
| S-4 | Tidak ada proteksi halaman admin di sisi UI | guardAccess 2 lapis (Auth session + role profiles) + redirect; RLS tetap penjaga utama |
| S-5 | Bukti pembayaran dapat di-Enumerasi publik | bucket PRIVATE + signed URL 5 menit + hanya admin (policy select) |
| S-6 | Nama file asli peserta dipakai sebagai nama penyimpanan | nama server acak `proof-<ts>-<rand>.<ext>` |
| S-7 | Service key berpotensi tertukar ke frontend | penjelasan & pemeriksaan config; hanya anon key |
| S-8 | Penolakan tanpa jejak | kolom `admin_note`, `verified_at`, `verified_by` |

## Pembersihan artefak pengujian di project Supabase aktif

Saat audit, file uji sengaja diunggah untuk membuktikan celah policy:
`payment-proofs/probe-test.txt` (root bucket, 3 byte) dan
`payment-proofs/proofs/probe-verify.jpg` (8 KB), serta satu user auth
uji `qa.probe.mnrun27@gmail.com` (email belum dikonfirmasi, tidak dapat
login). File tersebut **tidak dapat dihapus dengan anon key** (policy
delete = admin only) — bukti proteksi bekerja. Untuk membersihkan,
jalankan di SQL Editor:

```sql
-- hapus artefak uji (aman, tidak menyentuh data peserta)
delete from storage.objects
where bucket_id = 'payment-proofs'
  and name in ('probe-test.txt', 'proofs/probe-verify.jpg');
```

dan hapus user uji lewat **Authentication → Users** (cari
`qa.probe.mnrun27@gmail.com` → Delete user).
