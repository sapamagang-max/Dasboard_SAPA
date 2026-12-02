# DasboardSAPA

Portal produksi terbuka tanpa akun. Pengunjung memilih toko di FormSAPA. DasboardSAPA menampilkan monitoring dan menerima CSV melalui fungsi publik Supabase. Rute lama /akses mengarah ke beranda.

## Menjalankan aplikasi

Gunakan Node.js 24 dan jalankan `npm ci`. Salin `.env.example` ke `.env.local` dan isi URL proyek Supabase serta publishable key yang juga dipakai FormLaporan. Jalankan `npm run dev`. Pada Vercel, gunakan direktori akar repositori dan tetapkan kedua variabel sebelum build.

## Database dan akses

Migrasi di `supabase/migrations` menyediakan RPC publik untuk membaca monitoring, memilih toko, mengirim laporan, dan mengimpor CSV. Tabel internal tetap dikelola melalui Supabase.

## Impor dan verifikasi

1. Pilih CSV UTF-8 untuk satu region, dan isi tanggal serta jam pengambilan dalam WIB.
2. Centang snapshot lengkap hanya bila ekspor mencakup seluruh region. Periksa jumlah shipment unik pada pratinjau sebelum mengonfirmasi.
3. Periksa waktu capture dan jumlah yang tersimpan di **Shipment dari sumber**. Hanya kolom operasional yang dikirim. Nama pelanggan dan nomor kontak disisihkan.
4. **Tugas pelaporan** menampilkan kewajiban per tanggal. Cutoff awal 21.00 WIB dapat diatur admin pada `sapa_ops.policy`. Capture mulai cutoff memperbarui data sumber tanpa membuat tugas baru. Pengiriman yang hilang dari snapshot lengkap tetap memiliki riwayat.
5. Bila koneksi terputus, impor ulang file dengan waktu capture dan pilihan kelengkapan yang sama. Database menolak konflik isi atau perubahan dari snapshot yang lebih tua.

CSV maksimal 10 MB dan 50.000 baris. Shipment ID dipertahankan sebagai teks. Kolom wajib adalah `shipment_id`, `store_code`, `store_name`, `branch`, `regional`, `status`, `sla_category`, dan `ship_date`. Jenis toko DS/REG menunggu master yang disetujui.

Jalankan `npm run lint`, `npm test`, `npm run build`, dan `npm run typecheck`. Tes PostgreSQL lokal mencakup pembatasan antarperan dan toko, retry, konflik snapshot, penyimpanan setelah cutoff, serta rollback satu batch laporan.

### Pengaturan alasan keterlambatan
Menu **Alasan** membuka `/pengaturan`. Semua pengunjung dapat mengubah pilihan di FormSAPA tanpa akun. Tulis satu alasan per baris sesuai urutan dropdown. Laporan lama mempertahankan label saat dikirim. Jika dua orang menyimpan dari versi yang sama, perubahan kedua meminta pemuatan ulang untuk mencegah daftar tertimpa.
