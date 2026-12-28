# Panduan Pengguna MBMS

- [Mulai di sini](#mulai-di-sini)
- [Approval dan pengganti](#approval-dan-pengganti)
- [Master data](#master-data)
- [Stok, permintaan barang, dan tools](#stok-permintaan-barang-dan-tools)
- [Pembelian](#pembelian)
- [Penjualan](#penjualan)
- [Produksi dan QC](#produksi-dan-qc)
- [Proyek](#proyek)
- [Utang, piutang, serta kas dan bank](#utang-piutang-serta-kas-dan-bank)
- [Pembukuan, tutup buku, dan laporan](#pembukuan-tutup-buku-dan-laporan)
- [Kelola user, dan bila ada kendala](#kelola-user-dan-bila-ada-kendala)

## Mulai di sini

Baca bagian ini dan bagian Approval dulu, lalu langsung ke bagian yang sesuai dengan pekerjaan Anda. Semua gambar diambil dari aplikasi demo dan memakai data contoh.

```mermaid
flowchart LR
  subgraph Membeli
    direction LR
    A1["PR<br/>User Departemen"] --> A2["RFQ dan PO<br/>Procurement"] --> A3["Terima barang<br/>Gudang"] --> A4["Faktur vendor<br/>Finance"] --> A5["Pembayaran<br/>Finance"]
  end
  subgraph Menjual
    direction LR
    B1["Quotation, SO<br/>Sales"] --> B2["Job Order<br/>PPIC, Produksi"] --> B3["Uji mutu<br/>Quality Control"] --> B4["Surat jalan<br/>Gudang, Sales"] --> B5["Faktur, kas<br/>Finance"]
  end
  subgraph Proyek["Mengerjakan proyek"]
    direction LR
    C1["Quotation<br/>Sales"] --> C2["Anggaran<br/>Manajer Proyek"] --> C3["Work Order<br/>Manajer Proyek"] --> C4["Klaim, BAST<br/>Manajer Proyek"] --> C5["Faktur, kas<br/>Finance"]
  end
  Membeli & Menjual & Proyek --> J["Jurnal, laporan keuangan,<br/>dan tutup buku"]
```

Alamat aplikasi, username, dan password diberikan oleh Admin Sistem.

### Masuk

1. Buka alamat MBMS, lalu isi username dan password Anda.
2. Kalau baru pertama kali masuk dengan akun dari Admin Sistem, Anda diminta mengganti password sementaranya. Password baru minimal 12 karakter.
3. Untuk keluar atau ganti password lagi, klik nama Anda di kanan atas.

![Halaman masuk MBMS](panduan-pengguna/01-halaman-masuk-mbms.png)

*Halaman masuk.*

Kalau lima kali salah password, akun terkunci selama 15 menit. Anda juga harus masuk lagi setelah 8 jam, atau kalau MBMS dibiarkan 30 menit tanpa dipakai.

### Menu dan beranda

Di beranda Anda bisa melihat role, Business Unit (BU), dan jumlah dokumen yang menunggu keputusan Anda. Menu di kiri hanya berisi halaman yang boleh Anda buka, jadi wajar kalau berbeda dengan menu rekan Anda. Di HP, ketuk ikon tiga garis di kiri atas untuk membuka menu.

![Beranda untuk role Sales](panduan-pengguna/02-beranda-untuk-role-sales.png)

*Beranda Sales di komputer. Menunya hanya yang dipakai Sales.*

![Beranda dan menu di HP](panduan-pengguna/03-beranda-dan-menu-di-hp.png)

*Tampilan di HP, sebelum dan sesudah menunya dibuka.*

### Siapa mengerjakan apa

| Role | Tugas utama |
| --- | --- |
| Master Data | Item, customer, vendor, gudang, lokasi |
| Sales | Inquiry, quotation, Sales Order, tanda terima |
| Procurement | RFQ dan Purchase Order |
| Gudang | Terima, keluar, transfer, kirim, hitung stok |
| PPIC | Recipe, Job, material, snapshot opname |
| Manajer Produksi | Menyetujui recipe dan Job |
| Operator Produksi | Memakai material dan melapor hasil |
| Quality Control | Menguji lot |
| Supervisor QC | Spesifikasi uji dan keputusan lot |
| Manajer Proyek | Proyek, Work Order, klaim progres |
| Manajer Engineering | Menyetujui anggaran dan klaim |
| Finance | Faktur, pembayaran, jurnal, tutup buku |
| User Departemen | Meminta barang, tools, dan pembelian |
| Supervisor Departemen | Menyetujui permintaan departemennya |
| Direktur | Keputusan akhir, melihat semua BU |
| Auditor | Membaca semua BU, tanpa mengubah |
| Admin Sistem | Mengelola user, tanpa transaksi dan approval |

Harga, biaya, dan margin hanya terlihat oleh role yang memerlukannya. Orang Gudang, misalnya, menerima barang PO tanpa melihat harganya.

### Arti status dokumen

| Status | Artinya |
| --- | --- |
| Draft | Masih bisa diubah, belum dikirim ke siapa pun |
| Menunggu approval | Isinya terkunci. Pembuatnya bisa menarik kembali dengan **Tarik** |
| Disetujui | Sudah berlaku dan bisa diproses ke langkah berikutnya |
| Selesai atau ditutup | Tidak menerima transaksi lagi |
| Dibatalkan | Tidak dipakai, tetapi tetap tersimpan sebagai riwayat |

Untuk dokumen yang perlu persetujuan, klik juga **Ajukan** setelah menyimpan. Sebelum diajukan, approver belum melihatnya.

## Approval dan pengganti

### Memutuskan dokumen

1. Buka **Approval Inbox**. Isinya hanya dokumen yang menunggu keputusan Anda.
2. Klik nomor dokumen untuk memeriksa isinya.
3. Klik **Setujui**. Kalau tidak setuju, klik **Tolak** dan tulis alasannya.

![Approval Inbox Direktur](panduan-pengguna/04-approval-inbox-direktur.png)

*Approval Inbox Direktur dengan satu quotation yang menunggu.*

Di halaman dokumen ada kotak Approval yang menunjukkan siapa yang sudah memutuskan dan siapa berikutnya. Letaknya di kanan, atau di bawah isi dokumen kalau layarnya kecil. Anda tidak bisa menyetujui dokumen buatan sendiri, walaupun role Anda approver.

![Kotak Approval di permintaan barang](panduan-pengguna/05-kotak-approval-di-permintaan-barang.png)

*Kotak Approval di kanan menunjukkan giliran siapa sekarang.*

### Siapa yang menyetujui

| Dokumen | Disetujui oleh |
| --- | --- |
| Permintaan barang, pinjam tools | Supervisor departemen |
| Purchase Requisition | Supervisor departemen, lalu Direktur bila di atas Rp50 juta |
| Purchase Order | Finance, lalu Direktur bila di atas Rp50 juta |
| Price list, quotation, tutup Sales Order yang kurang kirim | Direktur |
| Request item | Master Data, ditambah Finance bila tidak masuk stok |
| Request customer | Master Data |
| Recipe dan Job | Manajer Produksi |
| Tambahan material Job | Manajer Produksi. Untuk kertas, Direktur |
| Buka kembali Job atau periode | Direktur |
| Anggaran proyek | Manajer Engineering, lalu Direktur |
| Klaim progres | Manajer Engineering, lalu Direktur bila ada progres yang turun |
| Stock opname | Finance |
| Faktur vendor yang harganya berbeda dari PO | Finance lain, lalu Direktur bila di atas Rp50 juta |
| Faktur biaya umum, pembayaran vendor, nota kredit, jurnal manual | Finance lain, lalu Direktur bila di atas Rp50 juta |

Direktur bisa melihat semua BU, tapi hanya bisa menyetujui di BU yang ditugaskan kepadanya.

### Menunjuk pengganti

Lakukan ini sebelum Anda cuti atau dinas.

1. Buka **Pengganti saya**, lalu klik **Tunjuk pengganti**.
2. Pilih orangnya, tanggal mulai, dan tanggal terakhir. Klik **Simpan**.

Yang bisa dipilih hanya user dengan semua role dan BU yang sama dengan Anda. Selama tanggal itu, ia bisa memutuskan approval yang ditujukan khusus kepada Anda. Anda sendiri tetap bisa memutuskannya.

![Formulir tunjuk pengganti](panduan-pengguna/06-formulir-tunjuk-pengganti.png)

*Menunjuk pengganti untuk rentang tanggal tertentu.*

## Master data

Hanya role Master Data yang bisa mengubah master. Role lain bisa melihatnya dan mengajukan item baru.

### Item

Di **Daftar item**, cari item lewat kolom cari atau saringan kategori, lalu klik **Terapkan**. Klik **Tambah item** untuk membuat item baru. Klik **Ubah** kalau perlu memperbaiki nama, stok minimum, atau kode ERP.

Item yang sudah tidak dipakai cukup dinonaktifkan. Riwayat transaksinya tetap tersimpan.

![Daftar item](panduan-pengguna/07-daftar-item.png)

*Daftar item untuk role Master Data.*

### Mengajukan item baru

1. Buka **Request item**, lalu buat request baru.
2. Tulis nama item lengkap dengan merek, ukuran, dan spesifikasinya, lalu pilih kategori dan satuan.
3. Matikan **Masuk stok** kalau yang diajukan jasa, biaya, atau aset.
4. Isi alasan dan pemakaiannya, simpan, lalu klik **Ajukan**.

Master Data yang memutuskan. Kalau itemnya tidak masuk stok, Finance juga harus menyetujui.

![Formulir request item](panduan-pengguna/08-formulir-request-item.png)

*Request item dari Sales.*

### Mengajukan customer baru

Sales mengajukannya lewat **Request customer**: isi nama, NPWP, alamat, dan kontak, lalu ajukan ke Master Data. NPWP boleh diketik dengan titik dan strip.

### Vendor, lokasi, dan konversi satuan

| Master | Kegunaannya |
| --- | --- |
| Vendor | Pemasok barang dan subkontraktor, beserta termin pembayarannya |
| Gudang, lokasi, bin | Tempat stok disimpan. Tipe lokasi membedakan bahan baku, barang jadi, produksi, dan penahanan |
| Konversi satuan | Misalnya 1 rim sama dengan 500 lembar. Bisa berlaku umum atau khusus satu item |
| Departemen | Tempat biaya dibebankan dan supervisor ditentukan |
| Mesin | Dipakai recipe, Job, dan Work Order |
| Kode alasan | Alasan barang masuk dan keluar di luar dokumen |
| Termin pembayaran | Menentukan tanggal jatuh tempo faktur |

![Daftar lokasi](panduan-pengguna/09-daftar-lokasi.png)

*Daftar lokasi. Halaman master lain memakai susunan yang sama.*

## Stok, permintaan barang, dan tools

### Melihat stok

Buka **Saldo stok** untuk melihat stok per lokasi, lot, dan pemilik. Saldo adalah jumlah fisiknya, sedangkan Tersedia adalah yang belum dipesan dokumen lain. Pergerakannya ada di **Transaksi stok**, dan status mutunya di **Lot**.

![Saldo stok](panduan-pengguna/10-saldo-stok.png)

*Saldo stok per lokasi, lot, dan pemilik.*

### Barang masuk dan keluar di luar dokumen

Pakai cara ini hanya untuk saldo awal dan kejadian khusus. Barang dari vendor dicatat lewat penerimaan PO.

1. Gudang membuka **Saldo stok**, lalu klik **Barang masuk**. Untuk barang keluar, klik **Keluarkan** di baris stoknya.
2. Pilih alasan, item, dan lokasi, lalu isi qty.
3. Kalau itemnya memakai lot, isi juga nomor lotnya. Simpan.

![Formulir barang masuk](panduan-pengguna/11-formulir-barang-masuk.png)

*Mencatat saldo awal kertas dengan nomor lotnya.*

### Transfer

1. Buka **Transfer** dan buat transfer baru. Pilih jenisnya: dalam gudang, antar gudang, atau ke produksi.
2. Pilih tujuan dan stok asal, lalu isi qty. Semua baris harus dari lokasi yang sama.
3. Klik **Pindahkan**. Kalau barangnya perlu ditahan dulu, klik **Pesan stok** sebelumnya.
4. Untuk transfer antar gudang, statusnya Dalam perjalanan sampai gudang tujuan menghitung fisiknya dan klik **Terima**.

![Formulir transfer](panduan-pengguna/12-formulir-transfer.png)

*Transfer antar gudang dari Printing ke Engineering.*

![Transfer dalam perjalanan](panduan-pengguna/13-transfer-dalam-perjalanan.png)

*Gudang tujuan mengklik Terima setelah menghitung fisiknya.*

### Meminta barang

1. User Departemen membuat permintaan di **Permintaan barang**. Biayanya masuk ke departemen yang dipilih.
2. Klik **Ajukan**, lalu tunggu supervisor departemen menyetujui.
3. Gudang membuka permintaan itu, klik **Keluarkan barang**, lalu pilih lokasi atau lotnya.

![Formulir permintaan barang](panduan-pengguna/14-formulir-permintaan-barang.png)

*Permintaan dari User Departemen.*

![Gudang mengeluarkan barang](panduan-pengguna/15-gudang-mengeluarkan-barang.png)

*Gudang memilih stok yang dikeluarkan.*

Kalau sparepart bekasnya harus kembali, nyalakan pilihan itu saat meminta. Nanti Gudang mencatatnya dengan **Terima bekas**. Kalau sisanya tidak jadi diambil, klik **Tutup sisa**.

### Meminjam tools

1. Buat peminjaman di **Peminjaman tools**. Isi nama peminjam, rencana kembali, dan alatnya, lalu klik **Ajukan**.
2. Setelah supervisor menyetujui, Gudang klik **Serahkan**.
3. Saat alatnya kembali, Gudang klik **Terima kembali**. Kalau ada yang hilang atau rusak, catat setelah itu sebagai barang keluar.

![Formulir pinjam tools](panduan-pengguna/16-formulir-pinjam-tools.png)

*Mengisi peminjaman tools.*

### Stock opname

Setiap gudang hanya bisa punya satu opname per bulan.

1. Finance membuka **Stock opname**, lalu klik **Rencanakan opname**.
2. PPIC klik **Ambil snapshot**. Sejak saat itu stok di lokasi tersebut tidak bisa bergerak sampai opname selesai.
3. Gudang mengisi hasil hitung, catatan selisih, dan nomor berita acara, lalu klik **Ajukan**.
4. Finance menyetujui, dan selisihnya langsung masuk ke stok dan jurnal.

![Merencanakan opname](panduan-pengguna/17-merencanakan-opname.png)

*Finance merencanakan opname.*

![Mengisi hasil hitung](panduan-pengguna/18-mengisi-hasil-hitung.png)

*Gudang mengisi hasil hitung dan alasan selisihnya.*

![Opname menunggu approval](panduan-pengguna/19-opname-menunggu-approval.png)

*Finance memeriksa selisih sebelum menyetujui.*

### Konversi aval

Gudang mengubah waste menjadi aval di **Konversi aval**, dengan mengisi berat timbang dan nomor berita acara. Periksa beratnya sebelum menyimpan, karena catatan ini tidak bisa diubah. Tanggalnya selalu hari itu.

![Formulir konversi aval](panduan-pengguna/20-formulir-konversi-aval.png)

*Formulir konversi waste menjadi aval.*

## Pembelian

Pembelian dimulai dari Purchase Requisition (PR), lalu penawaran vendor (RFQ), Purchase Order (PO), dan penerimaan barang.

### 1. Membuat PR

PR dibuat oleh User Departemen, PPIC, atau Manajer Proyek di menu **Purchase Requisition**. Isi tanggal kebutuhan, item, qty, dan perkiraan harga, lalu klik **Ajukan**. Supervisor departemen menyetujuinya. Kalau nilainya di atas Rp50 juta, Direktur juga harus menyetujui.

![Formulir Purchase Requisition](panduan-pengguna/21-formulir-purchase-requisition.png)

*Mengisi PR untuk kertas.*

### 2. Meminta penawaran

1. Procurement membuka **Kebutuhan pembelian**. Di sini terkumpul barang dari PR yang sudah disetujui tapi belum dipesan.
2. Centang barangnya, boleh dari beberapa PR, lalu klik **Buat RFQ**.
3. Setiap kali ada vendor yang menjawab, klik **Catat penawaran** di halaman RFQ.
4. Bandingkan harganya. Total terendah diberi tanda Termurah. Klik **Pilih** pada vendor yang dipakai.

![Kebutuhan pembelian](panduan-pengguna/22-kebutuhan-pembelian.png)

*Dua barang dari dua PR digabung menjadi satu RFQ.*

![Perbandingan penawaran vendor](panduan-pengguna/23-perbandingan-penawaran-vendor.png)

*Penawaran dua vendor dibandingkan di satu halaman.*

Kalau tidak perlu membandingkan harga, langsung klik **Buat PO tanpa RFQ**.

### 3. Membuat PO

Periksa vendor, termin, dan harganya, lalu klik **Ajukan**. Finance menyetujui dulu, lalu Direktur kalau nilainya di atas Rp50 juta.

Kalau PO yang sudah disetujui perlu diubah, klik **Buat perubahan**, lalu ajukan lagi. Isi yang lama tetap tersimpan di riwayat.

![Purchase Order menunggu approval](panduan-pengguna/24-purchase-order-menunggu-approval.png)

*PO yang menunggu keputusan Finance.*

### 4. Menerima barang

1. Saat barang datang, Gudang membuka PO-nya dan mencatat penerimaan.
2. Isi nomor surat jalan vendor, qty yang diterima, lokasi, dan nomor lot.
3. Simpan. Lot yang perlu diuji masuk Karantina dulu sampai QC meluluskannya.

![Formulir penerimaan barang](panduan-pengguna/25-formulir-penerimaan-barang.png)

*Gudang mencatat qty, lokasi, dan nomor lot.*

Untuk mengembalikan barang ke vendor, klik **Retur** di halaman penerimaan. Kalau yang dibeli jasa, Manajer Produksi atau Manajer Proyek yang klik **Terima jasa**.

Kalau vendor tidak akan mengirim sisanya, klik **Tutup sisa**. Barangnya kembali ke daftar kebutuhan dan bisa dipesan ke vendor lain.

## Penjualan

Penjualan dimulai dari inquiry, lalu estimasi biaya, quotation, Sales Order (SO), surat jalan, dan tanda terima customer.

### 1. Mencatat inquiry

Sales mencatat permintaan customer di **Inquiry**: tipe penjualan, spesifikasi, qty, dan tanggal dibutuhkan. Kalau produknya sudah ada, isi juga kode itemnya.

![Formulir inquiry](panduan-pengguna/26-formulir-inquiry.png)

*Mencatat permintaan customer.*

### 2. Menghitung biaya

Klik **Hitung biaya** di halaman inquiry. Kebutuhan materialnya diambil dari recipe yang berlaku dan dinilai dengan harga rata-rata stok, sedangkan jam kerjanya memakai tarif mesin. Kalau produknya belum punya kode item atau recipe, minta PPIC menyiapkannya dulu. Untuk pekerjaan proyek, perkiraan biayanya diisi langsung di quotation.

![Hasil estimasi biaya](panduan-pengguna/27-hasil-estimasi-biaya.png)

*Hasil estimasi, dirinci per jenis biaya.*

### 3. Membuat quotation

1. Klik **Buat quotation**, pilih estimasinya, lalu isi harga jual dan masa berlakunya.
2. Klik **Ajukan**. Direktur bisa melihat biaya dan marginnya sebelum menyetujui.
3. Kirim penawarannya ke customer. Kalau sudah ada jawaban, klik **Customer menerima** atau **Customer menolak**.

![Formulir quotation](panduan-pengguna/28-formulir-quotation.png)

*Mengisi harga jual berdasarkan estimasi.*

![Quotation yang sudah disetujui](panduan-pengguna/29-quotation-yang-sudah-disetujui.png)

*Setelah Direktur menyetujui, Sales mencatat jawaban customer.*

Untuk produk yang sering dipesan dengan harga tetap, buat **Price list dan agreement**. Kalau ada harga khusus untuk satu customer, harga itu yang dipakai.

![Formulir price list](panduan-pengguna/30-formulir-price-list.png)

*Formulir price list, bisa untuk semua atau satu customer.*

### 4. Membuat Sales Order

SO dibuat dari quotation yang sudah diterima customer atau dari price list. Isi nomor PO customer, qty, tanggal kirim, dan toleransi kirim, lalu klik **Konfirmasi**. Setelah itu isinya tidak bisa diubah, dan produksinya bisa dimulai lewat **Buat Job**.

![Formulir Sales Order](panduan-pengguna/31-formulir-sales-order.png)

*Sales Order dari quotation yang diterima.*

### 5. Mengirim barang

1. Gudang membuat surat jalan dari SO. Lot yang bisa dipilih hanya yang lolos QC dan masih tersedia.
2. Isi kendaraan dan qty, simpan, lalu cetak surat jalannya.
3. Klik **Berangkat** saat truknya jalan. Setelah itu surat jalan tidak bisa dibatalkan.
4. Sales mencatat tanda terimanya: tanggal, nama penerima, dan qty yang diterima.

![Formulir surat jalan](panduan-pengguna/32-formulir-surat-jalan.png)

*Gudang mengisi surat jalan.*

![Surat jalan siap cetak](panduan-pengguna/33-surat-jalan-siap-cetak.png)

*Surat jalan siap cetak, lengkap dengan kolom tanda tangan.*

![Tanda terima customer](panduan-pengguna/34-tanda-terima-customer.png)

*Sales mencatat tanda terima customer.*

Catat tanda terima begitu surat jalan yang ditandatangani kembali. Pendapatannya baru tercatat setelah itu, dan Finance juga baru bisa menagih.

### Menutup SO yang kurang kirim

Kalau sisanya masih dalam toleransi, Sales cukup klik **Tutup sisa**. Kalau kurangnya melebihi toleransi, tombolnya menjadi **Minta tutup** dan Direktur yang memutuskan. Selama menunggu keputusan, SO itu tidak bisa dikirim atau dibuatkan Job baru.

![Meminta penutupan Sales Order](panduan-pengguna/35-meminta-penutupan-sales-order.png)

*Alasannya dikirim ke Direktur.*

### Retur customer

1. Gudang membuka surat jalan asalnya, lalu mencatat qty dan alasan retur. Barangnya masuk sebagai lot yang ditahan.
2. Supervisor QC memutuskan mutu lot itu.
3. Finance membuat nota kreditnya dari halaman retur.

![Formulir retur customer](panduan-pengguna/36-formulir-retur-customer.png)

*Gudang mencatat barang yang dikembalikan.*

## Produksi dan QC

### Recipe

Recipe berisi material, waste, proses, dan mesin untuk satu produk. PPIC atau Manajer Produksi membuatnya di menu **Recipe**, dan Manajer Produksi yang menyetujui.

Recipe yang sudah berlaku tidak bisa diubah langsung. Klik **Buat versi baru**, ubah isinya, lalu ajukan. Versi lama tetap dipakai sampai versi baru disetujui.

![Recipe yang berlaku](panduan-pengguna/37-recipe-yang-berlaku.png)

*Recipe versi 1 yang sudah berlaku.*

### Job Order

1. PPIC atau Sales membuat Job dari SO. Isi qty, tanggal selesai, dan lokasi produksi.
2. Klik **Ajukan**, lalu tunggu Manajer Produksi menyetujui. Kalau produknya memakai barang setengah jadi, Job untuk barang itu ikut dibuat.
3. PPIC atau Gudang klik **Pesan stok**. MBMS memilih stok yang lolos QC, mulai dari lot paling lama.
4. Gudang klik **Pindahkan semua ke staging**.
5. Operator mencatat material yang terpakai dengan **Pakai semua di staging**, atau satu per satu di barisnya.
6. Operator membuat laporan produksi: proses, shift, hasil baik, reject, jam mesin, dan jam orang.
7. Gudang menghitung hasilnya, lalu klik **Terima hasil**.
8. PPIC atau Manajer Produksi klik **Selesaikan**.

![Job menunggu approval](panduan-pengguna/38-job-menunggu-approval.png)

*Job yang menunggu Manajer Produksi, beserta kebutuhan materialnya.*

![Material Job](panduan-pengguna/39-material-job.png)

*Gudang memindahkan stok yang dipesan ke staging.*

![Laporan produksi](panduan-pengguna/40-laporan-produksi.png)

*Operator mengisi laporan per proses dan shift.*

![Menerima hasil Job](panduan-pengguna/41-menerima-hasil-job.png)

*Gudang menerima barang jadi dengan nomor lotnya.*

Kerjakan dulu Job barang setengah jadi, karena hasilnya dipakai sebagai material Job utama.

Kalau materialnya kurang, PPIC atau Operator klik **Tambah di luar recipe**. Tambahan kertas disetujui Direktur, sedangkan material lain disetujui Manajer Produksi.

### Pengujian QC

1. Supervisor QC membuat **Spesifikasi uji** untuk setiap item, berisi parameter dan batasnya. Kalau batasnya dikosongkan, parameternya dinilai dengan mata.
2. QC membuka lot yang masih Karantina, lalu klik **Catat hasil uji**.
3. Kalau semua hasilnya memenuhi batas, lot otomatis Lolos.
4. Kalau ada yang tidak memenuhi, lotnya ditahan sampai Supervisor QC memutuskan. Orang yang menguji tidak bisa memutuskan lot itu sendiri.

![Spesifikasi uji](panduan-pengguna/42-spesifikasi-uji.png)

*Supervisor QC menentukan parameter dan batasnya.*

![Mencatat hasil uji](panduan-pengguna/43-mencatat-hasil-uji.png)

*QC mengisi hasil ukur.*

![Lot yang lolos](panduan-pengguna/44-lot-yang-lolos.png)

*Lot yang lolos, beserta riwayat statusnya.*

Lot yang belum lolos tidak bisa dipakai di produksi atau dikirim ke customer.

### Biaya dan penutupan Job

Finance, Direktur, dan Auditor bisa melihat biaya estimasi, biaya aktual, dan selisihnya di halaman Job. Kalau Job sudah selesai dan semua biayanya sudah masuk, Finance klik **Tutup Job**. Selisihnya dibagi ke stok yang tersisa, Job pemakai, dan harga pokok penjualan.

![Biaya Job](panduan-pengguna/45-biaya-job.png)

*Biaya estimasi dan aktual setelah Job ditutup.*

Kalau ternyata ada biaya yang tertinggal, Finance klik **Ajukan buka kembali**, dan Direktur yang memutuskan.

## Proyek

Bagian ini untuk BU Engineering, dan sebagian besar langkahnya dikerjakan Manajer Proyek.

### 1. Membuat proyek dan daftar pekerjaan

1. Buka **Daftar proyek**, klik **Buat proyek**, lalu pilih quotation yang sudah diterima customer.
2. Isi nomor kontrak, retensi, masa pemeliharaan, dan jadwalnya.
3. Klik **Tambah pekerjaan** untuk menyusun daftar pekerjaan (WBS). Pekerjaan bisa dibuat bertingkat, dan biayanya dicatat di tingkat paling bawah.
4. Klik **Ubah BOQ** untuk mencatat barang dan ukurannya. Beratnya dihitung dari panjang, lebar, tebal, dan massa jenis.

![Formulir proyek baru](panduan-pengguna/46-formulir-proyek-baru.png)

*Proyek dibuat dari quotation yang diterima.*

![Menambah pekerjaan](panduan-pengguna/47-menambah-pekerjaan.png)

*Menambah pekerjaan tingkat pertama.*

![Mengisi BOQ](panduan-pengguna/48-mengisi-boq.png)

*Mengisi ukuran barang di BOQ.*

### 2. Mengajukan anggaran

Klik **Buat anggaran**, isi nilainya per pekerjaan dan jenis biaya, simpan, lalu klik **Ajukan**. Manajer Engineering menyetujui dulu, baru Direktur. Setelah keduanya setuju, proyek berstatus Berjalan.

Kalau anggarannya perlu diubah, klik **Revisi anggaran**. Versi lama tetap berlaku sampai revisinya disetujui.

![Mengisi anggaran](panduan-pengguna/49-mengisi-anggaran.png)

*Anggaran per pekerjaan dan jenis biaya.*

![Anggaran menunggu approval](panduan-pengguna/50-anggaran-menunggu-approval.png)

*Manajer Engineering memutuskan lebih dulu, lalu Direktur.*

### 3. Menjalankan Work Order

1. Buat Work Order dari pekerjaannya, lalu isi proses, rencana jam, dan material.
2. Klik **Rilis**. Mulai saat ini rencana jamnya mengurangi anggaran yang tersedia.
3. Gudang klik **Keluarkan material**.
4. Setiap hari kerja, Manajer Proyek atau Operator klik **Laporkan jam**.
5. Kalau pekerjaannya sudah beres, klik **Selesaikan**. Sisa rencana jamnya kembali ke anggaran.

![Formulir Work Order](panduan-pengguna/51-formulir-work-order.png)

*Rencana proses, jam, dan material.*

![Melaporkan jam kerja](panduan-pengguna/52-melaporkan-jam-kerja.png)

*Melaporkan jam mesin dan jam orang.*

Pembelian untuk proyek tetap lewat PR. Biaya yang melewati anggaran akan ditolak, jadi revisi dulu anggarannya.

### 4. Memantau biaya

Di bagian Anggaran dan biaya Anda bisa melihat anggaran, yang sudah dipesan, biaya aktual, dan sisanya. Setiap bulan, klik **Perbarui perkiraan sisa** dan isi biaya yang masih akan keluar. MBMS lalu menghitung biaya akhir (EAC) dan perkiraan marginnya.

![Anggaran dan biaya proyek](panduan-pengguna/53-anggaran-dan-biaya-proyek.png)

*Anggaran, pesanan, biaya aktual, dan sisa yang tersedia.*

![Perkiraan biaya akhir](panduan-pengguna/54-perkiraan-biaya-akhir.png)

*Biaya akhir dan margin setelah perkiraan sisa diisi.*

### 5. Menagih progres

1. Klik **Bagi nilai kontrak** dan isi nilai setiap pekerjaan. Jumlahnya harus sama dengan nilai kontrak, dan tidak bisa diubah lagi setelah ada klaim.
2. Klik **Buat klaim**, lalu isi persentase selesai sampai sekarang. Misalnya bulan lalu 40% dan sekarang 60%, isi 60.
3. Unggah bukti pekerjaannya, lalu klik **Ajukan** supaya Manajer Engineering mensertifikasi.
4. Setelah customer menandatangani BAST, unggah berkasnya, klik **Disetujui customer**, dan isi nomor BAST.

![Formulir klaim progres](panduan-pengguna/55-formulir-klaim-progres.png)

*Mengisi persentase selesai sampai sekarang.*

![Mencatat BAST](panduan-pengguna/56-mencatat-bast.png)

*Mencatat BAST setelah customer menandatangani.*

![Progres dan klaim](panduan-pengguna/57-progres-dan-klaim.png)

*Klaim yang sudah disetujui customer masuk ke ringkasan proyek.*

Setelah itu Finance bisa menagihnya dari halaman **Belum ditagih**. Retensinya ditagih terpisah.

### Tambahan nilai kontrak

1. Sales mencatat inquiry pekerjaan tambahannya, lalu membuat quotation dan memilih proyeknya di **Tambahan untuk proyek**. Terminnya harus sama dengan termin proyek.
2. Direktur menyetujui, lalu Sales mencatat jawaban customer.
3. Begitu customer menerima, nilai kontrak proyeknya bertambah. Manajer Proyek membagi tambahan itu ke pekerjaan.

![Quotation tambahan](panduan-pengguna/58-quotation-tambahan.png)

*Quotation dengan pilihan Tambahan untuk proyek.*

![Nilai kontrak setelah ditambah](panduan-pengguna/59-nilai-kontrak-setelah-ditambah.png)

*Nilai kontrak bertambah dari Rp180 juta menjadi Rp195 juta.*

### Menutup proyek

Lihat bagian Penutupan proyek untuk mengecek apa yang belum beres, misalnya Work Order yang masih berjalan. Kalau semuanya sudah beres, Finance klik **Tutup proyek**. Proyek yang sudah ditutup tidak bisa dibuka lagi.

## Utang, piutang, serta kas dan bank

Semua langkah di bagian ini dikerjakan Finance. Sebelum mulai, siapkan dulu **Rekening bank dan kas** dan **Tarif pajak** di menu Keuangan. Periksa tarif dan akunnya baik-baik, karena keduanya tidak bisa diubah setelah disimpan.

### Faktur vendor atas PO

1. Buka **Penerimaan belum difaktur**, lalu klik **Catat faktur** pada vendornya.
2. Isi nomor dan tanggal faktur, termin, PPN, dan PPh kalau ada.
3. Simpan, lalu klik **Cocokkan dan bukukan**.

Kalau harga dan qty-nya cocok dengan PO dan penerimaan, faktur langsung menjadi utang. Kalau harganya berbeda, faktur menunggu keputusan Finance lain.

![Penerimaan belum difaktur](panduan-pengguna/60-penerimaan-belum-difaktur.png)

*Penerimaan yang menunggu faktur vendor.*

![Formulir faktur vendor](panduan-pengguna/61-formulir-faktur-vendor.png)

*Mengisi faktur vendor beserta PPN.*

### Faktur biaya umum

Tagihan tanpa PO, misalnya sewa atau listrik, dicatat sebagai faktur biaya umum dari halaman **Faktur vendor**. Pilih akun bebannya, simpan, lalu klik **Ajukan** supaya diputuskan Finance lain.

![Faktur biaya umum](panduan-pengguna/62-faktur-biaya-umum.png)

*Sewa forklift dicatat tanpa PO dan dipotong PPh 23.*

### Membayar vendor

1. Buka **Utang yang belum dibayar**, lalu klik **Bayar** pada vendornya.
2. Pilih rekening, periksa nilai setiap faktur, simpan, lalu klik **Ajukan**.
3. Setelah Finance lain menyetujui, transfer uangnya lewat bank.
4. Kembali ke MBMS, klik **Catat sudah dibayar**, lalu isi tanggal dan nomor transfernya.

![Formulir pembayaran vendor](panduan-pengguna/63-formulir-pembayaran-vendor.png)

*Menyiapkan pembayaran.*

![Mencatat sudah dibayar](panduan-pengguna/64-mencatat-sudah-dibayar.png)

*Mencatat nomor transfer setelah uangnya keluar.*

MBMS hanya mencatat pembayaran, transfernya tetap Anda lakukan di bank. Untuk uang muka, buat dari halaman **Pembayaran vendor**, lalu potong dari faktur dengan **Potong uang muka**.

### Menagih customer

1. Buka **Belum ditagih**. Isinya surat jalan yang sudah diterima customer dan klaim proyek yang sudah disetujui.
2. Klik **Buat faktur**, pilih PPN dan termin, lalu klik **Terbitkan**.
3. Klik **Faktur pajak** untuk mengisi nomornya. Boleh menyusul.
4. Klik **Cetak**, lalu kirim fakturnya ke customer.

![Belum ditagih](panduan-pengguna/65-belum-ditagih.png)

*Surat jalan yang siap ditagih.*

![Faktur customer](panduan-pengguna/66-faktur-customer.png)

*Faktur yang sudah terbit, dengan tombol cetak dan faktur pajak.*

### Menerima pembayaran

1. Buka **Belum lunas**, lalu klik **Catat penerimaan** pada customernya.
2. Isi rekening, nomor transfer, uang yang diterima, dan nilai yang dilunasi di setiap faktur.
3. Kalau customer memotong PPh, pilih tarifnya dan isi nomor bukti potongnya.

![Faktur belum lunas](panduan-pengguna/67-faktur-belum-lunas.png)

*Piutang per customer.*

![Mencatat penerimaan](panduan-pengguna/68-mencatat-penerimaan.png)

*Mencatat pembayaran sebagian.*

Kalau uangnya lebih, sisanya tersimpan sebagai uang muka customer. Klik **Alokasikan** untuk memakainya di faktur berikutnya.

### Nota kredit

Kalau barangnya dikembalikan, buat **Nota kredit** dari halaman retur. Kalau hanya potongan harga, buat dari halaman faktur. Finance lain yang menyetujui, ditambah Direktur kalau nilainya di atas Rp50 juta.

![Mengajukan nota kredit](panduan-pengguna/69-mengajukan-nota-kredit.png)

*Nota kredit dari halaman retur.*

### Rekonsiliasi bank

1. Unduh mutasi dari internet banking sebagai CSV dengan kolom tanggal, keterangan, masuk, dan keluar.
2. Di **Rekonsiliasi bank**, buka rekeningnya, lalu klik **Impor mutasi bank**. Baris yang sudah pernah diimpor akan dilewati.
3. Klik **Cocokkan otomatis**. Yang dipasangkan hanya mutasi dan jurnal dengan jumlah yang sama, selisih tanggal paling jauh 5 hari, dan tidak punya calon lain.
4. Cocokkan sisanya sendiri. Kalau mutasinya belum punya jurnal, misalnya biaya administrasi, buat jurnal manualnya dulu.

![Sebelum dicocokkan](panduan-pengguna/70-sebelum-dicocokkan.png)

*Mutasi bank di kiri dan jurnal di kanan, sebelum dicocokkan.*

![Sesudah dicocokkan](panduan-pengguna/71-sesudah-dicocokkan.png)

*Setelah pencocokan otomatis, tersisa biaya administrasi yang belum dijurnal.*

Kalau rekonsiliasinya beres, **Beda tanpa penjelasan** berisi Tidak ada. Kalau di situ ada angka, periksa saldo awalnya atau mutasi yang belum diimpor.

## Pembukuan, tutup buku, dan laporan

### Jurnal

Jurnal untuk stok, produksi, penjualan, pembelian, dan kas dibuat otomatis dari transaksinya. Anda bisa melihat semuanya di **Jurnal**, atau per akun di **Buku besar**. Akun yang dipakai diatur di **Aturan posting**.

![Daftar jurnal](panduan-pengguna/72-daftar-jurnal.png)

*Jurnal dari berbagai dokumen.*

Kalau tidak ada dokumennya, misalnya gaji kantor, buat **Jurnal manual**. Isi BU, keterangan, dan baris debit serta kredit dengan jumlah yang sama, lalu klik **Ajukan** supaya diputuskan Finance lain.

![Formulir jurnal manual](panduan-pengguna/73-formulir-jurnal-manual.png)

*Jurnal manual untuk gaji kantor.*

### Laporan keuangan

| Laporan | Isinya |
| --- | --- |
| Neraca saldo | Saldo awal, debit, kredit, dan saldo akhir setiap akun |
| Laba rugi | Pendapatan, beban pokok, dan beban lain per BU |
| Neraca | Aset, kewajiban, dan modal per tanggal tertentu |
| Arus kas | Kas dari operasi, investasi, dan pendanaan |

Pilih rentang tanggal dan BU, lalu klik **Terapkan**. Klik nama akun untuk melihat mutasinya, atau **Unduh CSV** kalau mau dibuka di Excel.

![Laba rugi](panduan-pengguna/74-laba-rugi.png)

*Laba rugi per BU.*

![Neraca](panduan-pengguna/75-neraca.png)

*Neraca per tanggal.*

### Menutup bulan

1. Buka **Periode akuntansi**, lalu klik bulannya.
2. Untuk setiap BU, periksa biaya yang tercatat dan yang sudah terserap lewat jam kerja, lalu klik **Bukukan**. Biaya yang belum terserap dibagi ke Job, proyek, dan harga pokok penjualan, lalu pendapatan proyek diakui. Kalau ada transaksi susulan, langkah ini boleh diulang.
3. Lihat Checklist penutupan, dan selesaikan semua baris yang belum Beres.
4. Klik **Tutup periode**.

![Halaman akhir bulan](panduan-pengguna/76-halaman-akhir-bulan.png)

*Biaya yang tercatat dan terserap di setiap BU.*

![Checklist penutupan](panduan-pengguna/77-checklist-penutupan.png)

*Checklist menunjukkan yang masih harus dibereskan.*

Penutupan berlaku untuk semua BU sekaligus. Setelah itu, transaksi dan jurnal bertanggal di bulan tersebut akan ditolak. Khusus Desember, laba rugi setahun juga dipindahkan ke saldo laba.

Kalau bulannya perlu dibuka lagi, klik **Minta dibuka lagi** dan isi alasannya. Direktur yang memutuskan.

### Tarif mesin dan biaya standar

Di **Tarif mesin**, Finance mengisi biaya mesin, tenaga kerja, dan overhead per jam. Tarif ini dipakai di estimasi, Job, dan Work Order. **Biaya standar** dihitung setahun sekali sebagai pembanding biaya Job, dan tidak masuk jurnal.

![Tarif mesin](panduan-pengguna/78-tarif-mesin.png)

*Tarif per jam yang sedang berlaku.*

### Laporan operasional

Semua laporan ada di menu **Semua laporan**. Yang tampil mengikuti role Anda.

| Kelompok | Laporan |
| --- | --- |
| Stok | Stock On Hand, Item di Bawah Minimum, Kartu Stok, Stok Milik Customer, Nilai Persediaan |
| Kontrol gudang | Peminjaman Tools, Selisih Stock Opname, Rekonsiliasi Stok ke GL, Riwayat Rekonsiliasi |
| Pembelian | PO Terbuka |
| Produksi | Biaya Job, Biaya Job per Jenis |
| Utang dan piutang | Umur Utang, Umur Piutang |

Procurement, Gudang, PPIC, Finance, Direktur, dan Auditor bisa mengunduhnya sebagai CSV.

![Daftar laporan](panduan-pengguna/79-daftar-laporan.png)

*Daftar laporan yang terlihat oleh Finance.*

![Kartu Stok](panduan-pengguna/80-kartu-stok.png)

*Kartu Stok untuk satu item.*

## Kelola user, dan bila ada kendala

### Mengelola user

User dikelola oleh Admin Sistem. Role ini tidak bisa membuat transaksi atau memberi approval.

1. Buka **User**, lalu klik **Tambah user**. Isi nama, username, role, dan BU.
2. Untuk User Departemen dan Supervisor Departemen, pilih juga departemennya. Satu departemen hanya punya satu supervisor.
3. Berikan password sementara yang muncul langsung kepada orangnya. Ia harus menggantinya saat pertama kali masuk.

![Daftar user](panduan-pengguna/81-daftar-user.png)

*Daftar user.*

Untuk user yang sudah ada, klik **Kelola**:

- **Ubah role dan BU** kalau tugasnya berganti.
- **Reset password** kalau ia lupa password. Ia akan keluar dari semua perangkat dan mendapat password sementara baru.
- **Nonaktifkan** kalau ia berhenti atau pindah. Riwayat dokumennya tetap ada.

Role Admin Sistem dan Auditor tidak bisa digabung dengan role lain.

![Mengubah role dan BU](panduan-pengguna/82-mengubah-role-dan-bu.png)

*Mengatur role, BU, dan departemen.*

### Bila ada kendala

Kalau MBMS menolak isian Anda, penjelasannya muncul dalam kotak merah di atas formulir. Isian Anda tidak hilang, jadi cukup perbaiki lalu simpan lagi.

![Contoh pesan penolakan](panduan-pengguna/83-contoh-pesan-penolakan.png)

*Contoh: surat jalan ditolak karena sebagian stoknya sudah dipesan.*

| Yang terjadi | Penyebab yang sering | Yang dilakukan |
| --- | --- | --- |
| Tidak bisa masuk | Salah password lima kali | Tunggu 15 menit, atau minta reset ke Admin Sistem |
| Menu atau tombol tidak ada | Role atau BU belum sesuai, atau status dokumennya belum sampai di langkah itu | Cek role di Beranda dan status dokumen |
| Tidak bisa menyetujui | Dokumennya Anda buat sendiri, atau belum giliran Anda | Lihat urutannya di kotak Approval |
| Dokumen tidak sampai ke approver | Baru disimpan, belum diajukan | Buka dokumennya, lalu klik **Ajukan** |
| Stok tidak cukup | Stoknya sudah dipesan dokumen lain | Kurangi qty, atau lihat kolom Tersedia di Saldo stok |
| Lot tidak muncul saat memilih | Lotnya belum lolos QC | Minta QC mencatat hasil ujinya |
| Stok di gudang tidak bisa bergerak | Opname sedang berjalan | Tunggu opname selesai atau dibatalkan |
| Tanggal ditolak | Periodenya sudah ditutup | Pakai tanggal di bulan yang terbuka, atau hubungi Finance |
| Data berubah saat Anda mengisi | Orang lain menyimpan dokumen yang sama | Muat ulang halaman, lalu ulangi perubahan Anda |
| Berkas terlalu besar | Melewati batas ukuran lampiran, di demo sekitar 4 MB | Perkecil berkasnya, lalu unggah lagi |

Kalau masih belum beres, hubungi tim IT. Sertakan nomor dokumen, jam kejadian, dan foto pesan di layar.
