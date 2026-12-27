import type { Permission } from '../../platform/auth/roles.js';
import type { LotQualityStatus, StockTxnType } from '../inventory/stock.types.js';
import type { CostType } from '../production/cost-types.js';
import type { JobStatus, JobType } from '../production/jobs.dto.js';
import type { StockCountStatus } from '../inventory/stock-counts.dto.js';

export const COLUMN_TYPES = [
  'text',
  'number',
  'money',
  'date',
  'month',
  'datetime',
  'flag',
] as const;
export type ColumnType = (typeof COLUMN_TYPES)[number];

export interface ReportColumn {
  /** Nama kolom di view. */
  name: string;
  label: string;
  type?: ColumnType;
  /** Arti kode, misalnya status. */
  labels?: Record<string, string>;
  /** Kolom hilang bila user tidak punya hak ini. */
  permission?: Permission;
  /** Dijumlahkan di bawah tabel. Hanya untuk nilai uang; qty antar-item beda satuan. */
  total?: true;
}

export interface ReportDefinition {
  title: string;
  description: string;
  /** View di schema `reporting`. */
  view: string;
  permission: Permission;
  /** Kolom yang dicari dengan isian pencarian. */
  search: string[];
  /** Kolom tanggal untuk filter periode. */
  period?: string;
  /** Data satu organisasi yang tidak dimiliki satu BU. */
  allUnits?: true;
  order: string;
  columns: ReportColumn[];
}

const LOT_STATUS: Record<LotQualityStatus, string> = {
  QUARANTINE: 'Karantina',
  PASS: 'Lolos',
  HOLD: 'Ditahan',
  REWORK: 'Dikerjakan ulang',
  REJECT: 'Ditolak',
};

const TXN_TYPE: Record<StockTxnType, string> = {
  RECEIPT: 'Penerimaan pembelian',
  PROD_RECEIPT: 'Hasil produksi',
  ISSUE: 'Pemakaian barang',
  RETURN: 'Pengembalian barang',
  MISC_IN: 'Barang masuk lain-lain',
  MISC_OUT: 'Barang keluar lain-lain',
  DELIVERY: 'Diterima customer',
  TRANSFER_OUT: 'Transfer keluar',
  TRANSFER_IN: 'Transfer masuk',
  CONV_OUT: 'Konversi keluar',
  CONV_IN: 'Konversi masuk',
  COUNT_ADJ_IN: 'Selisih lebih opname',
  COUNT_ADJ_OUT: 'Selisih kurang opname',
  COST_ADJ: 'Koreksi biaya Job',
  REVERSAL: 'Transaksi balik',
};

const JOB_TYPE: Record<JobType, string> = {
  REGULAR: 'Pesanan',
  SERVICE: 'Jasa',
  PROOF: 'Proof',
  INTERNAL: 'Kebutuhan sendiri',
  TRIAL: 'Trial',
  REWORK: 'Kerja ulang',
};

const JOB_STATUS: Partial<Record<JobStatus, string>> = {
  IN_PROGRESS: 'Berjalan',
  COMPLETED: 'Selesai',
  CLOSED: 'Ditutup',
};

const COST_TYPE: Record<CostType, string> = {
  PAPER: 'Kertas',
  INK: 'Tinta',
  PLATE: 'Plat',
  OTHER: 'Material lain',
  LABOUR: 'Tenaga kerja',
  MACHINE: 'Mesin',
  SUBCON: 'Vendor',
  OVERHEAD: 'Overhead',
};

const COUNT_STATUS: Record<StockCountStatus, string> = {
  DRAFT: 'Direncanakan',
  COUNTING: 'Sedang dihitung',
  SUBMITTED: 'Menunggu approval',
  REJECTED: 'Ditolak',
  POSTED: 'Selesai',
  CANCELLED: 'Dibatalkan',
};

const unit: ReportColumn = { name: 'business_unit', label: 'BU' };
const warehouse: ReportColumn = { name: 'warehouse', label: 'Gudang' };
const location: ReportColumn = { name: 'location', label: 'Lokasi' };
const bin: ReportColumn = { name: 'bin', label: 'Bin' };
const lot: ReportColumn = { name: 'lot_no', label: 'Lot' };
const uom: ReportColumn = { name: 'uom', label: 'Satuan' };
const item: ReportColumn[] = [
  { name: 'item_code', label: 'Kode item' },
  { name: 'item_name', label: 'Nama item' },
];
const job: ReportColumn[] = [
  { name: 'job_no', label: 'Job' },
  { name: 'type', label: 'Jenis', labels: JOB_TYPE },
  { name: 'status', label: 'Status', labels: JOB_STATUS },
  { name: 'job_date', label: 'Dibuat', type: 'date' },
];
const jobCost: ReportColumn[] = [
  { name: 'standard', label: 'Standar', type: 'money', total: true },
  { name: 'estimate', label: 'Estimasi', type: 'money', total: true },
  { name: 'actual', label: 'Aktual', type: 'money', total: true },
  { name: 'difference', label: 'Aktual - estimasi', type: 'money', total: true },
];
const ITEM_SEARCH = ['item_code', 'item_name'];

/** Daftar laporan, menurut urutan tampilnya. Kuncinya dipakai di alamat halaman. */
export const REPORTS: Record<string, ReportDefinition> = {
  // REQ-6.1.
  'stok-on-hand': {
    title: 'Stock On Hand',
    description: 'Saldo per lokasi, bin, lot, dan pemilik',
    view: 'reporting.stock_on_hand',
    permission: 'stock.read',
    search: [...ITEM_SEARCH, 'warehouse', 'location', 'lot_no', 'owner'],
    order: 'item_code, business_unit, warehouse, location, bin, lot_no, owner nulls first',
    columns: [
      ...item,
      unit,
      warehouse,
      location,
      bin,
      lot,
      { name: 'quality_status', label: 'Status mutu', labels: LOT_STATUS },
      { name: 'owner', label: 'Milik customer' },
      { name: 'qty_on_hand', label: 'Qty', type: 'number' },
      { name: 'qty_reserved', label: 'Dipesan', type: 'number' },
      uom,
      { name: 'min_stock', label: 'Min. stok', type: 'number' },
      { name: 'below_min', label: 'Di bawah min.', type: 'flag' },
    ],
  },
  'stok-minimum': {
    title: 'Item di Bawah Minimum',
    description: 'Termasuk yang habis. Dibandingkan dengan stok perusahaan di semua BU',
    view: 'reporting.below_min_stock',
    permission: 'stock.read',
    search: [...ITEM_SEARCH, 'category'],
    allUnits: true,
    order: 'item_code',
    columns: [
      ...item,
      { name: 'category', label: 'Kategori' },
      { name: 'min_stock', label: 'Min. stok', type: 'number' },
      uom,
    ],
  },
  // REQ-6.2.
  'kartu-stok': {
    title: 'Kartu Stok',
    description: 'Mutasi per item dengan saldo berjalan per BU dan pemilik, menurut urutan catat',
    view: 'reporting.stock_card',
    permission: 'stock.read',
    search: ITEM_SEARCH,
    period: 'txn_date',
    order: 'item_code, business_unit, owner nulls first, id',
    columns: [
      ...item,
      unit,
      { name: 'owner', label: 'Milik customer' },
      { name: 'txn_date', label: 'Tanggal', type: 'date' },
      { name: 'txn_no', label: 'Transaksi' },
      { name: 'txn_type', label: 'Jenis', labels: TXN_TYPE },
      location,
      bin,
      lot,
      { name: 'qty_in', label: 'Masuk', type: 'number' },
      { name: 'qty_out', label: 'Keluar', type: 'number' },
      { name: 'balance', label: 'Saldo', type: 'number' },
      uom,
      { name: 'source_no', label: 'Dokumen' },
      { name: 'reference', label: 'Referensi' },
    ],
  },
  // REQ-6.3.
  'stok-customer': {
    title: 'Stok Milik Customer',
    description: 'Titipan customer, terpisah dari stok perusahaan',
    view: 'reporting.customer_stock',
    permission: 'stock.read',
    search: [...ITEM_SEARCH, 'customer_code', 'customer', 'lot_no'],
    order: 'customer, item_code, business_unit, location, lot_no',
    columns: [
      { name: 'customer', label: 'Customer' },
      ...item,
      unit,
      location,
      lot,
      { name: 'qty_on_hand', label: 'Qty', type: 'number' },
      uom,
      { name: 'last_received', label: 'Terakhir diterima', type: 'date' },
      { name: 'last_reference', label: 'Surat jalan' },
    ],
  },
  'nilai-persediaan': {
    title: 'Nilai Persediaan',
    description: 'Nilai dan harga rata-rata per item di setiap BU',
    view: 'reporting.inventory_value',
    permission: 'stock-value.read',
    search: [...ITEM_SEARCH, 'category'],
    order: 'item_code, business_unit',
    columns: [
      ...item,
      { name: 'category', label: 'Kategori' },
      unit,
      { name: 'qty', label: 'Qty', type: 'number' },
      uom,
      { name: 'average_cost', label: 'Harga rata-rata', type: 'money' },
      { name: 'total_value', label: 'Nilai', type: 'money', total: true },
    ],
  },
  // REQ-6.4.
  'peminjaman-tools': {
    title: 'Peminjaman Tools',
    description: 'Yang masih dipinjam beserta keterlambatannya',
    view: 'reporting.tool_loan',
    permission: 'goods-request-all.read',
    search: [...ITEM_SEARCH, 'loan_no', 'department', 'borrower_name'],
    order: 'planned_return_date, loan_no, item_code',
    columns: [
      { name: 'loan_no', label: 'Nomor' },
      unit,
      { name: 'department', label: 'Departemen' },
      { name: 'borrower_name', label: 'Peminjam' },
      ...item,
      { name: 'qty', label: 'Qty', type: 'number' },
      uom,
      { name: 'planned_return_date', label: 'Rencana kembali', type: 'date' },
      { name: 'days_late', label: 'Hari terlambat', type: 'number' },
    ],
  },
  // REQ-6.5.
  'selisih-opname': {
    title: 'Selisih Stock Opname',
    description: 'Baris yang hasil hitungnya berbeda dari sistem',
    view: 'reporting.count_variance',
    permission: 'stock-count.read',
    search: [...ITEM_SEARCH, 'count_no', 'warehouse', 'location', 'lot_no'],
    period: 'month',
    order: 'month desc, count_no desc, tag_no',
    columns: [
      { name: 'count_no', label: 'Nomor' },
      { name: 'month', label: 'Bulan', type: 'month' },
      warehouse,
      location,
      ...item,
      lot,
      { name: 'system_qty', label: 'Sistem', type: 'number' },
      { name: 'counted_qty', label: 'Hitung', type: 'number' },
      { name: 'variance', label: 'Selisih', type: 'number' },
      uom,
      { name: 'variance_note', label: 'Analisa' },
      { name: 'status', label: 'Status', labels: COUNT_STATUS },
    ],
  },
  'po-terbuka': {
    title: 'PO Terbuka',
    description: 'Barang yang sudah dipesan dan belum diterima',
    view: 'reporting.open_purchase_order',
    permission: 'purchase-order.read',
    search: [...ITEM_SEARCH, 'po_no', 'vendor'],
    period: 'expected_date',
    order: 'expected_date, po_no, item_code',
    columns: [
      { name: 'po_no', label: 'PO' },
      { name: 'vendor', label: 'Vendor' },
      warehouse,
      ...item,
      { name: 'qty', label: 'Dipesan', type: 'number' },
      { name: 'qty_received', label: 'Diterima', type: 'number' },
      { name: 'qty_open', label: 'Sisa', type: 'number' },
      uom,
      { name: 'expected_date', label: 'Perkiraan tiba', type: 'date' },
      { name: 'days_late', label: 'Hari terlambat', type: 'number' },
      {
        name: 'open_amount',
        label: 'Nilai sisa',
        type: 'money',
        total: true,
        permission: 'purchase-price.read',
      },
    ],
  },
  'rekonsiliasi-stok-gl': {
    title: 'Rekonsiliasi Stok ke GL',
    description: 'Ledger stok, nilai per item, dan akun persediaan di GL harus sama',
    view: 'reporting.stock_gl_reconciliation',
    permission: 'finance.read',
    search: ['business_unit'],
    order: 'business_unit',
    columns: [
      unit,
      { name: 'ledger_value', label: 'Ledger stok', type: 'money', total: true },
      { name: 'valuation_value', label: 'Nilai per item', type: 'money', total: true },
      { name: 'gl_value', label: 'GL', type: 'money', total: true },
      { name: 'difference', label: 'Selisih', type: 'money', total: true },
      { name: 'qty_mismatches', label: 'Saldo qty berbeda', type: 'number' },
    ],
  },
  'riwayat-rekonsiliasi': {
    title: 'Riwayat Rekonsiliasi',
    description: 'Hasil pemeriksaan harian',
    view: 'reporting.stock_reconciliation_history',
    permission: 'finance.read',
    search: ['business_unit'],
    period: `created_at at time zone 'Asia/Jakarta'`,
    order: 'created_at desc, business_unit',
    columns: [
      { name: 'created_at', label: 'Dijalankan', type: 'datetime' },
      unit,
      { name: 'ledger_value', label: 'Ledger stok', type: 'money' },
      { name: 'valuation_value', label: 'Nilai per item', type: 'money' },
      { name: 'gl_value', label: 'GL', type: 'money' },
      { name: 'difference', label: 'Selisih', type: 'money' },
      { name: 'qty_mismatches', label: 'Saldo qty berbeda', type: 'number' },
    ],
  },
  // REQ-19.10. Standar dan estimasi untuk qty yang direncanakan.
  'biaya-job': {
    title: 'Biaya Job',
    description: 'Standar, estimasi, dan aktual setiap Job yang sudah berjalan',
    view: 'reporting.job_cost_summary',
    permission: 'job-cost.read',
    search: ['job_no', ...ITEM_SEARCH],
    period: 'job_date',
    order: 'job_no desc',
    columns: [
      ...job,
      unit,
      ...item,
      { name: 'qty_planned', label: 'Rencana', type: 'number' },
      { name: 'qty_received', label: 'Masuk stok', type: 'number' },
      uom,
      ...jobCost,
      { name: 'actual_unit_cost', label: 'Aktual per satuan', type: 'money' },
      { name: 'closing_date', label: 'Ditutup', type: 'date' },
    ],
  },
  'biaya-job-rinci': {
    title: 'Biaya Job per Jenis',
    description: 'Seperti Biaya Job, dirinci menurut jenis biaya',
    view: 'reporting.job_cost_detail',
    permission: 'job-cost.read',
    search: ['job_no', ...ITEM_SEARCH],
    period: 'job_date',
    order: 'job_no desc, line_no',
    columns: [
      ...job,
      unit,
      ...item,
      { name: 'cost_type', label: 'Jenis biaya', labels: COST_TYPE },
      ...jobCost,
    ],
  },
  // REQ-24.4. Sisa utang hari ini, menurut lamanya lewat jatuh tempo.
  'umur-utang': {
    title: 'Umur Utang',
    description: 'Faktur vendor yang belum lunas, menurut lamanya lewat jatuh tempo',
    view: 'reporting.payable_aging',
    permission: 'payable.read',
    search: ['vendor', 'invoice_no', 'vendor_invoice_no'],
    period: 'due_date',
    order: 'due_date, invoice_no',
    columns: [
      { name: 'vendor', label: 'Vendor' },
      { name: 'invoice_no', label: 'Nomor' },
      { name: 'vendor_invoice_no', label: 'Faktur vendor' },
      unit,
      { name: 'invoice_date', label: 'Tanggal faktur', type: 'date' },
      { name: 'due_date', label: 'Jatuh tempo', type: 'date' },
      { name: 'days_overdue', label: 'Hari lewat', type: 'number' },
      { name: 'not_due', label: 'Belum jatuh tempo', type: 'money', total: true },
      { name: 'overdue_30', label: 'Lewat 1-30 hari', type: 'money', total: true },
      { name: 'overdue_60', label: 'Lewat 31-60 hari', type: 'money', total: true },
      { name: 'overdue_90', label: 'Lewat 61-90 hari', type: 'money', total: true },
      { name: 'overdue_more', label: 'Lewat lebih dari 90 hari', type: 'money', total: true },
      { name: 'outstanding', label: 'Sisa utang', type: 'money', total: true },
    ],
  },
  'umur-piutang': {
    title: 'Umur Piutang',
    description: 'Faktur customer yang belum lunas, menurut lamanya lewat jatuh tempo',
    view: 'reporting.receivable_aging',
    permission: 'receivable.read',
    search: ['customer', 'invoice_no', 'tax_invoice_no'],
    period: 'due_date',
    order: 'due_date, invoice_no',
    columns: [
      { name: 'customer', label: 'Customer' },
      { name: 'invoice_no', label: 'Nomor' },
      { name: 'tax_invoice_no', label: 'Faktur pajak' },
      unit,
      { name: 'invoice_date', label: 'Tanggal faktur', type: 'date' },
      { name: 'due_date', label: 'Jatuh tempo', type: 'date' },
      { name: 'days_overdue', label: 'Hari lewat', type: 'number' },
      { name: 'not_due', label: 'Belum jatuh tempo', type: 'money', total: true },
      { name: 'overdue_30', label: 'Lewat 1-30 hari', type: 'money', total: true },
      { name: 'overdue_60', label: 'Lewat 31-60 hari', type: 'money', total: true },
      { name: 'overdue_90', label: 'Lewat 61-90 hari', type: 'money', total: true },
      { name: 'overdue_more', label: 'Lewat lebih dari 90 hari', type: 'money', total: true },
      { name: 'outstanding', label: 'Sisa piutang', type: 'money', total: true },
    ],
  },
};
