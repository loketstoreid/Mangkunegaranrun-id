# Panduan Admin — Mangkunegaran Run 2027

Panduan untuk panitia/admin: membuat akun admin, login, dan operasional
dashboard harian.

---

## 1. Membuat Akun Admin (sekali saja)

### Langkah A — buat user auth

1. Supabase Dashboard → **Authentication** → **Users** → **Add user**.
2. Isi email (mis. `admin@mangkunegaranrun.id`) dan password kuat
   (≥10 karakter, kombinasi).
3. Centang **Auto Confirm User: YES** (agar bisa langsung login).
4. Klik **Create user**. Trigger otomatis membuat baris `profiles`
   dengan `role = 'user'`.

### Langkah B — naikkan role menjadi admin

**Cara 1 — Table Editor:**
Menu **Table Editor** → tabel `profiles` → cari baris email admin →
ubah kolom `role` dari `user` menjadi `admin` → Save.

**Cara 2 — SQL Editor (disarankan):**

```sql
update public.profiles
set role = 'admin'
where lower(email) = lower('admin@mangkunegaranrun.id');
```

> Keamanan: role TIDAK bisa diubah dari frontend. Hanya pemilik project
> Supabase (Anda) yang dapat melakukan ini. Tidak ada password default
> yang terpasang — password ditetapkan sendiri saat langkah A.

## 2. Login

1. Buka `admin.html`.
2. Masukkan email + password admin.
3. Berhasil → otomatis diarahkan ke `admin-dashboard.html`.
4. Gagal → pesan generik ("Email atau password salah") tanpa membocorkan
   apakah email terdaftar.
5. Akun benar tapi bukan admin → "Akun tidak memiliki hak akses admin."

Sesi login tersimpan di browser (auto-refresh token) dan berakhir otomatis;
saat itu dashboard me-redirect ke halaman login dengan pesan
"Sesi Anda telah berakhir".

## 3. Logout

Tombol **Keluar** di kanan atas dashboard menghapus sesi Supabase Auth
dan kembali ke halaman login. Selalu logout bila memakai komputer bersama.

## 4. Ringkasan Dashboard

Sidebar kiri menampilkan kartu statistik yang selalu sinkron dengan database:

| Kartu | Isi |
| --- | --- |
| Total Pendaftar | seluruh peserta tersimpan |
| Pembayaran Berhasil | jumlah + **total nominal Rp** (jumlah harga peserta verified) |
| Menunggu Verifikasi | bukti terunggah, belum dicek |
| Pembayaran Ditolak | ditolak + ada catatan |
| Belum Membayar | tidak mengunggah bukti |

## 5. Mencari & Memfilter Peserta

- **Kolom pencarian** (atas): nama, email, WhatsApp, nomor registrasi,
  nomor referensi, kota, kategori.
- **Filter Status**: Semua / Menunggu Verifikasi / Pembayaran Berhasil /
  Pembayaran Ditolak / Belum Membayar.
- **Filter Kategori**: Semua / 5K / 10K / 21K.
- Filter + pencarian dapat dikombinasikan.
- Tombol **Muat Ulang** mengambil data terbaru dari database.

## 6. Melihat Detail Peserta

Klik baris peserta (atau tombol **Detail**) → modal menampilkan seluruh
data pendaftaran: identitas, kategori, nomor registrasi, total, referensi,
waktu terdaftar, dan status.

## 7. Bukti Pembayaran

Di modal detail:

1. **Pratinjau otomatis** — gambar bukti diambil dari bucket PRIVATE
   melalui tautan ber-tanda-tangan (berlaku 5 menit; hanya admin).
2. **Perbesar** — klik tombol *Perbesar* (atau gambar) → lightbox penuh
   layar untuk membaca nominal, tanggal, dan detail transaksi.
   Tutup dengan × / klik luar / tombol ESC.
3. **Unduh** — menyimpan file dengan nama
   `bukti-bayar-<nomor-registrasi>.<ext>` untuk arsip panitia.

## 8. Verifikasi / Penolakan Pembayaran

Pada blok **Status Pembayaran** di modal:

- **Verifikasi (Berhasil)** — setelah bukti sesuai: status → `verified`,
  kolom `verified_at` + `verified_by` terisi otomatis (jejak audit).
- **Tolak** — **wajib mengisi catatan** (mis. "nominal tidak sesuai",
  "bukti tidak terbaca"). Status → `rejected`, catatan tersimpan pada
  kolom `admin_note`.
- **Kembalikan ke Menunggu** — bila perlu dicek ulang.

Setiap perubahan status langsung menulis ke database (RLS memastikan hanya
admin yang bisa), memperbarui tabel, statistik, dan nominal total.

### Alur kerja harian yang disarankan

1. Login → filter **Menunggu Verifikasi**.
2. Buka tiap peserta → perbesar bukti → croscek nominal QRIS dengan total.
3. Verifikasi yang benar; tolak + catatan untuk yang tidak sesuai.
4. Cek kartu **Pembayaran Berhasil** — nominal harus cocok dengan
   (jumlah peserta × harga kategori + Rp 5.000).

## 9. Batasan & Keamanan

- Dashboard hanya bisa SELECT/UPDATE — **tidak ada tombol hapus peserta**
  (mencegah hilangnya data); penghapusan bila benar-benar perlu dilakukan
  lewat SQL Editor dengan backup terlebih dahulu.
- Peserta tidak bisa mengakses halaman admin: halaman memeriksa sesi +
  role; bukan admin → di-logout otomatis dan diarahkan ke login.
- Semua teks peserta di-render dengan escaping — aman dari XSS.
