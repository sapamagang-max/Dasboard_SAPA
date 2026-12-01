# DasboardSAPA

Portal monitoring dan impor untuk Digital Store Support. Pengguna melihat kiriman serta laporan toko di region penugasannya. Portal memperbarui halaman aktif setiap 30 detik.

## Menjalankan aplikasi

Gunakan Node.js 24 dan jalankan `npm ci`. Salin `.env.example` ke `.env.local` dan isi URL proyek Supabase serta publishable key yang juga dipakai FormLaporan. Jalankan `npm run dev`. Pada Vercel, gunakan direktori akar repositori dan tetapkan kedua variabel sebelum build.

## Database dan akses

Beranda DasboardSAPA terbuka bagi pengunjung. Petugas tanpa sesi memilih **Buka ruang kerja petugas** dan meminta tautan verifikasi di `/akses`. Data monitoring dan impor tersedia sesuai penugasan Supabase.

Migrasi di `supabase/migrations` adalah kontrak kedua portal. Uji dengan `npm test` sebelum penerapan. Pada proyek produksi, periksa target dan cadangan yang dapat dipulihkan serta dapatkan persetujuan untuk migrasi. Daftarkan origin kedua portal di redirect URL Supabase Auth.

Admin mengundang masing-masing petugas melalui Supabase Auth. Setelah undangan dibuat, tetapkan UUID akun ke `sapa_ops.assignment` menggunakan koneksi admin. Kolom `role_name` menerima `importer` untuk unggah dan monitoring region, `dss` untuk membaca region, atau `store` untuk melaporkan satu toko. Kolom `scope` harus sama persis dengan nilai regional atau kode toko pada sumber. Untuk peran DSS, kelola cakupan aktif melalui tabel privat berikut.

Di Table Editor Supabase, pilih skema `sapa_ops` lalu tabel `dss_coverage`. Tambahkan satu baris per UUID petugas, region, dan cabang. Isi cabang dengan nama persis dari sumber atau string kosong untuk seluruh region. Penghapusan baris terakhir mencabut akses baca DSS. Saat anggota keluar, hapus penugasannya di `assignment` untuk mencabut seluruh akses portal dan cakupannya. Laporan terdahulu tetap tercatat.

## Impor dan verifikasi

1. Masuk sebagai importer, pilih CSV UTF-8 untuk satu region, dan isi tanggal serta jam pengambilan dalam WIB.
2. Centang snapshot lengkap hanya bila ekspor mencakup seluruh region. Periksa jumlah shipment unik pada pratinjau sebelum mengonfirmasi.
3. Periksa waktu capture dan jumlah yang tersimpan di **Shipment dari sumber**. Hanya kolom operasional yang dikirim. Nama pelanggan dan nomor kontak disisihkan.
4. **Tugas pelaporan** menampilkan kewajiban per tanggal. Cutoff awal 21.00 WIB dapat diatur admin pada `sapa_ops.policy`. Capture mulai cutoff memperbarui data sumber tanpa membuat tugas baru. Pengiriman yang hilang dari snapshot lengkap tetap memiliki riwayat.
5. Bila koneksi terputus, impor ulang file dengan waktu capture dan pilihan kelengkapan yang sama. Database menolak konflik isi atau perubahan dari snapshot yang lebih tua.

CSV maksimal 10 MB dan 50.000 baris. Shipment ID dipertahankan sebagai teks. Kolom wajib adalah `shipment_id`, `store_code`, `store_name`, `branch`, `regional`, `status`, `sla_category`, dan `ship_date`. Jenis toko DS/REG menunggu master yang disetujui.

Jalankan `npm run lint`, `npm test`, `npm run build`, dan `npm run typecheck`. Tes PostgreSQL lokal mencakup pembatasan antarperan dan toko, retry, konflik snapshot, penyimpanan setelah cutoff, serta rollback satu batch laporan.
