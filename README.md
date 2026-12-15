# Dashboard Cloudflare Pages dan bot Yupra

Admin mengelola jawaban di Cloudflare Pages. D1 menyimpan daftar kata kunci untuk setiap server. Bot menghubungi Pages lewat HTTPS kira-kira setiap 15 detik dan menerapkan perubahan ke MongoDB. Bot tetap memakai aturan terakhir ketika Cloudflare atau jaringan sedang offline.

## Cloudflare Pages

1. Hubungkan repo GitHub ke proyek **Pages**. Untuk repo bot lengkap, set **Root directory** ke `src/dashboard`. Untuk repo khusus dashboard, masukkan isi folder ini (termasuk `functions/`, `lib/`, `public/`, dan `schema.sql`) dan biarkan root kosong. Pilih preset **None**, build command kosong, dan **Build output directory** `public`.
2. Buat D1 database (misalnya `valoriaticket-dashboard`). Buka **D1 → database tersebut → Console**, lalu jalankan perintah di `schema.sql` secara berurutan. Untuk perintah `CREATE TRIGGER`, sertakan seluruh blok hingga `END;`. Jika sudah menggunakan Wrangler dengan binding database yang sama, file ini juga bisa diterapkan dengan `npx wrangler d1 execute valoriaticket-dashboard --remote --file=./schema.sql` dari folder dashboard. Skema dapat dijalankan ulang.
3. Jalankan juga `accounts.sql` di D1 yang sama sebelum deploy. Secret login lama menjadi Owner. Buat Admin lewat Akun Admin. Sesi lama perlu login ulang. Di proyek Pages, buka **Settings → Bindings**, pilih environment **Production** dan tambahkan **D1 database** dengan nama binding persis `DB`. Pilih database tadi.
4. Di **Settings → Variables and Secrets** untuk **Production**, isi secret `ADMIN_USERNAME` dan `ADMIN_PASSWORD` untuk login admin serta `BOT_SYNC_TOKEN` untuk autentikasi bot. Salin token sinkronisasi dari file `.env` bot. Untuk instalasi baru yang hanya punya template, buat token acak sendiri (misalnya 32 byte acak) dan simpan nilai yang sama di kedua sisi. Token Discord dan URI MongoDB cukup disimpan di Yupra.
5. Deploy ulang Pages agar bindings dan secrets aktif. Salin origin HTTPS deployment produksi, misalnya `https://nama-proyek.pages.dev`. Bila memakai preview, gunakan D1 dan secrets pengujian terpisah.

## Bot di Yupra

1. Upload proyek bot beserta `.env` ke direktori yang berisi `index.js`. Gunakan Node.js 22.13+ atau 24. Pada instalasi baru, salin `.env.example` ke `.env` dan isi kredensial bot serta MongoDB.
2. Isi dua pengaturan berikut di `.env`. `DASHBOARD_URL` adalah URL Pages tanpa `/dashboard`. Token harus persis sama seperti secret di Pages.

```dotenv
DASHBOARD_URL=https://nama-proyek.pages.dev
BOT_SYNC_TOKEN=<token sinkronisasi yang sama dengan Cloudflare>
```

3. Pasang dependensi dengan `npm ci`, lalu jalankan `npm start` atau restart bot. Sinkronisasi berjalan lewat koneksi keluar. Host, port 6010, URL HTTPS publik Yupra, dan `BOT_API_ORIGIN` tidak diperlukan untuk dashboard ini.
4. Buka URL Pages dan login. Server Discord muncul setelah bot tersambung. Pada sinkronisasi pertama bot mengimpor aturan MongoDB jika D1 belum memiliki aturan untuk server tersebut. Daftar kosong tetap kosong. Setelah itu edit aturan melalui Pages. Dashboard lokal untuk mengedit MongoDB hanya tersedia ketika `DASHBOARD_URL` kosong.
5. Ubah satu jawaban. Setelah bot menyimpan aturan ke MongoDB, laporan berikutnya menampilkan **Aturan sudah diterapkan** untuk server itu. Saat bot offline, edit tetap tersimpan di D1 dan akan diterapkan setelah bot tersambung kembali.

## Transkrip dan pengecekan

`TRANSCRIPT_VIEWER_BASE_URL` hanya untuk viewer transkrip yang punya alamat publik sendiri. Biarkan kosong jika hanya memakai Pages. Pada mode ini, arsip HTML dan tautan pesan Discord tetap tersedia sesuai pengaturan tiket.

Jika dashboard menunggu koneksi pertama, cek log bot di Yupra. HTTP 401 dari endpoint sinkronisasi berarti token ditolak. Untuk HTTP 500/503, periksa binding `DB`, skema D1, secrets, dan apakah perubahan sudah di-deploy ke Production. Status offline muncul setelah satu menit tanpa laporan baru.

[Dokumentasi D1 dan secrets untuk Pages Functions](https://developers.cloudflare.com/pages/functions/bindings/)
