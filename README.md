# FINSIGHT Business Analytics — Vercel Edition

Aplikasi dashboard statis + Serverless API untuk Vercel. Akun dan catatan keuangan disimpan pada PostgreSQL (Neon), bukan SQLite lokal.

## Deploy
1. Buat database PostgreSQL di https://neon.tech dan salin connection string.
2. Unggah folder project ini ke repository GitHub.
3. Import repository tersebut di https://vercel.com/new.
4. Di Project Settings → Environment Variables, tambahkan:
   - `DATABASE_URL` = connection string Neon lengkap.
   - `JWT_SECRET` = string acak minimal 32 karakter.
5. Redeploy project. Buka domain Vercel dan coba registrasi.

Tabel database dibuat otomatis saat API pertama kali dipanggil. Tidak ada akun demo bawaan; pengguna membuat akun sendiri.

## Lokal
`npm install` lalu gunakan Vercel CLI (`npx vercel dev`) setelah mengisi `.env.local` dengan dua variabel di atas. `npm start` tidak digunakan karena aplikasi memakai fungsi serverless Vercel.

## Catatan
Jangan commit `.env.local` atau membagikan `DATABASE_URL` / `JWT_SECRET`. Untuk produksi, aktifkan backup database dan tambahkan verifikasi email serta reset password sebelum membuka pendaftaran secara luas.
