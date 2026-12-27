# StokIn

PWA inventaris untuk UMKM. Jalankan `python -m http.server 8071 --bind 127.0.0.1` di folder proyek dan buka http://127.0.0.1:8071/ . Untuk HP gunakan hosting HTTPS. Publikasikan index.html, app.js, style.css, config.js, manifest.webmanifest, sw.js dan folder icons dalam direktori yang sama. Naikkan versi CACHE di sw.js setiap kali mengubah aset.

## Panduan singkat

1. Pilih **Coba demo tanpa daftar** untuk melihat Warung Melati. Ini data contoh di browser sendiri. **Akun → Reset demo** mengembalikan kondisi awal. Mode **Buka stok lokal** menggunakan penyimpanan lokal lama dan tidak disinkronkan.
2. Di **Barang**, tambah barang, ketik kategori, masukkan satuan, jumlah awal, minimum dan target yang lebih besar dari minimum. Harga beli dan jual per satuan bersifat opsional. Perubahan jumlah lewat Edit masuk sebagai koreksi.
3. Gunakan **Transaksi** untuk barang masuk atau keluar. Contoh demo, keluarkan 9 pak beras dari 12 pak. Periksa sisa 3 di **Beranda** dan saran beli 15 pak untuk mencapai 18. Tombol jumlah membuka formulir penerimaan saat belanja tiba. WhatsApp membuka teks untuk ditinjau sebelum dikirim.
4. Di **Riwayat**, pilih tanggal untuk melihat atau mengunduh transaksi. CSV barang mencakup semua barang. Cetak / PDF memakai dialog cetak browser untuk tampilan saat ini. Gunakan **Akun → Unduh JSON** untuk cadangan lengkap. Impor mengganti seluruh data mode aktif setelah konfirmasi.
5. Demo dan mode lokal bisa dibuka kembali tanpa internet setelah service worker siap. Mode akun memerlukan internet untuk memuat pustaka autentikasi dan masuk. Jika koneksi putus saat akun terbuka, perubahan tersimpan di browser dan dicoba kembali saat online. Jangan hapus penyimpanan browser sebelum sinkron selesai. Jika terjadi konflik, unduh JSON, muat versi server lalu catat kembali perubahan yang diperlukan. Tidak ada penggabungan otomatis.
6. Di perangkat bersama, keluar setelah sinkron. Mode lokal, demo, dan perubahan tertunda tidak dienkripsi di browser. Jangan gunakan data sensitif. Daftar belanja dibagikan hanya setelah pengguna memilih penerima dan mengirim di WhatsApp.

## Mengaktifkan akun dan Supabase

- Gunakan proyek khusus StokIn. Sebelum memperbarui instalasi lama, ekspor JSON dan cadangkan tabel lama. Tutup aplikasi lama di perangkat lain.
- Jalankan seluruh `supabase_schema.sql` di SQL Editor sebagai administrator. Skrip ini mencabut akses API anon dan authenticated ke tabel lama public.items dan public.categories, tanpa menghapus barisnya. Jangan gunakan langsung di proyek yang memakai kedua tabel tersebut untuk aplikasi lain.
- Data lama tidak otomatis diberikan ke pengguna baru. Verifikasi pemilik sebelum mengimpor cadangan ke akun yang benar. Jangan mengimpor gabungan stok beberapa usaha ke satu akun. Data contoh lama yang tersimpan lokal mungkin masih muncul di mode lokal.
- Periksa URL dan publishable key di config.js. Jangan gunakan service_role atau secret key. Aktifkan autentikasi Email di Supabase Auth, atur Site URL dan daftar redirect sesuai URL aplikasi (termasuk jalur index.html bila dipakai). Uji daftar, konfirmasi email, masuk, pemulihan kata sandi dan keluar.
- Setiap akun memiliki satu baris stokin_inventory dengan RLS. Dokumen JSON berisi barang, kategori dan riwayat. Aplikasi memeriksa revisi saat menulis. Realtime memberi tahu perangkat lain. Desain ini untuk inventaris kecil, seluruh dokumen dikirim ulang ketika berubah dan dibatasi kapasitas localStorage.
- Verifikasi dengan dua perangkat pada satu akun, lalu akun berbeda. Periksa status tersinkron dan pastikan akun lain tidak melihat stok tersebut. Kunci publik aplikasi tidak dapat menjalankan migrasi SQL.

## Pengujian

Jalankan server lokal di port 8071. Dengan Python Playwright dan Chromium terpasang, jalankan `python smoke.py`. Tes memblokir permintaan HTTPS eksternal dan menyimulasikan server untuk menguji konflik serta pemulihan koneksi. Tes ini tidak menguji pengiriman email atau Supabase produksi.

## Persetujuan langganan StokIn

Harga langganan StokIn adalah Rp49.000 per pengguna per bulan. Mode demo dan penyimpanan lokal tetap dapat dibuka tanpa berlangganan. Pembayaran berlaku untuk akun cloud, dengan perpanjangan manual.

### Persiapan

1. Cadangkan database dan jalankan seluruh `supabase_schema.sql` terbaru di SQL Editor **sebelum** menerbitkan aplikasi baru. Semua akun yang sudah ada saat migrasi pertama diberi akses tanpa tanggal akhir. Menjalankan ulang skrip tidak menyetujui ulang akun yang sudah tercatat. Tabel lama tetap tersimpan.
2. Periksa pengaturan konfirmasi email dan alamat kembali Netlify di Supabase Auth. Terbitkan versi web baru berikut sw.js. Sebelum migrasi, pendaftaran web baru ditunda dan akun lama tetap memakai skema lama. Pembatasan langganan di server baru berlaku setelah migrasi.
3. Pengguna mendaftar dengan email dan kata sandi sendiri. Setelah pendaftaran, StokIn membuka draf WhatsApp ke Guntur. Jika browser memblokir jendela, tekan tombol WhatsApp di halaman aktivasi. Pengguna memeriksa dan mengirim sendiri pesannya. Admin tidak memerlukan kata sandi, OTP atau tautan konfirmasi pengguna.

### Menerima pembayaran sebagai admin

1. Di Supabase → Authentication → Users, cocokkan email dan pastikan sudah terkonfirmasi. Di Table Editor → stokin_access, cari email yang sama. Salin owner_id dan cocokkan dengan ID pengguna. Periksa valid_until. Jika active benar dan valid_until kosong, akun lama sudah aktif tanpa batas waktu.
2. Sepakati nominal dan petunjuk pembayaran di WhatsApp. Cocokkan transaksi masuk dengan catatan rekening sebelum mengaktifkan akses. Gunakan kode transaksi unik tanpa data pribadi sebagai referensi.
3. Di Table Editor → stokin_payments → Insert row, isi owner_id dengan ID tadi dan reference dengan kode transaksi. Biarkan approved_at memakai nilai bawaan. Simpan sekali. Jangan mengubah active secara manual untuk aktivasi pelanggan baru.
4. Periksa valid_until di stokin_access. Periode satu bulan kalender dihitung di zona Asia/Jakarta dari waktu persetujuan atau dari akhir masa aktif jika diperpanjang lebih awal. Referensi duplikat ditolak. Menghapus catatan pembayaran tidak membatalkan periode yang sudah diberikan.
5. Minta pengguna masuk atau menekan Cek status aktivasi. Jika masa berlangganan habis, akses database ditutup. Data tetap tersimpan untuk perpanjangan. Tidak ada penagihan otomatis. Salinan browser yang sudah tersimpan tidak dihapus dari jarak jauh.

### Uji migrasi

`test_access.sql` hanya untuk cluster PostgreSQL sementara yang kosong dengan wal_level=logical. Skrip membuat tiruan peran dan skema auth. Jangan jalankan skrip tes di Supabase produksi.

## Dashboard admin

Masuk dari tautan **Masuk admin** di halaman depan, atau buka `/admin.html` di hosting yang sama. Untuk pengujian lokal gunakan http://127.0.0.1:8071/admin.html . Sertakan admin.html, admin.js, dan admin.css saat menerbitkan situs. Admin memerlukan internet. Sesi admin terpisah dari sesi toko dan hanya disimpan di memori tab.

### Menetapkan admin pertama

1. Gunakan akun Supabase Auth StokIn milik pengelola dengan email terverifikasi. Akun ini tidak perlu membeli langganan untuk mengelola pelanggan. Pastikan alamat dan identitas pemilik akun benar di Authentication → Users. Salin **User UID**.
2. Jalankan seluruh `supabase_schema.sql` terbaru melalui SQL Editor sebagai pemilik proyek. Tidak ada akun yang otomatis menjadi admin.
3. Ganti `UID_ADMIN` dengan UUID akun pengelola dan jalankan perintah berikut hanya di SQL Editor. Hasilnya harus memuat UID akun yang dimaksud. Jika kosong, periksa UID, konfirmasi email, atau apakah akun sudah terdaftar di stokin_admins.

```sql
insert into public.stokin_admins (owner_id)
select id from auth.users
where id = 'UID_ADMIN'::uuid and email_confirmed_at is not null
on conflict do nothing
returning owner_id;
```

Untuk mencabut hak admin, hapus hanya baris UID tersebut di Table Editor → stokin_admins. Hak diperiksa kembali di server setiap kali data dimuat atau tindakan dikirim. Admin tidak dapat memberi hak admin dari dashboard. Jangan membagikan kata sandi, OTP atau kunci rahasia.

### Mengelola pelanggan

- **Konfirmasi** atau **Perpanjang** mencatat pembayaran Rp49.000 setelah admin mengecek mutasi rekening dan mengisi referensi unik. Satu pembayaran menambah satu bulan. Jika jaringan terputus, cek riwayat dan gunakan referensi yang sama saat mencoba lagi. Jangan masukkan pembayaran yang sama melalui Table Editor dan dashboard.
- **Menunggu** berarti akun belum aktif, bukan bukti bahwa pelanggan sudah membayar. Email harus terverifikasi sebelum pembayaran bisa dikonfirmasi. Akun lama tanpa tanggal akhir tidak ditagih. Akun admin tidak ditampilkan dalam daftar pelanggan.
- **Tolak** menunda aktivasi sampai dipulihkan dengan **Tinjau kembali**. **Nonaktifkan** memblokir akses cloud tanpa menghapus stok atau menghentikan waktu langganan. **Pulihkan** mencabut pembatasan tanpa menambah periode langganan.
- **Ingatkan** membuka draf WhatsApp untuk akun dengan tanggal akhir. Masukkan nomor pelanggan dari percakapan yang benar dan periksa sebelum mengirim. Nomor tidak disimpan oleh dashboard.
- Rekap berdasarkan bulan persetujuan WIB, dihitung dari jumlah catatan pembayaran dalam database dikali Rp49.000. Bukan hasil rekonsiliasi bank. Filter email tidak mengubah rekap bulanan. Riwayat tindakan tersimpan di stokin_admin_log untuk pemilik proyek.
- Jalankan `python test_admin.py` untuk pengujian browser dengan layanan tiruan. Uji hak akses PostgreSQL memakai `test_access.sql` di cluster sementara kosong saja.
