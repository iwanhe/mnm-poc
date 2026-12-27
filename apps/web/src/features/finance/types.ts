import type { components } from '@mbms/api-client';

type Schemas = components['schemas'];

export type Account = Schemas['AccountDto'];
export type AccountType = Schemas['AccountType'];
export type FiscalPeriod = Schemas['FiscalPeriodDto'];
export type PostingRule = Schemas['PostingRuleDto'];
export type BankAccount = Schemas['BankAccountDto'];
export type TaxRate = Schemas['TaxRateDto'];
export type TaxKind = Schemas['TaxKind'];
export type ManualJournal = Schemas['ManualJournalDetailDto'];
export type PostingPurpose = Schemas['PostingPurpose'];

export type PeriodClosing = Schemas['PeriodClosingDto'];
export type MonthEndUnit = Schemas['MonthEndUnitDto'];
export type CashFlowGroup = Schemas['CashFlowGroup'];
export type CostPool = Schemas['CostPool'];

export const COST_POOLS: Record<CostPool, string> = {
  MACHINE: 'Biaya mesin',
  LABOUR: 'Biaya tenaga kerja',
  OVERHEAD: 'Overhead',
};

export const CASH_FLOW_GROUPS: Record<CashFlowGroup, string> = {
  OPERATING: 'Operasi',
  INVESTING: 'Investasi',
  FINANCING: 'Pendanaan',
};

export const STATEMENTS: Record<Schemas['StatementKey'], string> = {
  'neraca-saldo': 'Neraca saldo',
  'laba-rugi': 'Laba rugi',
  neraca: 'Neraca',
  'arus-kas': 'Arus kas',
};

/** Alamat dokumen asal jurnal. */
export const SOURCE_PATHS: Record<Schemas['SourcePage'], string> = {
  GOODS_RECEIPT: '/pembelian/penerimaan',
  PURCHASE_ORDER: '/pembelian/po',
  ISSUE_REQUEST: '/permintaan-barang',
  TRANSFER: '/stok/transfer',
  STOCK_COUNT: '/stok/opname',
  TOOL_LOAN: '/pinjam-tools',
  JOB: '/produksi/job',
  PROJECT: '/proyek',
  WORK_ORDER: '/proyek/work-order',
  DELIVERY: '/penjualan/pengiriman',
  CUSTOMER_RETURN: '/penjualan/retur',
  VENDOR_INVOICE: '/utang/faktur',
  VENDOR_PAYMENT: '/utang/pembayaran',
  CUSTOMER_INVOICE: '/piutang/faktur',
  CUSTOMER_RECEIPT: '/piutang/penerimaan',
  CREDIT_NOTE: '/piutang/nota-kredit',
  MANUAL_JOURNAL: '/keuangan/jurnal-manual',
  FISCAL_PERIOD: '/keuangan/periode',
};

export const ACCOUNT_TYPES: Record<AccountType, string> = {
  ASSET: 'Aset',
  LIABILITY: 'Kewajiban',
  EQUITY: 'Ekuitas',
  REVENUE: 'Pendapatan',
  EXPENSE: 'Beban',
};

export const MANUAL_JOURNAL_STATUSES: Record<Schemas['ManualJournalStatus'], string> = {
  DRAFT: 'Draft',
  SUBMITTED: 'Menunggu persetujuan',
  REJECTED: 'Ditolak',
  POSTED: 'Dibukukan',
  CANCELLED: 'Dibatalkan',
};

export const POSTING_PURPOSES: Record<PostingPurpose, string> = {
  INVENTORY: 'Akun persediaan',
  RECEIPT: 'Penerimaan pembelian',
  WIP: 'Barang dalam proses',
  MACHINE_ABSORBED: 'Biaya mesin yang diserap',
  LABOUR_ABSORBED: 'Biaya tenaga kerja yang diserap',
  OVERHEAD_ABSORBED: 'Overhead yang diserap',
  PROJECT_COST: 'Biaya proyek',
  COGS: 'Harga pokok penjualan',
  REVENUE: 'Pendapatan',
  UNBILLED: 'Piutang belum ditagih',
  ISSUE: 'Pemakaian barang',
  MISC_IN: 'Barang masuk lain-lain',
  MISC_OUT: 'Barang keluar lain-lain',
  COUNT_ADJ_IN: 'Selisih lebih opname',
  COUNT_ADJ_OUT: 'Selisih kurang opname',
  COST_VARIANCE: 'Selisih harga persediaan',
  PAYABLE: 'Utang usaha',
  VENDOR_ADVANCE: 'Uang muka vendor',
  RECEIVABLE: 'Piutang usaha',
  RETENTION: 'Piutang retensi',
  CONTRACT_BALANCE: 'Tagihan kontrak proyek',
  CUSTOMER_ADVANCE: 'Uang muka customer',
  SALES_RETURN: 'Retur dan potongan penjualan',
  PROJECT_LOSS: 'Rugi proyek yang dicadangkan',
  LOSS_PROVISION: 'Cadangan rugi proyek',
  RETAINED_EARNINGS: 'Saldo laba',
};

/** Nama sumber jurnal. Tambahkan saat modul sumbernya dibuat. */
export const JOURNAL_SOURCES: Record<string, string> = {
  STOCK_POSTING: 'Transaksi stok',
  PRODUCTION_REPORT: 'Laporan produksi',
  JOB_CLOSING: 'Penutupan Job',
  WORK_ORDER_REPORT: 'Jam kerja proyek',
  DELIVERY: 'Surat jalan',
  SERVICE_RECEIPT: 'Jasa vendor',
  VENDOR_INVOICE: 'Faktur vendor',
  VENDOR_INVOICE_CANCELLATION: 'Pembatalan faktur vendor',
  VENDOR_PAYMENT: 'Pembayaran vendor',
  ADVANCE_APPLICATION: 'Potongan uang muka vendor',
  CUSTOMER_INVOICE: 'Faktur customer',
  CUSTOMER_RECEIPT: 'Penerimaan dari customer',
  RECEIPT_ALLOCATION: 'Pelunasan faktur customer',
  CREDIT_NOTE: 'Nota kredit',
  MANUAL_JOURNAL: 'Jurnal manual',
  YEAR_CLOSING: 'Penutup tahun',
  COST_ALLOCATION: 'Pembagian biaya akhir bulan',
  PROJECT_REVENUE: 'Pendapatan proyek akhir bulan',
  JOURNAL_REVERSAL: 'Jurnal balik',
};

export const TAX_KINDS: Record<TaxKind, string> = {
  VAT_INPUT: 'PPN masukan',
  VAT_OUTPUT: 'PPN keluaran',
  WITHHOLDING: 'PPh yang kita potong dari vendor',
  WITHHELD: 'PPh yang dipotong customer',
};
