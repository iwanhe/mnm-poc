# MBMS: Multisarana Business Management System (MVP)

> **Status (26 Desember 2026):** platform MBMS dipindah ke **Next.js, NestJS, dan PostgreSQL**.
> Aplikasi Oracle APEX di repo ini dibekukan sebagai referensi perilaku bisnis dan tidak dikembangkan lagi.
>
> - Arsitektur dan lingkup: [Solution Blueprint R1](docs/MNM-ERP-SOLUTION-BLUEPRINT-NEXTJS-NESTJS-POSTGRESQL-R1.md)
> - Langkah kerja: [Rencana implementasi R1](docs/MNM-IMPLEMENTATION-PLAN-R1.md)
> - Cara pakai: [Panduan pengguna](docs/PANDUAN-PENGGUNA.md)
>
> Panduan mulai bagian "Isi repository" berlaku untuk POC APEX.

## Menjalankan aplikasi baru

Prasyarat: Node.js 26, pnpm 12, dan Docker.

```bash
pnpm install
pnpm dev        # menyalakan PostgreSQL, menyiapkan role dan migrasi, lalu API dan web
```

Buat user pertama di terminal lain. Password sementaranya hanya tampil sekali:

```bash
pnpm create-admin
pnpm seed-demo      # opsional: isi semua master dengan data dummy
```

Admin Sistem hanya mengelola user. Untuk membuka halaman master, buat user dengan role Master Data.

| Alamat | Isi |
| --- | --- |
| http://localhost:3000 | Web (Next.js) |
| http://localhost:3001/api/v1/health/ready | API (NestJS), termasuk cek database |

Port 5432 sudah terpakai? Jalankan `MBMS_DB_PORT=5433 pnpm dev`, dan pakai variabel yang sama untuk `pnpm create-admin`.

| Perintah | Fungsi |
| --- | --- |
| `pnpm lint`, `pnpm typecheck`, `pnpm format:check` | Pemeriksaan statis |
| `pnpm test` | Unit test |
| `pnpm test:integration` | Test dengan PostgreSQL sungguhan lewat Testcontainers (perlu Docker) |
| `pnpm api-client:generate` | Membuat ulang klien API setelah endpoint berubah |
| `pnpm db:setup` | Menyiapkan role database dan menjalankan migrasi yang belum terpasang |
| `pnpm db:reset` | Mengosongkan database lokal, lalu menyiapkannya lagi |
| `pnpm db:down` | Mematikan database lokal; data tetap tersimpan |

### Login dan sesi

| Aturan | Nilai |
| --- | --- |
| Password | Minimal 12 karakter, tidak memuat username, tidak wajib ganti berkala |
| Password sementara | Wajib diganti saat login pertama |
| Salah password | Akun dikunci 15 menit setelah 5 kali gagal; satu alamat IP dibatasi 50 kali gagal per 15 menit |
| Sesi | Berakhir setelah 8 jam, atau 30 menit tanpa aktivitas |

Angkanya ada di `apps/api/src/platform/auth/auth.policy.ts`.

- Request selain GET wajib membawa header `Origin` yang sama dengan `WEB_ORIGIN`. Browser mengirimnya sendiri; di curl atau Postman, tambahkan manual.
- Di UAT dan produksi, satu reverse proxy melayani web dan meneruskan `/api` ke API. Proxy harus memakai HTTPS, dan alamatnya diisi di `TRUST_PROXY`.
- Lampiran disimpan di folder `UPLOAD_DIR`, bawaannya `apps/api/var/uploads`. Di produksi folder ini wajib diisi, tidak boleh bisa dibuka dari web, dan ikut dicadangkan bersama database. Reverse proxy harus menerima request sampai 11 MB. Dengan `UPLOAD_STORE=netlify-blobs`, lampiran masuk ke Netlify Blobs dan folder ini tidak dipakai.

### Role dan lingkup BU

Matriks 16 role ada di `apps/api/src/platform/auth/roles.ts`. Sengaja di kode, bukan di tabel: perubahan hak lewat review, dan admin tidak bisa memperluas haknya sendiri.

- Admin Sistem hanya mengelola user. Auditor hanya membaca. Keduanya tidak bisa digabung dengan role lain.
- Direktur dan Auditor membaca semua BU. Untuk bertindak, termasuk approval, Direktur tetap harus ditugaskan ke BU-nya.
- Role lain membaca dan bertindak hanya di BU yang ditugaskan.

Menambah endpoint:

1. Beri tepat satu aturan akses: `@RequirePermission('...')`, `@OwnAccount()`, atau `@Public()`. Endpoint tanpa aturan selalu ditolak.
2. Ambil konteks dengan `@Actor()`. Saring data dengan `readableBusinessUnits(ctx)`, dan panggil `assertCanActIn(ctx, buId)` sebelum mengubah data.
3. Daftarkan endpoint di matriks `apps/api/test/users.int-spec.ts`. Test mencoba setiap role ke setiap endpoint.

### Command, nomor dokumen, dan error

```ts
@Post()
@RequirePermission('goods-request.create')
@ApiIdempotencyKey()
create(@Actor() ctx: ActorContext, @IdempotencyKey() key: string, @Body() body: CreateDto) {
  return this.db.run(ctx, (tx) =>
    this.idempotency.run(tx, ctx, { operation: 'goods-request.create', key, request: { ...body } }, async () => {
      // simpan data lebih dulu, ambil nomor paling akhir
      const no = await this.numbering.next(tx, ctx, 'IQ', 'LEM', body.date);
      return { no };
    }),
  );
}
```

- Pakai `Idempotency-Key` di setiap command yang membuat dokumen atau memposting transaksi, supaya klik ganda dan kirim ulang tidak menggandakan data. Jangan pakai bila jawabannya berisi rahasia, karena jawaban ikut disimpan.
- Nomor berbentuk `PR-LEM-2026-0001`, dihitung per jenis, BU, dan tahun. Jenis dokumen ada di `numbering.service.ts`.
- Semua error berbentuk `{ code, message, details, correlationId }`. Untuk aturan bisnis, lempar `new ConflictException({ code: 'STOCK_INSUFFICIENT', message: '...', details })`. Error yang tidak dikenal dijawab 500 tanpa detail teknis; cari `correlationId`-nya di log API.

### Approval

Modul dokumen mendaftarkan handler, lalu mengajukan dokumennya. Status dokumen hanya diubah di handler, di transaksi yang sama dengan keputusannya.

```ts
onModuleInit() {
  this.approvals.register('IR', { onApproved, onRejected, onWithdrawn });
}

await this.approvals.submit(tx, ctx, {
  docType: 'IR',
  docId,
  docNo,
  title: 'Kertas duplex 310 gsm',
  businessUnitId: null, // null: berlaku di semua BU
  steps: [{ role: 'MASTER_DATA' }, ...(nonStock ? [{ role: 'FINANCE' as const }] : [])],
});
```

- Langkah dikerjakan berurutan. `assigneeId` membatasi satu langkah ke orang tertentu, misalnya supervisor departemen pemohon.
- Pengaju tidak bisa memutuskan dokumennya sendiri, dan satu orang tidak bisa memutuskan dua langkah. Pengajuan ditolak dengan `NO_APPROVER` bila orangnya tidak cukup.
- Approver bisa menunjuk pengganti untuk rentang tanggal tertentu. Pengganti harus punya semua role dan BU yang sama, dan hanya berpengaruh pada langkah yang memakai `assigneeId`. Untuk langkah lain, semua pemegang role di BU itu memang sudah bisa memutuskan.
- `history()` tidak memeriksa hak baca. Periksa dulu bahwa user boleh membaca dokumennya.

### Master data

Kode ada di `apps/api/src/modules/master-data/` dan `apps/web/src/features/master-data/`. Aturan yang berlaku untuk semua master:

- Kode dan induknya (BU sebuah gudang, gudang sebuah lokasi) tidak bisa diubah setelah disimpan, karena dipakai nomor dokumen dan riwayat stok.
- Tidak ada hapus, hanya nonaktif. Induk tidak bisa dinonaktifkan selama masih punya turunan aktif.
- Perubahan ditolak bila datanya sudah diubah orang lain sejak dibuka, dan semuanya tercatat di audit.
- Pengelola master hanya bisa mengubah data BU yang ditugaskan. Business Unit dan departemen bersama berlaku se-organisasi, jadi bisa diubah semua pengelola master. Begitu juga semua master referensi (satuan, tipe item, vendor, dan seterusnya).
- Angka desimal dikirim sebagai teks. Di web, baca isian user dengan `parseDecimal` dan tampilkan dengan `formatDecimal`: koma untuk desimal, titik hanya pemisah ribuan.
- NPWP hanya dikirim ke role dengan hak `tax-id.read`, karena NPWP perorangan sama dengan NIK.

Menambah master baru: tabel di `mdm`, daftarkan di `MASTERS` (`master-records.service.ts`), buat controller dengan decorator di `master-endpoints.ts`, lalu halaman dengan `MasterList` dan `MasterFormButton`. `warehouses.controller.ts` dan halaman Gudang adalah contoh paling lengkap.

### Dokumen dengan approval

`apps/api/src/modules/items/item-requests.service.ts` (Request Item) adalah contoh untuk dokumen berikutnya:

- Service mendaftarkan handler approval di `onModuleInit`, dan hanya service itu yang mengubah status dokumennya.
- Dokumen dibuat sebagai draft dengan `Idempotency-Key`. Hanya pembuatnya yang bisa mengubah, mengajukan, dan menariknya.
- Setiap command mengunci dokumen, memeriksa `version`, lalu memeriksa status.
- Di web, daftarkan halaman dokumennya di `features/approvals/document-link.tsx` supaya Approval Inbox bisa membukanya, dan pasang `ApprovalPanel` di halaman detail.

Untuk menghitung antar satuan, selalu pakai `UomConverter.convert`; konversi khusus item didahulukan atas konversi standar.

### Jurnal dan aturan posting

Kode ada di `apps/api/src/modules/finance/`. Modul lain tidak menulis tabel `finance` langsung:

- `PostingRules.accountFor` mencari akun menurut kegunaan, kode alasan, kategori item, dan BU. Tanpa aturan, transaksinya ditolak dengan `POSTING_RULE_MISSING`.
- `JournalService.post` menulis jurnal di transaksi yang sama dengan dokumen sumbernya. Koreksi memakai `JournalService.reverse`.
- Trigger database menolak jurnal yang tidak seimbang, tanggal di periode tertutup, dan perubahan jurnal, juga bila service-nya terlewati.

COA dan aturan posting dari `pnpm seed-demo` adalah data dummy. Jangan dipakai untuk pembukuan.

### Posting stok

Kode ada di `apps/api/src/modules/inventory/`. Tabel stok hanya ditulis `StockPostingService`:

- `post` memeriksa aturan, mengubah saldo dan nilai rata-rata, menulis ledger, dan membuat jurnalnya dalam satu transaksi.
- `reverse` membalik transaksi seluruhnya atau sebagian, dengan nilai asalnya.
- Hak user atas BU diperiksa pemanggil, karena transfer dan approval bisa menyentuh BU lain.
- `ReservationService.reserve` menahan stok untuk satu dokumen. Posting dokumen itu memakai `reserved: true`, lalu memanggil `consume`.

Form dokumen berbaris di web memakai `DocumentForm`; contohnya `features/stock/transfer-form.tsx`.

Test modul yang memakai stok cukup memanggil `stockFixture()` dari `test/support/stock-fixture.ts`. Akhiri dengan `expectReconciled()`: ledger, nilai, dan akun persediaan di GL harus selalu sama.

### Pembelian

Kode ada di `apps/api/src/modules/procurement/`. Nilai yang sudah direncanakan tetapi belum menjadi stok dibaca dari view `procurement.commitment`. View itu dihitung dari dokumennya, jadi tidak ada tabel yang perlu diperbarui saat status berubah.

Setiap view memakai `security_invoker = true` supaya RLS tetap berlaku; `database-security.int-spec.ts` memeriksanya.

### Laporan

Kode ada di `apps/api/src/modules/reports/`. Menambah laporan:

1. Buat view di schema `reporting` dengan `security_invoker = true` dan kolom `business_unit_id`.
2. Daftarkan di `report-definitions.ts`: judul, hak akses, kolom, pencarian, dan urutan. Halaman web, filter, dan ekspor CSV mengikuti definisi itu.

`pnpm --filter @mbms/api reconcile-stock` membandingkan ledger stok, nilai per item, dan akun persediaan di GL, lalu menyimpan hasilnya. Jadwalkan sekali sehari. Perintah ini keluar dengan kode 1 bila ada selisih.

### Halaman web

Menambah halaman:

1. Buat `apps/web/src/app/(workspace)/<nama>/page.tsx`. Muat data di server dengan `serverApi()`, dan tampilkan `<AccessDenied />` bila `can(user, '...')` bernilai false.
2. Daftarkan di `apps/web/src/features/shell/navigation.ts`. Menu dan breadcrumb mengikuti daftar itu. Menu yang tersembunyi bukan pengaman; yang menolak akses adalah API.
3. Pakai komponen bersama di `apps/web/src/components/`: `PageHeader`, `DataTable`, `Pagination`, `ListFilter`, `FormDrawer`, serta `ConfirmCommandDialog` untuk tombol yang mengubah data.

Client Component mengubah data lewat `browserApi`, lalu memanggil `router.refresh()`. Waktu, tanggal, dan rupiah diformat lewat `apps/web/src/lib/format.ts`.

### Database

| Role | Dipakai oleh | Hak |
| --- | --- | --- |
| `mbms_app` | API saat berjalan | Hanya hak yang diberikan per tabel, selalu tunduk pada RLS |
| `mbms_migrator` | `pnpm db:setup` dan job migrasi | Membuat objek atas nama `mbms_owner` |
| `mbms_owner` | Tidak bisa login | Pemilik semua objek |

Menambah tabel:

1. Ubah model di `apps/api/prisma/schema/`.
2. Jalankan `pnpm --filter @mbms/api db:migration:new --name <nama>`. Migrasi dibuat tanpa dijalankan.
3. Lengkapi file SQL-nya: check constraint, grant untuk `mbms_app`, dan `call core.enable_organization_rls('schema.tabel');`.
4. Jalankan `pnpm db:setup`, lalu `pnpm test:integration`. Test gagal bila tabel belum memakai RLS atau schema tidak sama dengan migrasi.

Membaca dan menulis data dari service:

```ts
await this.db.run(ctx, async (tx) => {
  await tx.businessUnit.findMany();
  await this.audit.record(tx, event); // service lain menerima tx yang sama
});
```

- `DbService.run` memasang konteks organisasi dan membuka transaksi. Tidak ada jalan lain ke database; ESLint menolak impor `pg` atau `PrismaClient` di luar `src/platform/db`.
- Isi `run` bisa diulang sampai 3 kali bila terjadi deadlock. Jangan kirim email atau panggil layanan luar di dalamnya.
- `run` tidak boleh bersarang. Teruskan `tx`.

`mbms_owner` juga tunduk pada RLS. Migrasi yang mengisi atau mengubah data harus lebih dulu menjalankan `select set_config('app.organization_id', '<id>', true);`.

Di UAT dan produksi, jalankan `db:bootstrap` sekali dengan `ADMIN_DATABASE_URL`, lalu `db:migrate` sebagai job terpisah sebelum versi baru API dinyalakan. Daftar variabel ada di `apps/api/.env.example`.

---


Prototype MVP sistem ERP **PT. Multisarana Niaga Mandiri** di **Oracle APEX 26.2** (APEXlang), untuk sandbox **oracleapex.com**. Isinya sebagai berikut.

- **Shared core**
  - Master data
  - Approval engine
  - Penomoran dokumen
  - Stock ledger
- **Printing (Job Manufacturing)**
  - Job order
  - Estimasi HPP
  - Actual job costing
- **Engineering (Project Cost Control)**
  - Proyek
  - WBS budget vs actual
  - Retensi
- **Procurement**
  - Purchase requisition dengan budget check

Semua data di repo ini **dummy**. Jangan memasukkan data nyata MNMM ke sandbox.

Rancangan lengkap ada di [`docs/MBMS-MVP-APEXlang.md`](docs/MBMS-MVP-APEXlang.md): modul, model data, business rule, dan known issue.

---

## Pilihan hosting

Kodenya sama untuk semua pilihan. Yang berbeda hanya variabel lingkungannya.

| Pilihan | Database | API dan web | Lampiran | Status |
| --- | --- | --- | --- | --- |
| Lokal | PostgreSQL di Docker | `pnpm dev` | Folder | Dipakai untuk development |
| Netlify dan Neon | Neon | Netlify Functions dan Next.js | Netlify Blobs | Untuk demo, lihat [panduannya](docs/DEPLOY-NETLIFY-NEON.md) |
| Docker di OCI | PostgreSQL | Container | Folder di volume | Image dan compose produksinya belum dibuat |

## Isi repository

| Path | Isi |
| --- | --- |
| `apex/mbms/` | Source aplikasi APEXlang: 34 halaman, shared components, theme |
| `dist/mbms-apexlang.zip` | Zip siap import ke App Builder |
| `database/mbms_install.sql` | Script instalasi gabungan (tabel, package, trigger, view, data dummy) untuk SQL Workshop |
| `database/install/0*.sql` | Sumber script per bagian, dijalankan berurutan |
| `database/install/99_deinstall.sql` | Menghapus semua objek MBMS (sandbox saja) |
| `database/admin/create_demo_users.sql` | Membuat akun workspace demo dan mendaftarkan role MBMS (`remove_demo_users.sql` untuk menghapus) |
| `apex-static/mbms-nav-fix.js` | Workaround side menu di HP (bug Universal Theme 26.2.1) |
| `tools/apexgen/` | Generator scaffold `.apx` dan pemeriksa struktur |
| `scripts/` | `build-install-sql.sh` (gabung SQL), `package-apex.sh` (buat zip), `oci-sql.sh` (SQLcl ke ADB via wallet) |
| `tests/e2e/` | Test Playwright: regression side menu dan smoke test halaman |
| `.github/workflows/` | `validate-apex.yml` (SQLcl `apex validate`), `e2e-playwright.yml` (E2E ke oracleapex.com), `deploy-oci.yml` (deploy ke APEX di OCI) |
| `.claude/skills/apexlang/` | Skill APEXlang resmi dari [oracle/skills](https://github.com/oracle/skills) (26.1 dan 26.2) |

---

## Instalasi di oracleapex.com

### Prasyarat

- Workspace di [oracleapex.com](https://oracleapex.com) yang menjalankan APEX **26.2**. Cek di Help → About.
- Akun Anda adalah **workspace administrator**, karena hanya admin yang bisa membuat user.

### 1. Pasang objek database

1. Buka **SQL Workshop → SQL Scripts → Upload**, lalu pilih [`database/mbms_install.sql`](database/mbms_install.sql).
2. Klik **Run**, lalu periksa hasilnya. Semua statement harus sukses (0 error).

Script ini membuat:

- 16 tabel (`SYS_`, `MDM_`, `PRT_`, `PRJ_`, `PUR_`, `INV_`)
- 4 package: `MBMS_SEC`, `MBMS_DOC`, `MBMS_INV`, `MBMS_APPROVAL`
- trigger business rule
- 8 view
- data dummy:
  - 2 BU, 4 gudang/lokasi, 3 customer, 4 vendor, 7 item
  - stok awal
  - job order brosur 10.000 lembar (APPROVED) dan 1 job draft
  - proyek conveyor dengan 6 WBS (APPROVED)
  - material issue
  - 1 PR draft

> **Instal ulang dari nol:** jalankan dulu `database/install/99_deinstall.sql`, baru `mbms_install.sql`. Semua data MBMS akan terhapus.

### 2. Import aplikasi

1. Buka **App Builder → Import**, lalu pilih [`dist/mbms-apexlang.zip`](dist/mbms-apexlang.zip) apa adanya, tanpa diekstrak.
2. Bila aplikasi sudah ada, pilih **Replace Existing Application**.
3. Jalankan aplikasi. Login memakai **akun workspace APEX** (authentication: Oracle APEX Accounts).

> Bila import gagal dengan `ORDS Authentication request failed. Reason: Not Found`, buka **SQL Workshop → RESTful Services**. Klik **Register Schema with ORDS** bila tombol itu tersedia, lalu ulangi import.

### 3. Buat user workspace dan role MBMS

Hak akses MBMS memakai **role di tabel `SYS_USER_ROLE`**, bukan ACL APEX. Setiap orang tetap butuh **akun workspace APEX** untuk login.

**Cara cepat (script SQL, disarankan).** Script ini membuat semua akun di tabel bawah sekaligus mendaftarkan rolenya, sehingga langkah 4 tidak perlu lagi.

1. Login sebagai **workspace administrator**.
2. Opsional, sebelum Run, ubah konstanta di awal blok `declare` pada salinan file yang akan diupload:

   | Konstanta | Default | Fungsi |
   | --- | --- | --- |
   | `c_password` | `null` | `null`: password **acak** per user. Diisi: **semua user memakai password yang Anda tentukan**. |
   | `c_extra_admin` | `null` | Username workspace Anda sendiri, untuk didaftarkan sebagai `ADMIN` MBMS. Tanpa ini, setelah `MBMS_ADMIN` terdaftar, menu Administration hanya bisa dibuka lewat `MBMS_ADMIN`. |
   | `c_email_domain` | `example.com` | Domain email dummy: `<username>@<domain>`. |
   | `c_workspace` | `null` | Hanya diisi bila dijalankan lewat SQLcl, bukan SQL Workshop. |

   Contoh **password sama untuk semua user**:

   ```sql
   c_password     constant varchar2(100) := 'Demo#Mbms2026';
   ```

   Password harus lolos password policy workspace. Biasanya: campuran huruf besar, huruf kecil, angka, dan tanda baca, serta tidak mengandung username. Bila tidak lolos, `APEX_UTIL.CREATE_USER` akan error.
3. Buka **SQL Workshop → SQL Scripts → Upload** → [`database/admin/create_demo_users.sql`](database/admin/create_demo_users.sql) → **Run**.
4. Buka hasil run (**View Results**). Output berisi password tiap user, baik acak maupun yang Anda tentukan. Password acak tidak disimpan di mana pun, jadi **catat sekarang**.

Catatan:

- **Aman dijalankan ulang.** User yang sudah ada **tidak diubah**, termasuk password-nya, dan role tidak diduplikasi.
- **Mengganti password user yang sudah terlanjur dibuat**, misalnya dari acak ke password sendiri:
  1. Jalankan [`database/admin/remove_demo_users.sql`](database/admin/remove_demo_users.sql). Akun demo dan role MBMS-nya dihapus.
  2. Jalankan lagi `create_demo_users.sql` dengan `c_password` yang sudah diisi. Role terdaftar ulang otomatis.

  Alternatif: ubah password per user di **Administration → Manage Users and Groups**.
- **Jangan commit password.** Edit `c_password` hanya di salinan yang diupload. File di repository tetap `null`.
- **Menghapus semua user demo:** jalankan `remove_demo_users.sql`. Akun lain, termasuk akun Anda, tidak disentuh.

**Cara manual:**

1. Buka menu user (kanan atas) → **Administration** → **Manage Users and Groups** → **Create User**.
2. Isi **Username**, **Email**, dan **Password**.
3. Untuk sandbox, set *Require Change of Password on First Use* = **No**.
4. Lanjutkan ke langkah 4 untuk mendaftarkan role.

User yang dibuat. Nama di bawah ini adalah saran, boleh diganti asal konsisten.

| Username | Role MBMS | Dipakai untuk |
| --- | --- | --- |
| `MBMS_ADMIN` | `ADMIN` | Kelola user & role, master data, document type. Boleh memakai akun Anda sendiri. |
| `MBMS_SALES` | `SALES` | Customer, membuat & submit Job Order |
| `MBMS_PRINT_MGR` | `PRINT_MGR` | Approve Job Order, update progres produksi |
| `MBMS_PM` | `PROJECT_MGR` | Membuat proyek, WBS & budget, submit budget, membuat PR proyek |
| `MBMS_ENG_MGR` | `ENG_MGR` | Approve budget proyek (level 1) |
| `MBMS_DIRECTOR` | `DIRECTOR` | Approval level 2: budget proyek > 100 jt, PR > 50 jt |
| `MBMS_PROC` | `PROCUREMENT` | Approve PR (level 1), kelola vendor & item |
| `MBMS_WH` | `WAREHOUSE` | Transaksi stok: receipt, issue, return, adjustment |
| `MBMS_FIN` | `FINANCE` | Lihat costing, kelola master data |
| `MBMS_E2E` | *(tidak perlu role)* | Akun khusus test otomatis Playwright (opsional) |

Ringkasan hak akses per role (Blueprint 6.2):

| Area | Role yang diizinkan |
| --- | --- |
| Form master data | `ADMIN`, `FINANCE`, `PROCUREMENT`, `SALES` |
| Form Job Order | `PRINT_MGR`, `SALES`, `DIRECTOR` |
| Form Project & WBS | `PROJECT_MGR`, `ENG_MGR`, `DIRECTOR` |
| Form Stock Transaction | `WAREHOUSE` |
| Purchase Requisition | semua user yang login |
| Administration | `ADMIN` |
| Halaman laporan/daftar | semua user yang login |

Aturan yang berlaku untuk semua role:

- Role `ADMIN` otomatis lolos semua pemeriksaan role.
- **Maker-checker** selalu berlaku: pengaju tidak bisa menyetujui dokumennya sendiri, termasuk bila ia ADMIN.

### 4. Daftarkan role di aplikasi (hanya untuk cara manual)

Bila memakai `create_demo_users.sql`, langkah ini sudah otomatis. Halaman di bawah tetap bisa dipakai untuk menambah atau mengubah role.

1. Login ke MBMS sebagai `MBMS_ADMIN`.
   > **Mode bootstrap:** selama belum ada satu pun user ber-role `ADMIN`, semua user dianggap ADMIN. Ini supaya admin pertama bisa mendaftarkan dirinya sendiri.
2. Buka **Administration → Users & Roles → Create**.
3. Daftarkan **`MBMS_ADMIN` sebagai `ADMIN` terlebih dahulu**. Setelah itu mode bootstrap berakhir.
4. Daftarkan user lain sesuai tabel di langkah 3. Username harus sama persis dengan username workspace. Huruf besar/kecil tidak berpengaruh.

Satu user boleh punya lebih dari satu role: buat satu baris per role.

---

## Simulasi (alur demo)

Jalankan skenario berikut setelah instalasi. Gunakan **browser/jendela private berbeda** untuk tiap user, supaya sesinya tidak tercampur.

### A. Printing: Job Order → Approval → Material Issue → Job Costing

| # | User | Langkah | Hasil yang diharapkan |
| --- | --- | --- | --- |
| 1 | `MBMS_SALES` | **Printing → Job Orders** → buka job **"Kemasan karton lipat 3 warna"** (DRAFT). Periksa imposition, toleransi insheet, dan estimasi biaya, lalu klik **Submit for Approval**. | Status menjadi `SUBMITTED`; field estimasi terkunci. |
| 2 | `MBMS_SALES` | Buka **Approval Inbox**. | Dokumen tampil, tetapi **Bisa Saya Proses = N**. Pengaju tidak bisa approve sendiri. |
| 3 | `MBMS_PRINT_MGR` | **Approval Inbox** → buka dokumen JO → **Approve**. | JO menjadi `APPROVED`. Est. HPP 11,7 jt < limit, jadi tidak ada level 2. |
| 4 | `MBMS_WH` | **Inventory → Stock Transactions → Create**: tipe **ISSUE**, gudang `WH-PRINT`, item `PRT-PAP-AP150`, qty `1300`, Job Order = job tadi. Biaya satuan dikosongkan. | Nomor `MI-PRT-2026-xxxx` terbentuk; biaya dihitung dari rata-rata (1.600/lembar). |
| 5 | `MBMS_WH` | Coba ISSUE `PRT-PAP-AP150` qty `999999`. | Ditolak: **"Stok tidak cukup"**. |
| 6 | `MBMS_PRINT_MGR` | Buka JO → ubah Status ke `IN_PROGRESS`, isi Qty Produced `5000` dan Qty Reject `150`. | Tersimpan; spesifikasi & estimasi tetap terkunci. |
| 7 | siapa saja | **Printing → Job Costing (HPP)**. | Est. HPP vs HPP aktual, varians, waste % vs toleransi, dan margin per job. |

### B. Engineering: Proyek → Budget WBS → Approval 2 level

| # | User | Langkah | Hasil yang diharapkan |
| --- | --- | --- | --- |
| 1 | `MBMS_PM` | **Engineering → Projects → Create**: nama "Ducting Pabrik Bekasi", customer `C-0002`, nilai kontrak `150.000.000`, retensi 5%. Klik **Create**. | Nomor `PJ-ENG-2026-xxxx`, status `DRAFT`. |
| 2 | `MBMS_PM` | **WBS & Budget vs Actual → Create** untuk proyek tersebut. Tambahkan beberapa WBS dengan total **> 100 jt**, misalnya 1.0 Design 15 jt, 2.0 Material 70 jt, 3.0 Fabrikasi 30 jt. | Budget per WBS tampil. |
| 3 | `MBMS_PM` | Buka proyek → **Submit for Approval**. | Status `SUBMITTED`; budget WBS terkunci. |
| 4 | `MBMS_ENG_MGR` | **Approval Inbox** → Approve (level 1). | Muncul approval **level 2** untuk `DIRECTOR`, karena budget 115 jt > 100 jt. |
| 5 | `MBMS_DIRECTOR` | **Approval Inbox** → Approve (level 2). | Proyek menjadi `APPROVED`. |
| 6 | siapa saja | **Project Summary**. | Nilai kontrak, retensi, budget, aktual, planned margin, peringatan rugi/terlambat. |

Variasi penolakan: di langkah 4, klik **Reject**. Catatan wajib diisi. Proyek kembali `REJECTED` dan bisa diedit lalu diajukan ulang.

### C. Procurement: PR proyek dengan budget control (BR-03)

Dari data dummy, sisa anggaran WBS 2.0 proyek conveyor adalah **80 jt − 42,8 jt (aktual) = 37,2 jt**.

| # | User | Langkah | Hasil yang diharapkan |
| --- | --- | --- | --- |
| 1 | `MBMS_PM` | **Procurement → Purchase Requisitions** → buka PR draft "Tambahan material frame conveyor". Klik angka **Jml Baris** untuk melihat 2 baris (7,4 jt). Kembali, lalu **Submit for Approval**. | Lolos cek anggaran; status `SUBMITTED`. |
| 2 | `MBMS_PROC` | **Approval Inbox** → Approve. | PR `APPROVED`. Nilai 7,4 jt < 50 jt, jadi tanpa level 2. |
| 3 | `MBMS_PM` | Buat PR baru: tujuan **Engineering Project**, proyek conveyor, WBS **2.0**. Di **PR Lines** tambahkan item `ENG-STL-PLT6` qty `15` × `2.100.000` (31,5 jt). Lalu Submit. | Ditolak: **"Anggaran tidak cukup. Sisa anggaran: 29,800,000, nilai PR: 31,500,000"** (37,2 jt − 7,4 jt committed). Pemisah ribuan mengikuti NLS database. |
| 4 | siapa saja | **WBS & Budget vs Actual**. | Kolom Aktual, Committed (PR), dan Sisa Anggaran per WBS. |

### D. Kontrol yang bisa dicoba

- **Transaksi stok tidak bisa diubah/dihapus.** Koreksi dilakukan dengan transaksi `ADJ_IN`/`ADJ_OUT`/`RETURN` (reversal, BR-07).
- **Issue material ke job/proyek yang belum approved** ditolak (BR-05).
- **Dokumen berstatus `SUBMITTED`** tidak bisa diedit; tombol simpan hilang dan database juga menolak (BR-02).
- **Penomoran dokumen** mengikuti format `PREFIX-BU-TAHUN-NNNN`. Prefix dan approval matrix bisa diubah di **Administration → Document Types & Approval** (D-11).
- **Menu di HP** tetap terbuka setelah tombol ☰ ditekan (workaround Universal Theme 26.2.1).

---

## CI/CD dan test otomatis

| Workflow | Kapan | Isi |
| --- | --- | --- |
| **Validate APEXlang** (`validate-apex.yml`) | Push ke `main`/`claude/**` atau PR yang mengubah `apex/` | Pemeriksaan struktur, SQLcl `apex validate` (tanpa database), lalu artifact zip siap import |
| **E2E Playwright** (`e2e-playwright.yml`) | Manual (Run workflow), setelah import versi baru | Regression side menu di HP/desktop dan smoke test 15 halaman ke aplikasi di oracleapex.com |
| **Deploy to OCI** (`deploy-oci.yml`) | Manual (Run workflow) | Validate, preflight (APEX >= 26.2, workspace, objek MBMS), opsional install objek DB, `apex import` ke schema `XTDCLATRX` di Autonomous Database |

Secret untuk E2E (Settings → Secrets and variables → Actions):

- `APEX_APP_URL`: URL aplikasi, misalnya `https://oracleapex.com/ords/r/<workspace>/mbms`.
- `APEX_USERNAME` / `APEX_PASSWORD`: sebaiknya `MBMS_E2E`.

Detail ada di [`tests/e2e/README.md`](tests/e2e/README.md).

### Deploy ke APEX di OCI (`deploy-oci.yml`)

Setup sekali di **Settings → Environments → New environment** `oci-xtdclatrx`. Sebaiknya aktifkan **Required reviewers**.

| Jenis | Nama | Isi |
| --- | --- | --- |
| Secret | `ADB_WALLET_BASE64` | Wallet ADB dalam base64: `base64 -w0 Wallet_xxx.zip` (macOS: `base64 -i Wallet_xxx.zip`) |
| Secret | `DB_USERNAME` | `XTDCLATRX` |
| Secret | `DB_PASSWORD` | Password schema (tanpa tanda kutip ganda) |
| Variable | `DB_TNS_ALIAS` | Alias di `tnsnames.ora` wallet, misalnya `xxx_high` |
| Variable | `APEX_WORKSPACE` | Workspace APEX yang memakai schema `XTDCLATRX` |
| Variable | `APEX_APP_ID` | Opsional. Application ID tujuan; kosong = ID dari import |

Jalankan dari **Actions → Deploy to OCI (APEX) → Run workflow**:

- `install_db`: pasang objek DB dan data dummy. Hanya jalan bila schema **belum** berisi objek MBMS; bila sudah ada, workflow berhenti tanpa mengubah apa pun.
- `deploy_app`: import `apex/mbms`. Aplikasi yang sudah ada dengan ID sama akan diganti.
- `confirm_schema`: ketik `XTDCLATRX`. Harus sama dengan `DB_USERNAME`.

Workflow gagal di preflight bila APEX target < 26.2 atau schema tidak terdaftar di workspace. Runner GitHub harus bisa mengakses ADB port 1522. Bila ADB memakai access control list atau private endpoint, pakai self-hosted runner di dalam VCN. User demo (`create_demo_users.sql`) tetap dijalankan manual.

---

## Pengembangan

1. Ubah `tools/apexgen/gen_mbms.py` (halaman, LOV, menu) atau `database/install/0*.sql`.
2. Regenerate dan cek:
   ```bash
   python3 tools/apexgen/gen_mbms.py              # tulis ulang apex/mbms
   python3 tools/apexgen/check_apx.py apex/mbms   # cek struktur
   scripts/build-install-sql.sh                   # gabung SQL → database/mbms_install.sql
   scripts/package-apex.sh                        # zip → dist/mbms-apexlang.zip
   ```
3. Push. GitHub Actions menjalankan `apex validate`.
4. Import zip ke oracleapex.com, lalu jalankan workflow E2E.

> Generator hanya untuk baseline. Bila aplikasi sudah diubah lewat Page Designer, **export ulang dari APEX** (format APEXlang), lalu commit ke `apex/mbms`. Setelah itu export menjadi sumber kebenaran, dan generator tidak dipakai lagi untuk bagian yang sudah diubah.

## Known issues

- **Side menu di HP menutup sendiri:** bug Universal Theme 26.2.1, diatasi dengan `apex-static/mbms-nav-fix.js`. Lihat [`docs/MBMS-MVP-APEXlang.md`](docs/MBMS-MVP-APEXlang.md) bagian 9.
- **Di luar MVP:**
  - PO, GR dari PO, 3-way match
  - GL/pajak
  - PPC & scheduling mesin
  - QC
  - Subkon
  - Change order
  - Timesheet
  - Progress billing PSAK 72
