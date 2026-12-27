# FRS MBMS Fase 3 sampai 5: Sales, Produksi, Proyek, dan Finance


## Keputusan

Semua usulan di bawah disetujui pada 27 Desember 2026, dan pembangunannya sudah dimulai. K-14 sampai K-17 dan K-19 sampai K-24 masih perlu persetujuan PIC Finance sebelum dipakai untuk pembukuan sungguhan.

| No | Keputusan | Usulan | Dasar |
| --- | --- | --- | --- |
| K-01 | Approval quotation | Direktur untuk semua nilai | FPM OTS-12 |
| K-02 | SO tanpa quotation | Boleh, hanya dari agreement atau price list yang disetujui Direktur | FPM OTS-01, OTS-11, OTS-19 |
| K-03 | Approval Job Order dan recipe | Manajer Produksi di BU-nya. Role Manajer Printing diganti namanya, dan dipakai juga untuk Lem | R1 6.3, FPM 12.2 |
| K-04 | Penomoran | Dokumen penjualan 12 digit dan Job 10 digit menurut pola FPM. Dokumen lain tetap memakai pola sekarang | FPM 12.4, D-29 |
| K-05 | Jual barang standar Engineering | Lewat SO biasa. Selain itu lewat proyek | D-20 |
| K-06 | Kelebihan dan kekurangan kirim | Toleransi per baris SO, bawaannya 0% | Usulan |
| K-07 | Cukai | Job tipe jasa di Printing, harga tahunan sebagai agreement | D-23 |
| K-08 | Harga aval | Hasil lelang diisi Sales, disetujui Direktur | FPM OTS-20 |
| K-09 | Tambah material di luar recipe | Kertas oleh Direktur, lainnya oleh Manajer Produksi | FPM 12.2 |
| K-10 | Jam mesin dan jam orang | Boleh kosong di tahap awal. Biaya yang belum terserap dialokasikan tiap akhir bulan | FPM 10.3 |
| K-11 | Keputusan lot tidak lolos | Role baru Supervisor QC, yang tidak boleh mengisi hasil uji lot itu | FPM STA-11 |
| K-12 | Buka kembali Job yang ditutup | Approval Direktur, di bulan yang sama | FPM STP |
| K-13 | Biaya proof | Ditagih ke customer | D-30 |
| K-14 | Nilai barang jadi | Masuk dengan biaya estimasi, lalu dikoreksi ke aktual saat Job ditutup | D-16, REQ-19.4 |
| K-15 | Dasar alokasi overhead | Tarif per jam mesin dan jam orang. Selisih serapan bulanan dibagi ke Job berjalan dan HPP | Rencana Fase 0, CTV-12 |
| K-16 | Saat pendapatan dan HPP barang diakui | Saat customer menandatangani surat jalan. Sebelum difaktur, dicatat sebagai piutang belum ditagih | FPM 6.3 |
| K-17 | Pendapatan proyek | Persentase penyelesaian dari biaya aktual dibagi EAC, dihitung bulanan (PSAK 115, dulu [PSAK 72](https://web.iaiglobal.or.id/assets/files/file_publikasi/Perubahan_Penomoran_PSAK_ISAK_dalam_SAK_Indonesia.pdf)) | D-08 |
| K-18 | Approval anggaran proyek | Manajer Engineering, lalu Direktur. Tidak ada jalan lewat tanpa revisi anggaran | R1 6.3 |
| K-19 | Retensi | Persen dan masa pemeliharaan diisi per kontrak | R1 3.3 |
| K-20 | Selisih faktur vendor | Toleransi 0. Diputuskan Finance lain, ditambah Direktur bila selisihnya di atas Rp50 juta | R1 3.4 |
| K-21 | Approval pembayaran dan jurnal manual | Finance lain, ditambah Direktur di atas Rp50 juta | R1 3.6 |
| K-22 | Pajak | Tarif PPN dan potongan PPh diisi Finance di master pajak. Tidak ada tarif yang ditanam di aplikasi | R1 2.2 |
| K-23 | Buka kembali periode | Butuh approval Direktur. Sekarang Finance cukup mengisi alasan | R1 3.6 |
| K-24 | Laporan arus kas | Metode tidak langsung | Usulan |

Lampiran bukti disimpan di penyimpanan privat server, maksimal 10 MB per file, berupa PDF, JPG, atau PNG.

## Lingkup dan sumber

Dokumen ini memuat aturan untuk langkah 17 sampai 24 rencana implementasi. Blueprint R1 menjadi acuan utama. FPM Metrodata (CTR, OTS, STP, STA, CTV) mengisi aturan yang tidak dirinci R1.

Tidak termasuk: aset tetap, payroll, mata uang asing, biaya impor (landed cost), e-Faktur, koneksi langsung ke bank, batas kredit customer, dan optimasi jadwal mesin.

Tiga hal berbeda dari rencana:

- Recipe dan tarif mesin dikerjakan di awal langkah 17, karena estimasi biaya membacanya. Di rencana, keduanya ada di langkah 18.
- Surat jalan masuk langkah 18. Rencana menyebut HPP saat dikirim, tetapi belum menempatkan proses kirimnya.
- Retur penjualan masuk langkah 23, bersama nota kreditnya.

## Langkah 17: Quotation sampai Job Order

Sumber: R1 bagian 3.2, FPM CTR-11 s.d. CTR-19, OTS-01, OTS-11 s.d. OTS-19, CTV-15.

**Recipe dan tarif**

- REQ-17.1 Satu produk jadi punya satu recipe dengan banyak versi. Isinya material, by-product, dan urutan operasi beserta mesinnya.
- REQ-17.2 Recipe Printing boleh bertingkat (WIP lalu FG). Recipe Lem satu tingkat.
- REQ-17.3 Versi yang disetujui tidak bisa diubah. Perubahan membuat versi baru yang butuh approval ulang.
- REQ-17.4 Kebutuhan material mengikuti qty Job secara proporsional, ditambah waste persen dan make-ready tetap per operasi.
- REQ-17.5 Tarif per jam mesin dan per jam orang berlaku per periode, dan ditetapkan Finance.

**Estimasi dan quotation**

- REQ-17.6 Inquiry mencatat customer, spesifikasi, qty, dan tipe penjualan.
- REQ-17.7 Estimasi dihitung dari recipe yang disetujui, harga rata-rata material terakhir, dan tarif berlaku. Rinciannya kertas, tinta, plat, material lain, tenaga kerja, mesin, subkon, dan overhead.
- REQ-17.8 Estimasi yang dipakai quotation dibekukan sebagai baseline berversi.
- REQ-17.9 Quotation memuat harga tanpa PPN, margin, dan masa berlaku. Setelah disetujui, statusnya menjadi terkirim, lalu diterima atau ditolak customer.
- REQ-17.10 Margin dan HPP hanya terlihat oleh Sales, Finance, Direktur, dan Auditor.

**Sales Order dan Job Order**

- REQ-17.11 SO dibuat dari quotation yang diterima customer, dari agreement, atau dari price list yang disetujui. Nomor PO customer wajib diisi.
- REQ-17.12 Agreement mencatat kontrak dan harganya, lalu dirilis bertahap menjadi SO. Harga tahunan jasa potong pita cukai memakai ini.
- REQ-17.13 Job Order dibuat dari baris SO. Job proof dibuat dari quotation yang disetujui, sebelum PO customer.
- REQ-17.14 Tipe Job: reguler, proof, jasa, internal, trial, dan rework.
- REQ-17.15 Job untuk produk bertingkat membuat Job WIP turunannya otomatis (FPM C-01).
- REQ-17.16 Material tidak bisa dikeluarkan dan produksi tidak bisa dicatat sebelum Job disetujui.

**Selesai bila** satu inquiry menjadi Job yang disetujui, dan issue ke Job yang belum disetujui ditolak.

## Langkah 18: Perencanaan, produksi, QC, dan pengiriman

Sumber: R1 bagian 3.2, FPM STP-11 s.d. STP-17, STA-01 s.d. STA-12, OTS-12, IMV-31.

**Perencanaan material**

- REQ-18.1 Kebutuhan material Job dihitung dari recipe, lalu dipesan dari stok yang tersedia.
- REQ-18.2 Kekurangannya menjadi PR bertujuan Job, dengan approval PR yang sudah ada.
- REQ-18.3 Material dipindah ke lokasi staging lebih dulu, dan dibebankan ke Job saat dipakai.
- REQ-18.4 Material di luar kebutuhan recipe butuh approval tersendiri.
- REQ-18.5 Material milik customer hanya bisa dipakai Job jasa customer itu, tanpa nilai.

**Pencatatan produksi**

- REQ-18.6 Laporan per shift dan operasi mencatat hasil baik, reject, waste, jam mesin, dan jam orang.
- REQ-18.7 Waste cetak dicatat dalam RIM, dikonversi ke KG, dan masuk lokasi waste tanpa nilai.
- REQ-18.8 Proses subkon (laminating, UV, emboss) memakai PO jasa yang menunjuk Job. Material yang dikirim ke vendor tetap tercatat sebagai stok di lokasi subkon.
- REQ-18.9 Hasil baik masuk stok barang jadi sebagai lot, dengan status awal menurut kategori itemnya.
- REQ-18.10 Status Job: disetujui, berjalan, selesai, lalu ditutup.

**QC**

- REQ-18.11 Spesifikasi uji berversi per item, dengan parameter dan batasnya.
- REQ-18.12 Hasil uji menentukan status lot: lolos, lolos dengan catatan, ditahan, dikerjakan ulang, atau ditolak.
- REQ-18.13 Rework membuat Job rework yang menunjuk Job asal. Biayanya terpisah tetapi dilaporkan bersama.
- REQ-18.14 Sampel penerimaan mengurangi stok dan dibebankan ke QC. Sampel produksi tidak.

**Pengiriman**

- REQ-18.15 Surat jalan hanya memuat lot yang lolos QC, dan boleh sebagian dari SO.
- REQ-18.16 Barang di jalan dicatat di lokasi dalam pengiriman. Setelah customer menandatangani, stok berkurang.
- REQ-18.17 Qty yang tidak diterima customer kembali ke gudang dengan status ditahan.

**Selesai bila** satu Job dari permintaan material sampai surat jalan lolos, dan lot yang belum lolos QC tidak bisa dikirim.

## Langkah 19: Job costing

Sumber: R1 bagian 3.2 dan 3.6, FPM CTV-11 s.d. CTV-15. Berlaku untuk BU Printing dan Lem.

- REQ-19.1 Setiap Job punya saldo WIP di GL. Isinya material, tenaga kerja, mesin, subkon, dan overhead.
- REQ-19.2 Material masuk WIP dengan nilai rata-rata saat dikeluarkan. Jam mesin dan jam orang masuk dengan tarif berlaku.
- REQ-19.3 Barang jadi masuk stok dengan biaya estimasi per unit, supaya bisa dikirim sebelum Job ditutup.
- REQ-19.4 Saat Job ditutup, selisih biaya aktual dan estimasi dibagi menurut qty: bagian yang masih di stok menambah nilai persediaan, sisanya ke HPP.
- REQ-19.5 HPP diakui saat customer menandatangani surat jalan.
- REQ-19.6 Reject dan waste normal tetap menjadi biaya Job. Aval tidak bernilai sampai dijual.
- REQ-19.7 Job hanya bisa ditutup bila semua materialnya sudah dipakai atau dikembalikan, dan WIP-nya menjadi nol.
- REQ-19.8 Job yang ditutup bisa dibuka lagi di bulan yang sama, sebelum periodenya ditutup.
- REQ-19.9 Biaya standar per produk dihitung setahun sekali dari recipe, dan hanya menjadi pembanding.
- REQ-19.10 Laporan Job membandingkan standar, estimasi, dan aktual per jenis biaya.
- REQ-19.11 Biaya Job proof ditagih ke customer (D-30).

Untuk Lem, satu Job adalah satu batch dengan hasil dalam KG. Gas LPG dan overhead lain diserap lewat tarif yang sama.

**Selesai bila** satu job dari inquiry sampai pengiriman punya biaya yang cocok dengan GL.

## Langkah 20 dan 21: Proyek Engineering

Sumber: R1 bagian 3.3, FPM OTS-16, OTS-17, STP-15, STP-16, STP-18, keputusan D-08 dan D-20.

**Langkah 20: proyek, WBS, dan anggaran**

- REQ-20.1 Proyek dibuat dari quotation yang diterima customer. Kontraknya memuat nilai, termin, retensi, dan masa pemeliharaan.
- REQ-20.2 WBS bertingkat. Anggaran diisi per WBS dan jenis biaya: material, subkon, tenaga kerja, mesin, dan overhead.
- REQ-20.3 BOQ memuat barang dan pekerjaan. Berat material dihitung dari dimensi dan massa jenis (FPM F-01).
- REQ-20.4 Anggaran berversi. Versi yang berlaku tidak bisa diubah, hanya direvisi dengan approval.
- REQ-20.5 Tersedia = anggaran disetujui dikurangi aktual dan commitment terbuka. PR, PO, issue, dan Work Order yang melebihinya ditolak.
- REQ-20.6 PR bertujuan proyek memeriksa anggaran saat diajukan, dengan baris anggaran yang dikunci.
- REQ-20.7 Fabrikasi, machining, instalasi, dan rework berjalan sebagai Work Order di bawah WBS.
- REQ-20.8 Barang yang dibeli untuk proyek masuk stok gudang Engineering, dan baru menjadi biaya proyek saat dipakai. Jasa langsung menjadi biaya proyek saat diterima.

**Langkah 21: progres, retensi, dan EAC**

- REQ-21.1 Klaim progres per WBS wajib punya lampiran bukti, disertifikasi internal, lalu dicatat persetujuan customer (BAST).
- REQ-21.2 Progres tidak bisa melebihi 100% dan tidak bisa turun tanpa koreksi yang disetujui.
- REQ-21.3 Klaim yang disetujui menjadi dasar tagihan. Retensinya dipotong dan dicatat terpisah.
- REQ-21.4 EAC = aktual + commitment + perkiraan sisa. Manajer Proyek memperbarui perkiraan sisa setiap bulan.
- REQ-21.5 Proyek yang diperkirakan rugi ditandai, dan kerugiannya diusulkan untuk dicadangkan.
- REQ-21.6 Proyek ditutup setelah Work Order selesai, commitment nol, tagihan lengkap, dan biayanya cocok dengan GL. Retensi yang belum jatuh tempo boleh tersisa sebagai piutang.

**Selesai bila** proyek tidak bisa melewati anggaran tanpa revisi yang disetujui, dan biayanya cocok dengan GL.

## Langkah 22 sampai 24: Finance

Sumber: R1 bagian 3.4 dan 3.6, FPM CTV-13, OTS-21, OTS-22. FPM untuk AR, AP, dan GL belum ada, jadi bagian ini paling perlu ditinjau PIC Finance.

**Langkah 22: Accounts Payable**

- REQ-22.1 Faktur vendor dicocokkan per baris dengan PO dan penerimaan. Nomor faktur yang sama dari satu vendor ditolak.
- REQ-22.2 Faktur yang cocok menghapus saldo penerimaan belum ditagih dan menjadi utang.
- REQ-22.3 Selisih harga atau qty masuk antrean pengecualian dan tidak bisa dibayar sebelum diputuskan. Keputusannya tercatat.
- REQ-22.4 Selisih harga yang diterima dibagi seperti REQ-19.4: ke nilai persediaan atau ke biaya.
- REQ-22.5 Faktur tanpa PO hanya untuk biaya umum, dengan akun biaya dan approval.
- REQ-22.6 Pembayaran bisa untuk beberapa faktur, boleh sebagian, dan tidak bisa melebihi sisa utang.
- REQ-22.7 Uang muka vendor dicatat terpisah, lalu dipotong dari faktur.

**Langkah 23: Accounts Receivable dan Cash**

- REQ-23.1 Faktur dibuat dari surat jalan yang diterima customer, atau dari klaim progres yang disetujui.
- REQ-23.2 Penerimaan kas dialokasikan ke satu atau beberapa faktur. Yang belum dialokasikan menjadi uang muka customer.
- REQ-23.3 Retensi menjadi piutang tersendiri, dan ditagih setelah syarat kontraknya terpenuhi.
- REQ-23.4 Retur fisik diterima gudang, diuji QC, lalu menjadi nota kredit. Retur administratif langsung menjadi nota kredit.
- REQ-23.5 Mutasi bank diimpor dari CSV dan dicocokkan dengan kas masuk dan keluar. Baris yang sama tidak bisa diimpor dua kali.
- REQ-23.6 Penjualan aval memakai SO dengan harga hasil lelang dan berat timbang. Selisih timbang dicatat sebagai penyesuaian.

**Langkah 24: tutup buku dan laporan keuangan**

- REQ-24.1 Jurnal manual butuh approval, dan tidak boleh memakai akun yang dikendalikan modul lain (persediaan, piutang, utang, WIP).
- REQ-24.2 Checklist tutup periode: rekonsiliasi stok, WIP, utang, piutang, bank, dan penerimaan belum ditagih. Semuanya harus cocok sebelum periode ditutup.
- REQ-24.3 Jurnal penutup tahunan memindahkan laba rugi ke saldo laba.
- REQ-24.4 Laporan: neraca saldo, laba rugi per BU, neraca, arus kas, serta umur utang dan piutang.
- REQ-24.5 Setiap angka bisa ditelusuri ke jurnal, lalu ke dokumen sumbernya.

**Selesai bila** setiap buku pembantu cocok dengan GL.

## Data yang dibutuhkan sebelum dipakai sungguhan

Pembangunan memakai data dummy. Data berikut menggantikannya sebelum UAT.

| Data | Pemilik | Untuk langkah |
| --- | --- | --- |
| Recipe produk Printing dan Lem, daftar mesin, dan operasi | PPIC dan Produksi | 17 |
| Tarif per jam mesin dan jam orang | Finance | 17, 19 |
| Price list, agreement berjalan, dan daftar customer | Sales dan Master Data | 17 |
| Contoh fisik penomoran penjualan, karena hasil scan FPM kurang jelas | Sales | 17 |
| Spesifikasi uji per item | QC | 18 |
| Kontrak dan anggaran proyek berjalan | Engineering | 20 |
| COA dan matriks posting resmi, termasuk WIP, HPP, dan aset kontrak | Finance | 19, 22 |
| Tarif pajak dan akunnya | Finance | 22, 23 |
| Daftar rekening bank dan contoh file mutasi | Finance | 23 |
| Saldo awal stok, WIP, piutang, utang, dan GL | Finance | 25 |
