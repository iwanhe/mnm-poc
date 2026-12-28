# Menjalankan MBMS di Netlify dan Neon

Pilihan ini untuk demo dengan data dummy. Development lokal dengan Docker tidak berubah.

## Susunan

| Bagian | Tempat |
| --- | --- |
| Web (Next.js) | Netlify, dikenali otomatis oleh `@netlify/plugin-nextjs` |
| API (NestJS) | Satu Netlify Function di `/api/*`: `apps/web/netlify/functions/api.mjs` |
| Database | Neon PostgreSQL 18, region Ohio (`aws-us-east-2`) |
| Lampiran | Netlify Blobs, store `lampiran` |

Paket Free Netlify menjalankan Functions di Ohio, jadi database ditaruh di region yang sama. API digabung menjadi satu berkas oleh `pnpm --filter @mbms/api build:netlify`, karena Netlify hanya mencari paket milik `apps/web`.

## Menyiapkan database

Buat proyek Neon dengan database `mbms`. Isi variabel berikut di terminal saja, lalu jalankan perintahnya dari folder repo. Pakai alamat tanpa `-pooler` dan `sslmode=verify-full`.

| Variabel | Isi |
| --- | --- |
| `ADMIN_DATABASE_URL` | User pemilik dari Neon |
| `MIGRATION_DATABASE_URL` | User `mbms_migrator` dengan password acak buatan sendiri |
| `DATABASE_URL` | User `mbms_app` dengan password acak lain |
| `ORGANIZATION_ID` | UUID baru, dibuat sekali |

```bash
pnpm db:setup       # membuat role sesuai password di atas, lalu migrasi
pnpm create-admin   # password sementaranya hanya tampil sekali
pnpm seed-demo      # data dummy, tanpa NODE_ENV=production
```

`pnpm db:setup` aman diulang. Bila password role hilang, isi password baru di variabelnya lalu jalankan lagi, dan perbarui `DATABASE_URL` di Netlify.

**Jalankan `pnpm db:setup` sebelum memasang versi yang membawa migrasi baru.** Build Netlify sengaja tidak menjalankan migrasi, supaya password migrasi tidak perlu disimpan di sana.

## Variabel di Netlify

| Variabel | Isi |
| --- | --- |
| `DATABASE_URL` | Sama dengan di atas (user `mbms_app`) |
| `ORGANIZATION_ID` | Sama dengan di atas |
| `WEB_ORIGIN` dan `API_INTERNAL_URL` | Alamat demo, misalnya `https://demo--nama-proyek.netlify.app` |
| `UPLOAD_STORE` | `netlify-blobs` |
| `DATABASE_POOL_MAX` | `3` |
| `DATABASE_CONNECT_TIMEOUT_MS` | `10000`, karena database Neon tidur saat sepi |

`ADMIN_DATABASE_URL` dan `MIGRATION_DATABASE_URL` tidak boleh disimpan di Netlify. Login hanya berlaku di alamat yang tertulis di `WEB_ORIGIN`, jadi alamat pratinjau lain hanya bisa menampilkan halaman login.

## Memasang

Demo dipasang sebagai deploy cabang `demo`, bukan produksi. Deploy produksi memakan 15 kredit dari jatah tim, sedangkan deploy cabang tidak. Pemakaian demonya sendiri tetap memotong kredit.

## Batasan

- Lampiran paling besar sekitar 4,4 MB, karena batas request Netlify Functions. Di pilihan lain batasnya 10 MB.
- Setelah sekitar 5 menit sepi, pembukaan pertama butuh beberapa detik.
- Paket Free Neon: 1 GB data dan 100 jam komputasi sebulan.
- Belum ada backup terjadwal, jadi jangan dipakai untuk data sungguhan.
