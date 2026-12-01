# DasboardSAPA

Demo dashboard DSS untuk memantau tugas toko dan mencoba alur impor snapshot dengan CSV sintetis. Website ini berdiri sendiri dan memiliki repositori sendiri.

## Jalankan lokal

Gunakan Node.js 24 dan npm.

```sh
npm ci
npm run dev
```

Buka [localhost:3000](http://localhost:3000). Dari Monitoring, pilih **Unggah CSV** dan unduh **contoh 5→7**. Pilih file tersebut, gunakan jam demo 11.00 WIB, dan centang **Snapshot lengkap untuk semua toko demo**. Setelah pratinjau, klik **Terapkan ke monitoring demo**. Antrean menjadi tujuh tugas. Dua shipment lama tetap tercatat dengan visibilitas **Tidak terlihat**.

CSV demo mendukung header persis `shipment_id,store_code,sla`, UTF-8, dan maksimal 1 MB serta 5.000 baris. Gunakan ID shipment sintetis `SHP-DEMO-001` dan kode toko `T-DEMO-01` sampai `T-DEMO-03`. Nilai SLA adalah `>45 menit`, `>1 jam`, atau `>12 jam`. Jangan unggah CSV perusahaan, CSV kontak November, atau file berisi data pribadi.

Data unggahan diproses di browser dan direset ketika halaman dimuat ulang. Pemantauan, laporan, dan riwayat impor pada demo tidak terhubung ke FormLaporan atau Supabase. Integrasi live memerlukan import transaksional di backend, autentikasi DSS, akses per region, serta pengujian isolasi sesuai PRD TimSAPA.

## Pemeriksaan

```sh
npm run lint
npm test
npm run build
npm run typecheck
```

Untuk hosting Vercel sebagai demo, impor repositori ini sebagai aplikasi Next.js dan gunakan direktori akar repositori.
