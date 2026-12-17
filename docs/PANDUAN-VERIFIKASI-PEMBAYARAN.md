# Panduan Upload & Verifikasi Bukti Pembayaran

Dokumen alur teknis end-to-end untuk peserta dan admin, sesuai implementasi
final (semua tahap telah diuji).

---

## A. Alur Peserta

### 1. Mengisi formulir (3 langkah)

1. **Data Diri** — nama, email, WhatsApp (format 08…/62…), jenis kelamin,
   tanggal lahir, kewarganegaraan, kota, alamat, ukuran jersey.
   Validasi langsung per-kolom dengan pesan bahasa Indonesia.
2. **Kategori & Pembayaran** — pilih 5K/10K/21K (validasi usia minimum
   otomatis: 12/14/16 tahun per tanggal event 18 April 2027).
   Panel harga menghitung: tiket + biaya layanan Rp 5.000.
   Pindai QRIS pada halaman, lalu isi nomor referensi transaksi dan
   unggah bukti pembayaran (screenshot/foto transfer).
3. **Tinjauan Akhir** — periksa ringkasan + centang 3 pernyataan →
   **Konfirmasi Pendaftaran**.

### 2. Aturan file bukti pembayaran

| Aturan | Nilai |
| --- | --- |
| Format | JPG, JPEG, PNG, WEBP |
| Ukuran | 5 KB – 5 MB |
| Validasi browser | MIME + ekstensi + **signature file** (magic bytes) |
| Validasi server | policy Supabase Storage: folder `proofs/`, MIME gambar, ≤5 MB, nama file polos |

File `.txt`/`.pdf`/file gambar palsu (signature tidak cocok) ditolak
sebelum terkirim.

### 3. Apa yang terjadi saat "Konfirmasi Pendaftaran"

1. Form mengunggah bukti ke bucket **PRIVATE** Supabase Storage
   → tersimpan sebagai `payment-proofs/proofs/proof-<id-unik>.<ext>`
   (nama file acak — nama file asli peserta TIDAK dipakai).
2. Data peserta di-INSERT ke tabel `participants`; **nomor registrasi
   unik dibuat trigger database** (`MNRN27-YYYYMM-00001`).
3. Status awal: `pending` (Menunggu Verifikasi).
4. Halaman sukses menampilkan nomor registrasi — **hanya jika langkah 1–2
   berhasil**. Bila gagal (mis. koneksi/jaringan), pesan error jelas
   ditampilkan dengan tombol coba lagi; tidak pernah ada "sukses palsu".
5. Bukti lama tidak tertimpa: upload memakai nama file unik
   (upsert=false) sehingga penggantian tidak menghapus file sebelumnya.

## B. Alur Admin (verifikasi)

1. Login admin (`admin.html`) → dashboard.
2. Statistik menampilkan siapa yang sudah mengunggah bukti.
3. Klik peserta → modal detail → bukti pembayaran otomatis dimuat
   (signed URL 5 menit, hanya admin).
4. **Perbesar** untuk membaca nominal/tanggal → **Unduh** untuk arsip.
5. **Verifikasi (Berhasil)** bila nominal sesuai total tagihan.
6. **Tolak** + catatan wajib bila tidak sesuai — catatan tersimpan di
   kolom `admin_note` sebagai alasan untuk peserta.
7. **Kembalikan ke Menunggu** bila perlu pemeriksaan ulang.
8. Statistik, tabel, dan total nominal ter-update seketika.

## C. Keamanan Upload (implementasi)

| Ancaman | Mitigasi |
| --- | --- |
| File bukan gambar | MIME + ekstensi + magic bytes di browser; content-type + MIME whitelist di policy storage |
| Path traversal (`../../etc/passwd`) | Nama file server acak `proof-*`; policy regex `^proofs/[A-Za-z0-9._-]+$` |
| Script upload (SVG/PHP) | Hanya MIME gambar raster; file disimpan di bucket (bukan di web root yang dieksekusi) |
| Oversize | ≤5 MB dicek browser + policy storage |
| Enumerasi file peserta lain | Bucket PRIVATE; hanya admin boleh SELECT policy; akses baca via signed URL berumur 5 menit |
| Benturan nama file | Nama unik timestamp+random; upsert=false |
| Bukti hilang saat upload ulang | File baru dibuat terpisah — file lama tetap ada |

## D. Jejak Audit di Database

Kolom di tabel `participants` yang terisi otomatis:

| Kolom | Isi |
| --- | --- |
| `nomor_registrasi` | unik, dari trigger (peserta melihatnya di halaman sukses) |
| `payment_status` | `pending` saat upload; `verified`/`rejected` oleh admin |
| `admin_note` | catatan penolakan (wajib saat menolak) |
| `verified_at` | waktu verifikasi/penolakan |
| `verified_by` | ID admin yang memproses (uuid → profiles) |
| `updated_at` | otomatis di tiap update |
