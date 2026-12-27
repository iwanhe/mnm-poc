import type { Permission } from '@/features/auth/current-user';

export interface NavigationItem {
  href: string;
  label: string;
}

export interface NavigationSection {
  label: string;
  items: NavigationItem[];
}

interface Entry extends NavigationItem {
  /** Kosong berarti tampil untuk semua user. */
  permission?: Permission;
}

/** Daftar halaman. Tambahkan halaman baru di sini supaya muncul di menu dan breadcrumb. */
const SECTIONS: { label: string; items: Entry[] }[] = [
  { label: 'Umum', items: [{ href: '/', label: 'Beranda' }] },
  {
    label: 'Approval',
    items: [
      { href: '/approval', label: 'Approval Inbox', permission: 'approval.decide' },
      { href: '/approval/pengganti', label: 'Pengganti saya', permission: 'approval.decide' },
    ],
  },
  {
    label: 'Stok',
    items: [
      { href: '/stok', label: 'Saldo stok', permission: 'stock.read' },
      { href: '/stok/transaksi', label: 'Transaksi stok', permission: 'stock.read' },
      { href: '/stok/transfer', label: 'Transfer', permission: 'stock-transfer.read' },
      { href: '/stok/lot', label: 'Lot', permission: 'stock.read' },
      { href: '/stok/opname', label: 'Stock opname', permission: 'stock-count.read' },
      { href: '/stok/aval', label: 'Konversi aval', permission: 'stock.read' },
    ],
  },
  {
    label: 'Permintaan',
    items: [
      { href: '/permintaan-barang', label: 'Permintaan barang', permission: 'goods-request.read' },
      { href: '/pinjam-tools', label: 'Peminjaman tools', permission: 'goods-request.read' },
    ],
  },
  {
    label: 'Pembelian',
    items: [
      {
        href: '/pembelian/pr',
        label: 'Purchase Requisition',
        permission: 'purchase-requisition.read',
      },
      {
        href: '/pembelian/kebutuhan',
        label: 'Kebutuhan pembelian',
        permission: 'purchase-order.create',
      },
      { href: '/pembelian/rfq', label: 'RFQ', permission: 'rfq.read' },
      { href: '/pembelian/po', label: 'Purchase Order', permission: 'purchase-order.read' },
      {
        href: '/pembelian/penerimaan',
        label: 'Penerimaan barang',
        permission: 'goods-receipt.read',
      },
    ],
  },
  {
    label: 'Penjualan',
    items: [
      { href: '/penjualan/inquiry', label: 'Inquiry', permission: 'inquiry.read' },
      { href: '/penjualan/quotation', label: 'Quotation', permission: 'quotation.read' },
      {
        href: '/penjualan/harga',
        label: 'Price list dan agreement',
        permission: 'price-agreement.read',
      },
      { href: '/penjualan/so', label: 'Sales Order', permission: 'sales-order.read' },
      { href: '/penjualan/pengiriman', label: 'Surat jalan', permission: 'delivery.read' },
      { href: '/penjualan/retur', label: 'Retur customer', permission: 'customer-return.read' },
    ],
  },
  {
    label: 'Produksi',
    items: [
      { href: '/produksi/job', label: 'Job Order', permission: 'job.read' },
      { href: '/produksi/recipe', label: 'Recipe', permission: 'recipe.read' },
    ],
  },
  {
    label: 'Mutu',
    items: [
      { href: '/mutu/uji', label: 'Hasil uji', permission: 'inspection.read' },
      { href: '/mutu/spesifikasi', label: 'Spesifikasi uji', permission: 'inspection.read' },
    ],
  },
  {
    label: 'Proyek',
    items: [
      { href: '/proyek', label: 'Daftar proyek', permission: 'project.read' },
      { href: '/proyek/work-order', label: 'Work Order', permission: 'work-order.read' },
    ],
  },
  {
    label: 'Laporan',
    items: [{ href: '/laporan', label: 'Semua laporan', permission: 'report.read' }],
  },
  {
    label: 'Item',
    items: [
      { href: '/item', label: 'Daftar item', permission: 'master-data.read' },
      { href: '/request-item', label: 'Request item', permission: 'item-request.read' },
    ],
  },
  {
    label: 'Customer',
    items: [
      { href: '/customer', label: 'Daftar customer', permission: 'master-data.read' },
      {
        href: '/request-customer',
        label: 'Request customer',
        permission: 'customer-request.read',
      },
    ],
  },
  {
    label: 'Piutang usaha',
    items: [
      { href: '/piutang/faktur', label: 'Faktur customer', permission: 'receivable.read' },
      { href: '/piutang/belum-difaktur', label: 'Belum ditagih', permission: 'receivable.read' },
      { href: '/piutang/belum-lunas', label: 'Belum lunas', permission: 'receivable.read' },
      { href: '/piutang/penerimaan', label: 'Penerimaan kas', permission: 'receivable.read' },
      { href: '/piutang/nota-kredit', label: 'Nota kredit', permission: 'receivable.read' },
    ],
  },
  {
    label: 'Kas dan bank',
    items: [{ href: '/kas/rekonsiliasi', label: 'Rekonsiliasi bank', permission: 'bank.read' }],
  },
  {
    label: 'Utang usaha',
    items: [
      { href: '/utang/faktur', label: 'Faktur vendor', permission: 'payable.read' },
      {
        href: '/utang/belum-difaktur',
        label: 'Penerimaan belum difaktur',
        permission: 'payable.read',
      },
      { href: '/utang/jatuh-tempo', label: 'Utang yang belum dibayar', permission: 'payable.read' },
      { href: '/utang/pembayaran', label: 'Pembayaran vendor', permission: 'payable.read' },
    ],
  },
  {
    label: 'Keuangan',
    items: [
      { href: '/keuangan/jurnal', label: 'Jurnal', permission: 'finance.read' },
      { href: '/keuangan/jurnal-manual', label: 'Jurnal manual', permission: 'finance.read' },
      { href: '/keuangan/buku-besar', label: 'Buku besar', permission: 'finance.read' },
      { href: '/keuangan/laporan/neraca-saldo', label: 'Neraca saldo', permission: 'finance.read' },
      { href: '/keuangan/laporan/laba-rugi', label: 'Laba rugi', permission: 'finance.read' },
      { href: '/keuangan/laporan/neraca', label: 'Neraca', permission: 'finance.read' },
      { href: '/keuangan/laporan/arus-kas', label: 'Arus kas', permission: 'finance.read' },
      { href: '/keuangan/periode', label: 'Periode akuntansi', permission: 'finance.read' },
      { href: '/keuangan/akun', label: 'Akun', permission: 'finance.read' },
      { href: '/keuangan/aturan-posting', label: 'Aturan posting', permission: 'finance.read' },
      {
        href: '/keuangan/rekening',
        label: 'Rekening bank dan kas',
        permission: 'finance.read',
      },
      { href: '/keuangan/pajak', label: 'Tarif pajak', permission: 'finance.read' },
      { href: '/keuangan/tarif-mesin', label: 'Tarif mesin', permission: 'work-rate.read' },
      { href: '/keuangan/biaya-standar', label: 'Biaya standar', permission: 'job-cost.read' },
    ],
  },
  {
    label: 'Master organisasi',
    items: [
      { href: '/master/business-unit', label: 'Business Unit', permission: 'master-data.read' },
      { href: '/master/departemen', label: 'Departemen', permission: 'master-data.read' },
      { href: '/master/gudang', label: 'Gudang', permission: 'master-data.read' },
      { href: '/master/lokasi', label: 'Lokasi', permission: 'master-data.read' },
      { href: '/master/mesin', label: 'Mesin', permission: 'master-data.read' },
      { href: '/master/bin', label: 'Bin', permission: 'master-data.read' },
    ],
  },
  {
    label: 'Master referensi',
    items: [
      { href: '/master/satuan', label: 'Satuan', permission: 'master-data.read' },
      { href: '/master/konversi', label: 'Konversi satuan', permission: 'master-data.read' },
      { href: '/master/tipe-item', label: 'Tipe item', permission: 'master-data.read' },
      { href: '/master/kategori-item', label: 'Kategori item', permission: 'master-data.read' },
      { href: '/master/kode-alasan', label: 'Kode alasan', permission: 'master-data.read' },
      { href: '/master/vendor', label: 'Vendor', permission: 'master-data.read' },
      { href: '/master/mata-uang', label: 'Mata uang', permission: 'master-data.read' },
      { href: '/master/termin', label: 'Termin pembayaran', permission: 'master-data.read' },
    ],
  },
  { label: 'Administrasi', items: [{ href: '/user', label: 'User', permission: 'user.read' }] },
];

/** Hanya mengatur tampilan. Yang menolak akses tetap API. */
export function navigationFor(permissions: readonly Permission[]): NavigationSection[] {
  return SECTIONS.map(({ label, items }) => ({
    label,
    items: items
      .filter(({ permission }) => !permission || permissions.includes(permission))
      .map(({ href, label }) => ({ href, label })),
  })).filter(({ items }) => items.length > 0);
}

/** Bagian dan menu yang memuat alamat ini, termasuk halaman detail di bawahnya. */
export function locate(sections: NavigationSection[], pathname: string) {
  return sections
    .flatMap((section) => section.items.map((item) => ({ section, item })))
    .filter(({ item }) => pathname === item.href || pathname.startsWith(`${item.href}/`))
    .sort((a, b) => b.item.href.length - a.item.href.length)[0];
}
