# Rencana implementasi MBMS MNM – Next.js, NestJS, PostgreSQL

26 Des 2026 · Iwan Herdian

MBMS dibangun dengan Next.js, NestJS, dan PostgreSQL menggantikan Oracle APEX, dengan Blueprint R1 sebagai acuan lingkup (diputuskan 26 Desember 2026). Aplikasi APEX dibekukan sebagai pembanding perilaku bisnis.

Urutan kerja mengikuti roadmap R1:

1. **Fase 0, desain:** tutup keputusan yang masih terbuka, terutama COA dan aturan posting.
2. **Fase 1, platform dan master data:** langkah 1–9.
3. **Fase 2, GL inti, Inventory, dan Procurement:** langkah 10–16.
4. **Fase 3, Sales dan Printing:** langkah 17–19.
5. **Fase 4, Engineering:** langkah 20–21.
6. **Fase 5, Finance:** langkah 22–24.
7. **Fase 6, kesiapan produksi:** langkah 25.

Langkah 1–16 cukup rinci untuk dikerjakan. Langkah 17–24 mengikuti [FRS Fase 3 sampai 5](MNM-FRS-FASE-3-5.md) dan 24 keputusannya, yang disetujui 27 Desember 2026.

## Kondisi repo per 26 Desember 2026

Repo berisi POC Oracle APEX yang dibekukan, Blueprint R1, serta hasil langkah 1 (monorepo), langkah 2 (role, migrasi, RLS), langkah 3 (`DbService`), langkah 4 (login, role, lingkup BU), langkah 5 (penomoran, idempotency, format error), langkah 6 (approval engine), langkah 7 (kerangka web dan Approval Inbox), langkah 8 (master organisasi dan referensi), langkah 9 (item, customer, dan request-nya), langkah 10 (GL inti dan aturan posting), langkah 11 (posting stok), langkah 12 (transfer dan reservasi), langkah 13 (permintaan barang, tools, opname, dan aval), langkah 14 (Purchase Requisition), langkah 15 (RFQ, PO, dan penerimaan), langkah 16 (laporan Fase 2), langkah 17 (recipe sampai Job Order), langkah 18 (produksi, QC, dan pengiriman), langkah 19 (job costing), langkah 20 (proyek dan anggaran), langkah 21 (progres, retensi, dan EAC), langkah 22 (utang usaha dan pembayaran vendor), langkah 23 (piutang, retur, rekonsiliasi bank, dan aval), dan langkah 24 (tutup buku dan laporan keuangan). Langkah berikutnya adalah 25.

| Area | Kondisi | Tindakan |
| --- | --- | --- |
| `main` | Memuat Blueprint R1, rencana ini, dan perbaikan log `deploy-oci.yml` | Basis semua branch baru |
| Default branch | Masih `claude/sharp-mayer-h23wyf` | Pindahkan ke `main` di Settings |
| POC APEX | 34 halaman, 16 tabel, 4 package, 8 view, 3 workflow CI | Dibekukan sebagai referensi |
| Test | Playwright untuk aplikasi APEX saja | Buat suite baru untuk aplikasi web |

### Kelemahan POC yang tidak boleh ikut dipindah

Temuan ini berasal dari pembacaan `02_packages.sql`, `03_triggers.sql`, dan `04_views.sql`.

| Temuan | Akibat | Penggantinya |
| --- | --- | --- |
| Cek stok menjumlah ledger tanpa lock, lalu insert | Dua pengeluaran bersamaan bisa membuat stok minus | Tabel saldo dengan update bersyarat (langkah 11) |
| PR yang sudah `APPROVED` tidak bisa ditutup, dan tetap dihitung sebagai committed setelah materialnya di-issue | Anggaran WBS terpotong dua kali | Commitment dilepas per baris saat menjadi PO atau penerimaan (langkah 14 dan 15) |
| `mbms_approval.set_bypass` bersifat publik | Kode apa pun di schema bisa melewati approval | Status hanya berubah lewat command, tanpa jalur bypass |
| Selama belum ada ADMIN, semua user dianggap ADMIN | Akses terbuka saat instalasi baru | Admin pertama dibuat lewat CLI sekali pakai |
| Satu orang dengan dua role (atau ADMIN) bisa menyetujui level 1 dan level 2 | Kontrol dua level hilang | Approver level 2 wajib orang yang berbeda |
| `avg_cost` merata-rata semua penerimaan sepanjang masa, lintas gudang | Bukan moving average | Moving average per BU di tabel valuasi (langkah 11) |

## Dampak keputusan 26 Desember 2026

Blueprint R1 menggantikan keputusan 8 November 2026 bila keduanya berbeda.

| Topik | Berlaku sekarang | Keputusan lama yang gugur |
| --- | --- | --- |
| Platform | Next.js, NestJS, PostgreSQL | D-31 (pilot APEX dulu) |
| Business Unit | 3 BU: Printing, Engineering, dan Lem (mengubah angka 2 BU di R1) | Tidak ada; D-17 tetap berlaku |
| Finance | GL, AP, AR, dan Cash di aplikasi, satu buku perusahaan | D-15, D-26 (jurnal di ERP) |
| Costing | Standard dan actual costing di aplikasi | D-22 (standard costing di ERP) |

Keputusan yang tidak bertentangan dengan R1 tetap dipakai: D-17 s.d. D-21, D-23 s.d. D-25, D-27, D-29, dan D-30. D-16 (rata-rata tertimbang dan biaya aktual per Job) dipakai sebagai usulan metode valuasi, karena R1 meminta metode itu ditetapkan secara formal.

FRS pilot tetap menjadi spesifikasi Master Data dan Inventory, dengan perubahan ini:

- REQ-3.2 dan REQ-3.4 s.d. REQ-3.9: hak ADMIN dihapus. Admin Sistem hanya mengelola user dan pengaturan, tidak ikut transaksi atau approval.
- REQ-3.3: Admin Sistem dan Auditor tidak bisa membuat request item.
- REQ-4.22: ledger mencatat kuantitas dan nilai, bukan kuantitas saja.
- REQ-5.29 dan REQ-6.6: petunjuk ERP dan laporan “Transaksi untuk ERP” diganti aturan posting GL dan laporan rekonsiliasi stok ke GL.

Sales, yang masuk lingkup R1 tetapi tidak punya fase, dikerjakan di awal Fase 3.

Keputusan untuk langkah 10 sampai 16, disetujui 26 Desember 2026:

- Valuasi rata-rata bergerak per BU. Periode fiskal Januari sampai Desember, ditutup per bulan.
- Permintaan barang dan peminjaman tools disetujui supervisor departemen pemohon.
- Mutasi dibekukan per lokasi selama opname.
- PR disetujui supervisor departemen, PO disetujui Finance. Keduanya ditambah Direktur di atas Rp50 juta.
- Toleransi kelebihan penerimaan 0% dan bisa diatur. Harga PO dalam Rupiah, belum termasuk PPN dan ongkos kirim.
- COA dan matriks posting memakai data dummy sampai versi resmi dari PIC Finance tersedia.

## Fase 0 – Keputusan sebelum langkah terkait

| Keputusan | Usulan | Menahan langkah |
| --- | --- | --- |
| Daftar resmi tipe, kategori, dan item ber-lot | Dummy sampai daftar ada | 8 |
| COA, dimensi, periode fiskal, dan matriks posting | Disusun PIC Finance yang sudah ditunjuk; mulai dari akun persediaan, GR/IR, WIP, dan selisih stok | 10 |
| Metode valuasi | Moving average per BU | 11 |
| Approver per departemen, pembekuan saat opname | Supervisor departemen; mutasi dibekukan per lokasi | 13 |
| Toleransi penerimaan dan batas approval PO | Dikonfigurasi per tipe dokumen | 15 |
| Dasar alokasi tenaga kerja, mesin, dan overhead | Tarif per jam mesin dan jam orang | 19 |
| Pengakuan pendapatan proyek dan pajak | Ditetapkan Finance bersama auditor | 21–23 |

## Stack dan versi yang dikunci

Kunci versi persis di `package.json`, karena beberapa rilis terbaru belum saling cocok. Versi diperiksa di npm registry pada 26 Desember 2026.

| Komponen | Versi | Alasan |
| --- | --- | --- |
| Node.js | 26 LTS | [Active support sampai Oktober 2027](https://endoflife.date/nodejs%20); Node 24 sudah lewat masa active support |
| PostgreSQL | 18.7 | Versi 19 baru rilis 19 November 2026; tunggu minor pertamanya |
| Next.js / React | 16.5 / 19.3 | App Router |
| NestJS | 12.7 | CLI 12.1 memakai TypeScript 6.0 |
| TypeScript | 6.0, bukan 7.1 | NestJS CLI dan typescript-eslint belum menerima versi 7 |
| Prisma | 7.10.1, bukan 8.0.1 | `@prisma/client` di registry masih 7.10.1 dan API versi 8 berubah |
| Validasi DTO | class-validator 0.15 | nestjs-zod 5.6 baru mendukung NestJS sampai versi 11 |
| Klien API | openapi-typescript 7.13 dan openapi-fetch 0.17 | openapi-typescript meminta TypeScript 5, jadi isolasi di `packages/api-client` |
| UI dan data | MUI 9.6, TanStack Query 5 | Sesuai arah blueprint |
| Test | Vitest 5, Testcontainers 12, Playwright 1.66 | PostgreSQL asli di test, bukan mock |
| Monorepo | pnpm 12, Turborepo 2.11 |  |

Redis dan BullMQ belum diperlukan. Untuk 20–50 pengguna bersamaan, tabel outbox di PostgreSQL dan satu proses worker sudah cukup.

### Struktur folder

```text
mnm-poc/
├── apps/
│   ├── api/                      # NestJS
│   │   ├── prisma/schema/        # schema.prisma per domain
│   │   ├── prisma/migrations/    # termasuk SQL RLS, trigger, grant
│   │   ├── src/platform/         # db, auth, audit, numbering, approval, idempotency, errors
│   │   ├── src/modules/          # organization, master-data, finance, inventory, procurement, sales, printing, engineering
│   │   └── test/                 # integration dengan Testcontainers
│   └── web/                      # Next.js
│       ├── src/app/(auth)/ dan src/app/(workspace)/
│       └── src/features/<domain>/
├── packages/api-client/          # hasil generate dari OpenAPI
├── tests/web-e2e/                # Playwright aplikasi baru
├── infrastructure/compose/
└── apex/, database/, tools/, tests/e2e/   # POC Oracle, dibekukan
```

Migrasi PostgreSQL ditaruh di `apps/api/prisma`, bukan di `database/` seperti usulan R1, supaya tidak bercampur dengan script Oracle yang sudah ada di folder itu.

## Aturan yang berlaku di semua langkah

- Satu langkah = satu branch pendek dari `main` = satu PR, dengan test yang ditulis lebih dulu.
- Controller hanya memetakan request. Aturan bisnis ada di service, dan diperkuat constraint database.
- Modul tidak menulis ke tabel modul lain; panggil service yang diekspor modul itu.
- Tidak ada `PATCH status`. Perubahan status lewat command: `submit`, `approve`, `reject`, `post`, `receive`, `close`.
- Kuantitas memakai `numeric(18,4)` dan dikirim sebagai string di JSON. Waktu memakai `timestamptz`, tampilan memakai Asia/Jakarta.
- Hanya data dummy; repo ini bisa dibaca publik.

## Fase 1 – Platform

### Langkah 1. Monorepo, Compose, dan CI

1. Buat `pnpm-workspace.yaml`, `turbo.json`, `.nvmrc` (26), `apps/api`, `apps/web`, `packages/api-client`.
2. Aktifkan `strict` di `tsconfig`, ESLint, dan Prettier. Tambahkan `node_modules`, `.next`, `dist`, dan `.env*` ke `.gitignore`, dengan pengecualian `!/dist/mbms-apexlang.zip` untuk artefak APEX.
3. Tulis `infrastructure/compose/dev.yml` berisi `postgres:18.7` dengan health check. API dan web dijalankan langsung lewat `pnpm dev`.
4. Tambahkan `GET /api/v1/health/live` dan `/health/ready`; `ready` memeriksa koneksi database.
5. Buat `.github/workflows/web-ci.yml` dengan filter path `apps/**` dan `packages/**`: lint, typecheck, unit, integration, build, pemindaian secret dan dependency.

**Selesai bila** clone baru bisa jalan dengan `pnpm i && pnpm dev`, dan workflow APEX lama tidak ikut terpicu.

### Langkah 2. Database: role, schema, dan RLS

1. Buat tiga role: `mbms_owner` (pemilik objek, tanpa login), `mbms_migrator` (login untuk migrasi, anggota `mbms_owner`), dan `mbms_app` (runtime, `NOSUPERUSER NOBYPASSRLS`, bukan pemilik tabel).
2. Buat schema `core`, `mdm`, `inventory`, `workflow`, `audit`, `integration`. Schema lain dibuat saat modulnya mulai.
3. Hasilkan migrasi dengan `prisma migrate dev --create-only`, lalu tambahkan RLS, grant, trigger, dan partial index ke file SQL yang sama.
4. Pasang policy berikut di setiap tabel yang punya `organization_id`. Di repo, cukup panggil `call core.enable_organization_rls('schema.tabel');`:

```sql
alter table inventory.stock_ledger enable row level security;
alter table inventory.stock_ledger force row level security;
create policy org_isolation on inventory.stock_ledger
  using (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid)
  with check (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid);
```

5. Tulis test katalog yang gagal bila ada tabel ber-`organization_id` tanpa `relrowsecurity` dan `relforcerowsecurity`.
6. Di UAT dan produksi, jalankan `prisma migrate deploy` sebagai job terpisah sebelum aplikasi naik, bukan saat container start.

**Selesai bila** test memakai role `mbms_app` membuktikan: tanpa konteks tidak ada baris terbaca dan penulisan ditolak, serta organisasi lain tidak terbaca.

### Langkah 3. Konteks aktor dan transaksi

1. Buat `src/platform/db/db.service.ts` dengan satu pintu akses:

```ts
type ActorContext = {
  organizationId: string; userId: string;
  roles: string[]; buIds: string[]; correlationId: string;
};
run<T>(ctx: ActorContext, fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T>
```

2. `run` membuka transaksi interaktif, lalu memanggil `select set_config('app.organization_id', $1, true)` sebagai query pertama. Argumen `true` membuat nilainya hilang saat transaksi selesai, jadi aman dengan connection pool.
3. Jangan ekspor `PrismaClient` ke modul bisnis. Tambahkan aturan ESLint `no-restricted-imports` untuk menjaganya.
4. Jalankan transaksi maksimal 3 kali secara otomatis, hanya untuk SQLSTATE `40P01` (deadlock) dan `40001` (serialization).

**Selesai bila** 200 transaksi paralel dari dua organisasi tidak pernah saling melihat data.

### Langkah 4. Login, role, dan lingkup BU

1. Tabel `core.organization` dan `business_unit` sudah dibuat di langkah 2. Bagian pertama menambahkan `app_user`, `session`, dan `audit.event`; bagian kedua menambahkan `user_role` dan `user_bu_scope`. Hak setiap role ditetapkan di kode, bukan di tabel, supaya admin tidak bisa memperluas haknya sendiri.
2. Login memakai username dan password sendiri (diputuskan 26 Desember 2026), dengan sesi server-side: password di-hash Argon2id, token sesi acak yang disimpan dalam bentuk hash, cookie `HttpOnly; Secure; SameSite=Lax`.
3. Layani web dan API dari satu origin lewat reverse proxy, sehingga token tidak pernah menyentuh JavaScript. Tolak request pengubah data yang header `Origin`-nya tidak dikenal.
4. Pasang guard global yang menolak secara default. Endpoint terbuka hanya bila diberi `@Public()` atau `@RequirePermission('inventory.stock.post')`.
5. Buat 11 role R1 (System Admin, Sales, Printing Manager (sejak langkah 17 Manajer Produksi), Production Operator, Project Manager, Engineering Manager, Procurement, Warehouse, Finance, Director, Auditor) ditambah role FRS yang belum tercakup: Master Data, PPIC, QC, Dept Supervisor, Dept User. Direktur dan Auditor membaca semua BU; Auditor hanya membaca, dan Direktur memberi approval hanya di BU yang ditugaskan. Admin Sistem dan Auditor tidak bisa digabung dengan role lain.
6. Buat admin pertama lewat `pnpm create-admin`, yang menolak jalan bila sudah ada user.
7. Kunci akun 15 menit setelah 5 kali gagal, batasi 50 kali gagal per IP per 15 menit, dan catat login ke audit. Sesi berakhir setelah 8 jam atau 30 menit tanpa aktivitas.

Bila nanti beralih ke SSO kantor, ganti butir 2 dengan OIDC; guard dan permission tidak berubah.

**Selesai bila** test matriks role × endpoint mencakup seluruh REQ-3.1 s.d. REQ-3.11, termasuk kasus yang harus ditolak.

### Langkah 5. Penomoran, audit, idempotency, dan format error

1. `NumberingService.next(tx, ctx, docType, buCode, date)` menaikkan nomor secara atomik dan menghasilkan `PREFIX-BU-YYYY-NNNN`:

```sql
insert into core.doc_sequence as s (organization_id, bu_code, doc_type, period, last_no)
values ($1, $2, $3, $4, 1)
on conflict (organization_id, bu_code, doc_type, period)
do update set last_no = s.last_no + 1
returning last_no;
```

2. Ambil nomor sedekat mungkin dengan akhir transaksi, karena baris sequence terkunci sampai commit.
3. `AuditService.record(tx, event)` menulis ke `audit.event` di transaksi yang sama. Role `mbms_app` hanya diberi `INSERT` dan `SELECT`.
4. Command yang bisa diulang mewajibkan header `Idempotency-Key`. Kunci unik: organisasi, user, operasi, key. Simpan hash isi request; key sama dengan isi berbeda dijawab 409.
5. Semua error memakai satu bentuk: `{ code, message, details, correlationId }`, misalnya `STOCK_INSUFFICIENT`. Pesan berbahasa Indonesia mengikuti FRS bagian 5.2.

**Selesai bila** 50 permintaan nomor paralel menghasilkan nomor berurutan tanpa duplikat, dan 10 request dengan key sama hanya diproses sekali.

### Langkah 6. Approval engine

1. Buat `workflow.approval_instance`, `approval_step`, dan `approval_delegation`. Rute approval ditentukan modul dokumen di kode, sama seperti matriks role, sehingga tidak perlu tabel definisi. Keputusan tersimpan di langkahnya dan di audit.
2. Sediakan empat fungsi:

```ts
submit(tx, ctx, request: { docType; docId; docNo; title; amount?; businessUnitId; steps: { role; assigneeId? }[] }): Promise<void>
approve(tx, ctx, stepId: string, note?: string): Promise<void>
reject(tx, ctx, stepId: string, reason: string): Promise<void>
withdraw(tx, ctx, docType, docId: string): Promise<void>
```

3. Modul dokumen mendaftarkan handler `onApproved`, `onRejected`, dan `onWithdrawn`. Engine tidak pernah menulis langsung ke tabel dokumen.
4. Keputusan diambil dengan `update ... where id = $1 and status = 'PENDING'`. Nol baris terubah berarti sudah diproses orang lain, jawab 409.
5. Tolak pengaju yang menyetujui dokumennya sendiri, termasuk ADMIN. Tolak juga approver level 2 yang sama dengan level 1.
6. Alasan wajib diisi saat menolak. Pengajuan ulang membuat instance baru; riwayat lama tetap ada.
7. Approver menunjuk penggantinya sendiri untuk rentang tanggal tertentu. Pengganti harus user aktif dengan semua role dan BU yang sama, bisa dibatalkan, dan tercatat di audit atas nama siapa ia memutuskan.
8. Tolak pengajuan bila approver yang memenuhi syarat tidak cukup, supaya dokumen tidak macet. Setiap role approver perlu minimal dua orang per BU agar pengajuan oleh salah satunya tetap bisa diputuskan.

**Selesai bila** 10 keputusan bersamaan pada satu step menghasilkan tepat satu pemenang, dan REQ-5.15 lolos untuk semua role.

### Langkah 7. Kontrak OpenAPI dan kerangka Next.js

1. Hasilkan `openapi.json` dari NestJS saat build, lalu generate `packages/api-client`. CI gagal bila hasil generate berbeda dari yang di-commit.
2. Buat layout `(auth)` dan `(workspace)`: side menu, breadcrumb, menu user, dan menu yang disaring berdasarkan permission dari `GET /auth/me`.
3. Server Component memuat data awal dengan meneruskan cookie. Form memakai Client Component, lalu memuat ulang data dengan `router.refresh()`. TanStack Query baru dipasang saat ada layar yang perlu mengambil data sendiri di browser, misalnya pencarian item di baris transaksi.
4. Buat komponen bersama: `PageHeader`, `DataTable` dengan paging di server, dan `ConfirmCommandDialog`. Komponen lain dibuat bersama pemakai pertamanya: sort dan `FormDrawer` di langkah 8, `StatusChip` dokumen dan `ApprovalPanel` (riwayat approval) di langkah 9.
5. Buat halaman Approval Inbox dan Pengganti saya sebagai pemakai pertama komponen itu. Tautan ke isi dokumen ditambahkan bersama halaman dokumennya, mulai langkah 9.

**Selesai bila** user bisa login, melihat menu sesuai role, dan mendapat 403 dari API saat memanggil endpoint yang tidak berhak, walau menunya disembunyikan.

## Fase 1 – Master data

### Langkah 8. Master dasar

Dikerjakan dalam dua PR: 8a untuk Business Unit, departemen, gudang, lokasi, dan bin; 8b untuk sisanya.

1. Kerjakan `business_units` dari tabel sampai halaman lebih dulu sebagai pola acuan, lalu ulangi untuk department, gudang, lokasi, bin, satuan, konversi, tipe item, kategori item, kode alasan, vendor, mata uang, dan termin pembayaran.
2. Pakai composite foreign key `(organization_id, id)` supaya referensi tidak bisa menyeberang organisasi.
3. Tolak bin pada lokasi dengan `bin_control = false` (REQ-4.5), dan faktor konversi ≤ 0 (REQ-4.6). Satu konversi standar per pasangan satuan, ke arah mana pun. Konversi khusus item dan urutan pemakaiannya dibuat di langkah 9.
4. Pakai kolom `version` untuk optimistic lock; versi yang tidak cocok dijawab 409.
5. Master tidak dihapus, hanya dinonaktifkan. Induk tidak bisa dinonaktifkan selama masih punya turunan aktif. Kode dan induk terkunci setelah disimpan. Kode alasan tidak menyimpan petunjuk ERP; akunnya ditentukan matriks posting di langkah 10.
6. Isi data awal dummy: BU `PRT`, `ENG`, dan `LEM`; gudang `WH-PRINT`, `WH-ENG`, dan `WH-LEM`; 7 kode alasan FRS.

**Selesai bila** REQ-4.1 s.d. REQ-4.7 dan REQ-4.17 punya test yang menyebut ID-nya.

### Langkah 9. Item, customer, dan request-nya

Dikerjakan dalam dua PR: 9a untuk butir 0 sampai 4, 9b untuk customer.

0. Tambahkan konversi satuan khusus item, dipakai sebelum konversi standar (REQ-4.6).
1. Bangkitkan kode item `AA.BBB.CCCCCCCCCC` dari tipe, kategori, dan nomor urut 10 digit per kombinasi (REQ-4.8).
2. Kode, tipe, kategori, dan satuan stok terkunci sejak item dibuat, lebih ketat dari REQ-4.9. `stockable` dan `lot_control` masih bisa diubah; langkah 11 harus menguncinya setelah item punya baris di ledger.
3. Request Item (IR): approval MASTER\_DATA, ditambah FINANCE bila non-stock. Tampilkan item bernama mirip kepada approver (REQ-4.12, REQ-4.13). Catatan akun dari Finance disimpan sebagai catatan approval, bukan kolom tersendiri.
4. Command `create-item` mengubah request `APPROVED` menjadi `ITEM_CREATED` dan menautkan item, dalam satu transaksi (REQ-4.14).
5. Request Customer (CR): persetujuan langsung membuat atau memperbarui customer, status `APPLIED` (REQ-4.15).

**Selesai bila** skenario simulasi 1 dan 2 di FRS lolos lewat API dan UI.

## Fase 2 – GL inti, Inventory, dan Procurement

### Langkah 10. GL inti dan aturan posting

R1 meminta aturan posting dibangun bersama transaksi sumbernya, jadi GL inti mendahului stok. AP, AR, Cash, dan laporan keuangan tetap di Fase 5.

1. Buat `finance.account`, `fiscal_period`, `journal`, `journal_line`, dan `posting_rule`. Baris jurnal membawa dimensi BU dan departemen (cost center). Kolom proyek dan Job ditambahkan bersama modulnya, supaya langsung punya foreign key.
   - Periode dibuka 12 bulan sekaligus per tahun, ditutup berurutan setelah bulannya lewat, dan dibuka lagi dari yang terakhir dengan alasan.
2. Sediakan satu fungsi yang dipanggil modul lain, `JournalService.post`:

```ts
post(tx, ctx, input: {
  journalDate: string;
  businessUnitId: string;                  // pemilik dokumen sumber, menentukan nomor jurnal
  description: string;
  source: { type: string; id: string };
  lines: { accountId: string; businessUnitId: string; departmentId?: string;
           debit: string; credit: string }[];
}): Promise<{ id: string; journalNo: string }>
```

3. Tegakkan debit = kredit dengan constraint trigger `deferrable initially deferred` pada header dan baris, sehingga diperiksa saat commit.
4. Jurnal `POSTED` tidak bisa diubah atau dihapus. Koreksi memakai jurnal balik yang menunjuk jurnal asal.
5. Tolak posting ke periode yang sudah ditutup. Unik per `(organization_id, source_type, source_id)` untuk mencegah jurnal ganda.
6. Aturan posting memetakan jenis transaksi, kategori item, dan BU ke akun. Transaksi tanpa aturan ditolak, bukan diposting ke akun penampung.
   - Kegunaan `INVENTORY` menunjuk akun persediaan; kegunaan lain menunjuk akun lawan setiap jenis transaksi. Aturan bisa menyebut kode alasan, kategori, dan BU; yang paling khusus didahulukan, dengan urutan itu.

**Selesai bila** jurnal tidak seimbang, jurnal kosong, periode tertutup, dan sumber ganda semuanya ditolak database.

### Langkah 11. Satu pintu posting stok

Ini langkah paling kritis. Semua modul lain hanya memanggil service ini.

1. Buat `inventory.item_lot`, `lot_status_change`, `stock_ledger`, `stock_balance`, dan `item_valuation`. Kunci saldo: lokasi, bin, item, lot, dan pemilik (`unique nulls not distinct`). Pemilik kosong berarti stok perusahaan.
2. Sediakan `StockPostingService` dengan dua fungsi. Bentuk lengkapnya ada di `stock.types.ts`:

```ts
post(tx, ctx, { txnDate, source?, moves: StockMove[] }): Promise<PostedStock[]>
reverse(tx, ctx, { txnDate, source?, entries: { ledgerId, qty? }[] }): Promise<PostedStock[]>
```

   - Transfer adalah satu gerakan dengan tujuan (`to`), dicatat sebagai `TRANSFER_OUT` dan `TRANSFER_IN`. Peminjaman tools memakai transfer yang sama ke lokasi `DEPT_LOAN`.
   - Satu panggilan `post` menghasilkan paling banyak satu jurnal, dengan sumber `STOCK_POSTING`.
3. Urutan kunci di dalam `post` tetap, supaya tidak saling menunggu: master, valuasi, saldo, lalu nomor. Semuanya dalam satu transaksi dengan ledger dan jurnal.
4. Barang keluar memakai update bersyarat (`qty_on_hand >= $1`). Nol baris terubah berarti `STOCK_INSUFFICIENT`. Barang masuk memakai `insert ... on conflict ... do update`.
5. `item_valuation` menyimpan total qty dan total nilai per BU dan item. Biaya keluar = nilai x qty keluar / qty, dibulatkan 2 desimal; pengeluaran yang menghabiskan stok membawa seluruh sisa nilai. User tidak bisa mengisi biaya barang keluar.
6. Transfer dalam satu BU tidak mengubah nilai dan tanpa jurnal. Transfer antar BU memindahkan nilai dan mencatat jurnal antar dimensi BU.
7. Stok milik customer hanya dicatat kuantitasnya (D-23). Lokasi `WASTE`, `AVAL`, dan `SPAREPART_2ND` juga tanpa nilai, supaya barang bekas tidak menurunkan harga rata-rata barang baru. Stok bernilai tidak bisa ditransfer ke atau dari lokasi itu; keluarkan dengan kode alasan supaya nilainya dibebankan.
8. Transaksi balik memakai nilai dan akun lawan asalnya. Bila rata-rata sudah bergeser, selisihnya masuk akun dengan kegunaan `COST_VARIANCE`.
9. Lot yang belum `PASS` tidak bisa dipakai atau dipindah kecuali ke lokasi `HOLD`. Lot berstatus `REJECT` boleh dikeluarkan dengan kode alasan, untuk pemusnahan.
10. Ledger tidak bisa diubah: `mbms_app` hanya diberi `SELECT` dan `INSERT`, ditambah trigger yang menolak update dan delete.
11. Item, lokasi, bin, dan customer yang masih menyimpan stok tidak bisa dinonaktifkan. Akun persediaan tidak bisa dipindah selama stoknya masih bernilai.

Rekonsiliasi harian tiga arah dikerjakan bersama laporannya di langkah 16.

**Selesai bila** 50 pengeluaran paralel @3 dari saldo 100 menghasilkan tepat 33 berhasil dan 17 ditolak, serta nilai ledger, valuasi, dan GL sama persis setelah penerimaan dan pengeluaran paralel.

### Langkah 12. Transfer dan reservasi

1. Dalam satu gudang: `TRANSFER_OUT` dan `TRANSFER_IN` diposting bersama, status `POSTED` (REQ-5.10).
2. Antar gudang dengan alamat berbeda (alamat kosong dianggap berbeda): stok masuk ke lokasi `IN_TRANSIT`, lalu command `receive` oleh gudang tujuan menyelesaikannya (REQ-5.11).
3. `TO_PRODUCTION` wajib punya tanggal kebutuhan dan tujuan `WIP_STAGING` (REQ-5.12).
4. Lot yang belum `PASS` hanya boleh pindah ke lokasi `HOLD` (REQ-5.8).
5. Baris transfer menunjuk baris saldo asalnya, jadi item, bin, lot, dan pemilik tidak bisa salah pilih. Transfer diterima penuh; selisih fisik dicatat gudang tujuan sebagai barang keluar dengan alasan.
6. Reservasi mengurangi stok tersedia, bukan stok fisik. Tersedia = on hand − reserved − lot yang ditahan QC. Reservasi mengunci baris saldo yang sama dengan pengeluaran, lewat `ReservationService`. Pemakai pertamanya transfer: draft bisa memesan stok sebelum diposting.

**Selesai bila** skenario FRS 4, 6, dan 7 lolos, `receive` dua kali tidak menggandakan stok, dan dua reservasi bersamaan tidak melebihi stok tersedia.

### Langkah 13. Permintaan barang, tools, opname, dan aval

Dikerjakan dua PR: 13a untuk poin 0, 1, 2, dan 5; 13b untuk opname dan aval.

0. Admin Sistem menugaskan user ke departemen (`core.user_department`). User hanya bisa mengajukan untuk departemennya. Untuk supervisor, penugasan yang sama menentukan departemen yang ia setujui; satu departemen hanya punya satu supervisor aktif, supaya penggantinya jelas.

1. Permintaan barang: `submit`, approval DEPT\_SUPERVISOR, lalu `issue` per baris, boleh sebagian. Header dikunci dengan `for update` sebelum membandingkan qty (REQ-5.16 s.d. REQ-5.18). Gudangnya harus di BU departemen, kecuali departemen bersama. Pengeluaran yang salah bisa dibatalkan sebagian, dan permintaannya terbuka lagi.
2. Peminjaman tools: `lend` dan `return` memindahkan stok ke dan dari `DEPT_LOAN` tanpa jurnal (REQ-5.20, REQ-5.21). Semua tools kembali bersamaan; yang hilang atau rusak dikeluarkan terpisah dengan kode alasan.
3. Opname: `snapshot` sekali per dokumen, `submit` ditolak bila hasil hitung atau nomor berita acara belum lengkap, persetujuan Finance langsung membuat adjustment beserta jurnalnya (REQ-5.23 s.d. REQ-5.26).
   - Stok dibekukan per lokasi sejak snapshot sampai opname selesai atau dibatalkan. Snapshot mengunci lokasi yang sama dengan posting, jadi tidak ada transaksi yang lolos di antaranya.
   - Opname satu gudang tidak memuat lokasi `IN_TRANSIT` dan `DEPT_LOAN`, karena barangnya tidak ada di gudang.
   - Barang yang ditemukan tetapi tidak ada di snapshot dicatat setelah opname selesai sebagai barang masuk dengan kode alasan.
4. Konversi aval memposting `CONV_OUT` dan `CONV_IN` dalam satu transaksi (REQ-5.27). Item aval harus bersatuan KG.
5. Sparepart bekas diterima sebagai `MISC_IN` bernilai nol (REQ-5.19).

**Selesai bila** skenario FRS 5 dan 8 lolos, dan opname dengan selisih plus dan minus menghasilkan saldo sama dengan hasil hitung.

### Langkah 14. Purchase Requisition dan commitment

1. Buat PR dengan tujuan `STOCK` lebih dulu. Tujuan `JOB` dan `PROJECT` dibuka saat Job Order (langkah 17) dan Project (langkah 20) tersedia.
2. PR stok tidak memakai anggaran proyek. `BudgetPort.check(tx, { projectId, wbsId, amount })` dibuat bersama Project (langkah 20), saat ada yang memanggilnya.
3. Commitment per baris tersedia di view `procurement.commitment` dengan status `OPEN`, `CONVERTED`, atau `RELEASED`. Nilainya dihitung dari dokumennya, bukan disimpan, jadi tidak bisa tertinggal atau terhitung dua kali.
4. Submit PR mengikuti transaksi R1 bagian 7.2: kunci header, periksa versi, buat approval, ubah status, audit, commit. Pemeriksaan anggaran masuk di langkah 20.
5. Di langkah 20, kunci baris anggaran WBS saat memeriksa, supaya dua PR bersamaan tidak sama-sama lolos.
6. PR disetujui supervisor departemen, dan juga Direktur bila nilainya di atas Rp50 juta. Harga adalah perkiraan dalam Rupiah, tanpa PPN dan ongkos kirim.

**Selesai bila** PR yang ditolak atau dibatalkan melepas commitment, dan tidak ada nilai yang dihitung dua kali.

### Langkah 15. RFQ, PO, dan penerimaan

1. RFQ dan penawaran vendor, dengan alasan wajib bila vendor terpilih bukan harga terendah. Satu vendor menang untuk seluruh RFQ, dan draft PO-nya langsung dibuat. Harga PO boleh turun dari penawaran, tidak boleh naik.
2. PO dari baris PR: commitment PR menjadi `CONVERTED`, commitment PO menjadi `OPEN`, sejak PO masih draft. PO tanpa RFQ wajib memuat alasan memilih vendor.
   - PO disetujui Finance, dan juga Direktur bila nilainya di atas Rp50 juta.
   - Perubahan setelah approval menyimpan isi lama di `purchase_order_revision`, lalu approval diulang. Vendornya tidak bisa diganti.
3. Goods Receipt memanggil `post` dengan harga PO: debit persediaan, kredit GR/IR. Commitment PO berkurang sebesar yang diterima.
4. Item yang wajib QC masuk sebagai lot `QUARANTINE`. Toleransi kelebihan kiriman diatur per kategori item, bawaannya nol.
5. Retur ke vendor memakai reversal yang menunjuk penerimaan asal, diambil dari lokasi penerimaannya. Sisa PO terbuka lagi untuk barang pengganti.
6. PO yang sisanya tidak akan dikirim ditutup, dan qty-nya kembali ke PR.
7. Gudang melihat PO dan penerimaan tanpa harga.

**Selesai bila** alur PR sampai GR, termasuk penerimaan sebagian dan berlebih, menghasilkan stok, jurnal, dan commitment yang cocok.

### Langkah 16. Laporan Fase 2

1. Buat laporan Stock On Hand, Kartu Stok, Stok Milik Customer, Nilai Persediaan, Peminjaman Tools, Selisih Opname, PO terbuka, dan Rekonsiliasi Stok ke GL.
2. Buat view dengan `security_invoker = true`. Tanpa opsi itu, view berjalan dengan hak pemiliknya, bukan hak `mbms_app`.
3. Hitung saldo berjalan dengan window function dan index `(organization_id, item_id, created_at, id)`.
4. Setiap laporan mencantumkan waktu data, filter, dan lingkup BU. Ekspor berupa CSV untuk Excel berbahasa Indonesia, dibatasi per permission, dan dicatat di audit.
5. Rekonsiliasi harian tiga arah dijalankan `pnpm --filter @mbms/api reconcile-stock`. Hasilnya disimpan, dan perintahnya gagal bila ada selisih. Jadwalnya dipasang bersama deployment.
6. Saldo kartu stok berjalan per BU, item, dan pemilik, menurut urutan pencatatan.

**Selesai bila** Rekonsiliasi Stok ke GL menunjukkan selisih nol pada data uji.

## Fase 3 – Sales dan Printing

### Langkah 17. Quotation sampai Job Order

1. Inquiry, estimasi biaya (substrat, warna, imposition, mesin, make-ready, waste, finishing, tenaga kerja, overhead, margin), lalu quotation dengan approval.
2. Sales Order menghasilkan Job Order. Estimasi yang disetujui disimpan sebagai baseline berversi.
3. Produksi dan material issue ditolak sebelum Job Order disetujui.

Dikerjakan dalam empat bagian:

- **17a, recipe dan tarif (selesai):** recipe berversi dengan approval Manajer Produksi, master mesin, dan tarif per jam dari Finance. Role Printing Manager berganti menjadi Manajer Produksi (`PRODUCTION_MANAGER`) dan dipakai juga oleh Lem.
- **17b (selesai):** inquiry, estimasi biaya dari recipe yang dibekukan, dan quotation dengan approval Direktur.
- **17c (selesai):** price list dan agreement dengan approval Direktur, dan Sales Order yang harganya selalu diambil dari sumber yang disetujui.
- **17d (selesai):** Job Order dari Sales Order, proof, atau kebutuhan sendiri. Job turunan untuk barang setengah jadi dibuat otomatis saat Job induk disetujui. Larangan mengeluarkan material sebelum approval diuji di langkah 18, bersama pengeluaran materialnya.

**Tambahan, SO yang kirimannya kurang (selesai):** SO yang kirimannya di bawah toleransi hanya ditutup dengan persetujuan Direktur, disertai alasan. Yang dilihat Direktur adalah nilai yang batal dikirim. Selama menunggu, surat jalan dan Job baru ditolak. Job yang masih berjalan harus diselesaikan dulu, dan SO yang belum pernah diproduksi atau dikirim cukup dibatalkan.

### Langkah 18. Perencanaan, produksi, dan QC

1. BOM dan routing berversi; kebutuhan material membuat reservasi, kekurangannya menjadi PR tujuan `JOB`.
2. Laporan produksi mencatat hasil baik, reject, waste, jam mesin, dan jam orang.
3. Barang jadi baru bisa dikirim setelah QC `PASS`; ketidaksesuaian masuk ke rework atau scrap.

Dikerjakan dalam empat bagian:

- **18a, material Job (selesai):** stok dipesan FIFO, dipindah ke staging, lalu dipakai, dengan nilai masuk barang dalam proses per Job. Yang dipesan ditambah yang dipakai tidak bisa melebihi kebutuhan; kelebihannya lewat permintaan tambahan (kertas ke Direktur, lainnya ke Manajer Produksi). Kekurangannya bisa diminta lewat PR untuk Job. Material customer hanya dipakai untuk Job jasa customer itu.
- **18b, laporan produksi (selesai):** hasil baik, reject, waste, jam mesin, dan jam orang per proses dan shift. Jam kerja masuk barang dalam proses dengan tarif di tanggal laporan; mesin yang belum bertarif berbiaya nol. Gudang menerima hasil baik proses terakhir sebagai lot, dengan biaya estimasi yang dibekukan saat penerimaan pertama. Waste masuk lokasi waste atau aval tanpa nilai.
- **18b, jasa vendor (selesai):** PR dan PO jasa untuk Job. Manajer Produksi menyatakan jasanya selesai, dan nilainya langsung menjadi biaya Job, lawannya penerimaan yang belum ditagih. Material yang dikirim ke vendor tetap tercatat sebagai stok di lokasi bertipe subkon.
- **18c, QC (selesai):** spesifikasi uji berversi per item, dan hasil uji per lot. Lot karantina yang memenuhi semua batas langsung lolos; selain itu ditahan sampai role baru Supervisor QC (`QC_SUPERVISOR`) memutuskan. Penguji sebuah lot tidak bisa memutuskan lot itu. Role `QC` tidak lagi bisa mengubah status lot secara langsung. Sampel penerimaan mengurangi stok dan dibebankan ke departemen QC.
- **18c, rework (selesai):** lot hasil produksi yang diputuskan dikerjakan ulang menjadi bahan Job rework yang menunjuk Job asalnya. Hasilnya lot baru yang diuji lagi, dan biaya tambahannya terpisah dari Job asal.
- **18d (selesai):** surat jalan dari Sales Order, hanya dari lot yang lolos QC. Pendapatan dan HPP diakui saat tanda terima customer dicatat (K-16), sebesar qty yang diterima. Yang ditolak customer menjadi lot baru yang ditahan. Sales Order tertutup sendiri bila semua barisnya sudah diterima.

### Langkah 19. Job costing

1. Kumpulkan biaya material, tenaga kerja, mesin, subkon, dan overhead per Job di WIP.
2. Pindahkan WIP ke barang jadi saat produksi diterima, dan ke HPP saat dikirim.
3. Bandingkan standard, estimasi, dan aktual. Job hanya bisa ditutup bila WIP-nya nol.

Dikerjakan dalam dua PR:

- **19a (selesai):** biaya aktual per jenis, penutupan Job oleh Finance, dan buka kembali dengan approval Direktur di bulan yang sama. Saat ditutup, selisih aktual dan estimasi mengikuti barangnya: ke nilai persediaan untuk yang masih di stok, ke WIP Job lain yang memakainya, dan sisanya ke HPP. Job turunan ditutup sebelum induknya.
- **19b (selesai):** biaya standar tahunan per produk, serta laporan Biaya Job dan Biaya Job per Jenis yang membandingkan standar, estimasi, dan aktual.

Alokasi bulanan biaya yang belum terserap (K-10, K-15) dikerjakan bersama tutup buku di langkah 24. Biaya gaji, listrik, dan penyusutan yang sebenarnya baru tercatat setelah AP dan jurnal manual ada.

**Fase 3 selesai bila** satu job dari inquiry sampai pengiriman punya biaya yang cocok dengan GL.

## Fase 4 – Engineering

### Langkah 20. Proyek, WBS, dan anggaran

1. Kontrak, proyek, WBS, BOQ, dan anggaran berversi dengan approval dua level.
2. Implementasikan `BudgetPort`: tersedia = anggaran disetujui − aktual − commitment terbuka.
3. Fabrikasi dan machining berjalan sebagai Work Order di bawah proyek (D-20).

Dikerjakan dalam tiga PR:

- **20a (selesai):** proyek dari quotation Engineering yang diterima customer, isi kontrak, WBS sampai empat tingkat, BOQ dengan berat dari dimensi dan massa jenis, serta anggaran berversi dengan approval Manajer Engineering lalu Direktur. Quotation yang sama tidak bisa menjadi Sales Order dan proyek sekaligus.
- **20b (selesai):** PR dan jasa untuk satu pekerjaan proyek, dengan anggaran yang diperiksa dan dikunci di PR, PO, dan penerimaan jasa. Tersedia = anggaran - dipesan - diterima tetapi belum dipakai - aktual. Aktualnya dibaca langsung dari buku besar, jadi selalu cocok dengan GL.
- **20c (selesai):** Work Order fabrikasi, machining, instalasi, dan rework di bawah WBS. Rencana jamnya memegang anggaran sejak dirilis. Material dan jam yang dicatat langsung menjadi biaya proyek.

Nilai kontrak diambil dari quotation dan belum bisa ditambah lewat adendum. Siapa yang menyetujui adendum perlu diputuskan lebih dulu.

### Langkah 21. Progres, retensi, dan EAC

1. Klaim progres wajib punya bukti dan sertifikasi; retensi dicatat terpisah.
2. Hitung ETC, EAC, dan perkiraan margin per proyek.
3. Penutupan proyek menunggu rekonsiliasi komersial, operasional, dan keuangan.

Dikerjakan dalam dua PR:

- **21a (selesai):** nilai kontrak dibagi ke setiap pekerjaan, lalu diklaim menurut persen selesai kumulatif. Klaim wajib berlampiran bukti, disertifikasi Manajer Engineering, dan baru menjadi dasar tagihan setelah BAST customer dilampirkan. Progres yang turun perlu alasan dan persetujuan Direktur. Retensi dihitung dari nilai kumulatif dan dicatat terpisah.
- **21b (selesai):** Manajer Proyek mengisi perkiraan sisa per pekerjaan setiap bulan. EAC = aktual + dipesan atau direncanakan + perkiraan sisa, dan pesanan baru mengambil dari perkiraan sisa itu. Proyek yang EAC-nya melebihi nilai kontrak ditandai rugi, dengan usulan cadangan. Finance menutup proyek setelah Work Order dan pesanan selesai, progresnya disetujui customer 100%, dan biayanya cocok dengan buku besar. Syarat tagihan lengkap ditambahkan di langkah 23.

Lampiran disimpan di folder `UPLOAD_DIR` server, di luar database. Folder itu wajib ikut backup harian di langkah 25.

**Fase 4 selesai bila** proyek tidak bisa melewati anggaran tanpa revisi yang disetujui, dan biayanya cocok dengan GL.

**Tambahan, nilai kontrak bertambah (selesai):** pekerjaan tambahan ditawarkan lewat quotation yang menunjuk proyek berjalan, disetujui Direktur seperti quotation lain. Saat customer menerimanya, nilai kontrak proyek bertambah.

- Customer, BU, dan termin pembayarannya harus sama dengan proyeknya. Quotation itu tidak bisa menjadi SO atau proyek baru.
- Tambahannya dibagi ke pekerjaan yang belum pernah diklaim, atau ke pekerjaan baru. Nilai pekerjaan yang sudah diklaim tetap. Klaim berikutnya menunggu pembagian ini.
- Pendapatan proyek memakai nilai kontrak pada akhir bulan yang dihitung, jadi tambahan baru terhitung mulai bulan diterima customer.
- Proyek belum bisa ditutup selama quotation tambahannya menunggu Direktur atau customer, atau nilai kontraknya belum habis dibagi.
- Pengurangan nilai kontrak belum ada.

## Fase 5 – Finance

### Langkah 22. Accounts Payable

1. Faktur vendor dengan 3-way match PO, GR, dan faktur. Selisih masuk ke antrean pengecualian, tidak pernah dilewati diam-diam.
2. Faktur yang cocok menghapus saldo GR/IR. Pembayaran memerlukan approval dan pembuat yang berbeda dari penyetuju.

Dikerjakan dalam dua PR:

- **22a (selesai):** master tarif pajak, serta faktur vendor atas penerimaan PO dan atas biaya umum. Faktur yang cocok langsung menjadi utang. Selisih harga, lebih mahal atau lebih murah, menunggu Finance lain, ditambah Direktur bila di atas Rp50 juta. Qty yang melebihi penerimaan tertahan sampai barangnya datang atau fakturnya diperbaiki. Selisih yang disetujui dibagi ke nilai persediaan untuk bagian yang masih di stok, ke biaya Job atau proyek untuk jasa, dan sisanya ke beban.
- **22b (selesai):** uang muka vendor, pembayaran, dan umur utang. Pembayaran disetujui Finance lain, ditambah Direktur bila di atas Rp50 juta, lalu dicatat setelah uangnya keluar. Yang diajukan tidak bisa melebihi sisa utang. Uang muka dicatat terpisah dan dipotong dari faktur vendor dan BU yang sama. Rekening bank dan kas masing-masing punya satu akun.

Selisih di bawah satu rupiah per baris dianggap pembulatan. Nilai pajak di faktur boleh berbeda paling banyak Rp100 dari hitungan tarifnya. PPh dipotong dari nilai jasa saja.

### Langkah 23. Accounts Receivable dan Cash

1. Faktur dari pengiriman dan progres proyek, penerimaan kas, serta alokasi ke faktur.
2. Retensi menjadi piutang tersendiri sampai syarat kontrak terpenuhi.
3. Rekonsiliasi bank memakai impor mutasi; koneksi langsung ke bank di luar lingkup R1.

Dikerjakan dalam lima bagian:

- **23a (selesai):** faktur customer dari surat jalan yang ditandatangani, klaim progres, dan retensi. Nomornya 12 digit menurut pola FPM. Pendapatan sudah diakui saat pengiriman atau menurut kemajuan proyek, jadi faktur hanya memindahkannya menjadi piutang. Retensi dicatat terpisah tanpa PPN, dan baru bisa ditagih setelah progres 100% dan masa pemeliharaan lewat. Proyek tidak bisa ditutup selama ada klaim yang belum ditagih. Laporan umur piutang.
- **23b (selesai):** penerimaan kas dari customer. Seluruh uangnya dicatat sebagai uang muka, lalu setiap alokasi memindahkannya ke piutang satu faktur, boleh sebagian dan boleh menyusul. PPh yang dipotong customer mengurangi piutang sebatas tarifnya, juga bila bukti potongnya datang belakangan. Penerimaan yang dibatalkan membuka lagi fakturnya.
- **23c (selesai):** retur fisik dan nota kredit. Gudang menerima barang retur dari surat jalannya, dengan nilai persediaan aslinya, dan ditahan sebagai lot tersendiri sampai QC memutuskan. Nota kredit atas retur atau koreksi administratif disetujui Finance lain, ditambah Direktur bila di atas Rp50 juta. Bila fakturnya sudah dibayar, alokasi pembayarannya dibuka dulu supaya kelebihannya menjadi uang muka customer.
- **23d (selesai):** impor mutasi bank dari CSV dan pencocokannya dengan jurnal di akun rekening itu. Baris yang sama tidak masuk dua kali. Pencocokan otomatis hanya untuk pasangan yang tidak meragukan; sisanya dicentang, satu lawan satu atau berkelompok, asal jumlahnya sama. Jurnal yang sudah cocok tidak bisa dibalik sebelum pencocokannya dibatalkan.
- **23e (selesai):** penjualan aval. Harga lelang disetujui Direktur sebagai price list atau agreement. Aval keluar langsung dari lokasi aval sebesar berat timbangnya, dan bedanya dengan catatan stok menjadi penyesuaian.

### Langkah 24. Tutup buku dan laporan keuangan

1. Jurnal manual dengan approval, checklist tutup periode, dan pembukaan ulang periode oleh peran khusus.
2. Neraca saldo, laba rugi, neraca, arus kas, serta umur AP dan AR.

Dikerjakan dalam empat PR:

- **24a (selesai):** jurnal manual. Disetujui Finance lain, ditambah Direktur bila di atas Rp50 juta. Akun yang punya buku pembantu di modul lain (persediaan, WIP, biaya proyek, utang, piutang, uang muka, dan biaya yang diserap) tidak bisa dipakai. Pembatalannya membuat jurnal balik.
- **24b (selesai):** proses akhir bulan per BU, bisa diulang karena yang dibukukan hanya selisihnya.
  - Akun beban ditandai sebagai biaya mesin, tenaga kerja, atau overhead. Yang belum terserap tarif dibagi menurut biaya jam sejenis di bulan itu; selama jam belum dicatat, menurut nilai material yang keluar (K-10, K-15). Bagian Job dan proyek yang sudah ditutup, atau bulan tanpa kegiatan, masuk HPP.
  - Pendapatan proyek diakui kumulatif: nilai kontrak setelah nota kredit, dikali biaya aktual dibagi EAC terbaru (K-17). Kerugian yang diperkirakan dicadangkan sebesar bagian yang belum tercermin.
- **24c (selesai):** tutup periode, berurutan dan untuk semua BU.
  - Checklist menghitung saldo setiap buku pembantu dari dokumennya, lalu membandingkannya dengan buku besar. Juga diperiksa: proses akhir bulan, dokumen yang menunggu approval, dan mutasi bank yang belum diimpor atau dicocokkan. Periode tidak bisa ditutup selama ada yang belum beres.
  - Pemeriksaan yang sama berjalan setelah setiap tes integrasi yang memakai data stok.
  - Menutup Desember sekaligus memindahkan laba rugi ke saldo laba per BU. Buka kembali diputuskan Direktur (K-23), dan jurnal penutupnya dibalik.
- **24d (selesai):** neraca saldo, laba rugi per BU, neraca, dan arus kas metode tidak langsung (K-24), masing-masing bisa diunduh sebagai CSV. Setiap angka akun membuka buku besarnya, lalu jurnal, lalu dokumen asalnya. Kelompok arus kas diatur di master akun. Umur utang dan piutang sudah ada sejak langkah 22 dan 23.

**Fase 5 selesai bila** setiap subledger cocok dengan GL dan setiap angka bisa ditelusuri ke dokumen sumber.

## Fase 6 – Kesiapan produksi

### Langkah 25. UAT, beban, backup, dan deployment

1. Otomatiskan 15 skenario wajib R1 bagian 13.2 dan 12 skenario FRS di `tests/web-e2e`. Tulis skenarionya di fase modul terkait, bukan ditumpuk di akhir.
2. Uji beban 50 user dengan campuran posting dan laporan. Tetapkan target waktu respons bersama user sebelum pengujian.
3. Bangun image multi-stage non-root untuk `web`, `api`, dan `worker`. Image yang sama dipromosikan dari DEV ke UAT ke produksi.
4. Deploy berurutan: backup, migrasi, `api` dan `worker`, `web`, lalu smoke test. Migrasi mengikuti pola expand lalu contract, supaya versi sebelumnya tetap jalan saat rollback.
5. Aktifkan backup harian dan arsip WAL terenkripsi di lokasi terpisah, lalu latih restore sampai aplikasi hidup kembali.
6. Siapkan saldo awal stok, piutang, utang, dan GL, lalu cocokkan sebelum go-live. Data POC APEX tidak dimigrasi karena semuanya dummy.

**Selesai bila** semua skenario hijau di CI, restore pernah berhasil dilakukan, dan BPO menandatangani UAT.

## Yang sudah diuji

Pola inti rencana ini sudah dijalankan di PostgreSQL 18.7 dengan role runtime non-owner. Ini uji pola kecil, bukan uji aplikasi atau uji beban.

| Uji | Hasil |
| --- | --- |
| 50 pengeluaran paralel @3 dari saldo 100, update bersyarat | 33 berhasil, 17 ditolak, saldo 1, sama dengan ledger |
| Beban yang sama dengan pola POC (jumlahkan ledger, lalu insert) | Saldo akhir −17 |
| Pengeluaran lewat `on conflict` saat saldo 100 | Ditolak constraint, walau stok cukup |
| RLS tanpa konteks, dan dari organisasi lain | 0 baris terbaca, penulisan ditolak |
| 200 transaksi paralel lewat pool, dua organisasi | 0 kebocoran |
| 10 keputusan approval bersamaan | 1 pemenang |
| Prisma 7.10.1 dengan `set_config` dalam transaksi | Data terbaca hanya di dalam transaksi berkonteks |
| Migrasi Prisma dengan index `nulls not distinct` | Tidak ada drift bila `@@unique` ditulis dengan `map` yang sama |
| NestJS 12.7 dengan TypeScript 6.0 dan class-validator | Kompilasi lolos, field tak dikenal dijawab 400 |
| 120 penerimaan dan pengeluaran paralel dengan moving average dan jurnal | Nilai ledger, valuasi, dan GL sama persis; stok habis berarti nilai 0 |
| Jurnal tidak seimbang, jurnal kosong, dan baris susulan | Ketiganya ditolak saat commit |

Pola POC diuji ulang di PostgreSQL, bukan di Oracle. Kesimpulan untuk Oracle berasal dari pembacaan kode yang tidak mengunci baris saat memeriksa stok.

## Risiko utama

| Risiko | Mitigasi |
| --- | --- |
| Lingkup R1 jauh lebih besar dari pilot, terutama Finance | Rilis per fase dengan kriteria selesai; fase berikutnya tidak mulai sebelum fase ini lolos |
| COA dan matriks posting terlambat dari Finance | Sepakati tenggat dengan PIC Finance di Fase 0; langkah 10 tidak mulai tanpa itu |
| Developer melewati `DbService.run` | Aturan ESLint, dan RLS yang mengembalikan nol baris tanpa konteks |
| Prisma `migrate dev` membuang objek SQL manual | Selalu `--create-only`, tinjau SQL di PR, test katalog di CI |
| Data nyata masuk ke repo publik | Seed dummy saja, pemindaian secret di CI, atau jadikan repo privat |

## Sumber

- [Repo mnm-poc](https://github.com/iwanhe/mnm-poc) dan [Blueprint R1](MNM-ERP-SOLUTION-BLUEPRINT-NEXTJS-NESTJS-POSTGRESQL-R1.md)
- FRS pilot Master Data dan Inventory (dokumen internal)
- Blueprint Proses MBMS dari FPM (dokumen internal), melalui ringkasan keputusan D-15 s.d. D-31
- [Masa dukungan Node.js](https://endoflife.date/nodejs%20)
- Versi paket: npm registry, 26 Desember 2026
