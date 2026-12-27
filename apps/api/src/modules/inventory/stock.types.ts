import type { Prisma } from '../../generated/prisma/client.js';
import type { LocationType } from '../master-data/organization.dto.js';

export const STOCK_TXN_TYPES = [
  'RECEIPT',
  'PROD_RECEIPT',
  'ISSUE',
  'RETURN',
  'MISC_IN',
  'MISC_OUT',
  'DELIVERY',
  'TRANSFER_OUT',
  'TRANSFER_IN',
  'CONV_OUT',
  'CONV_IN',
  'COUNT_ADJ_IN',
  'COUNT_ADJ_OUT',
  'COST_ADJ',
  'REVERSAL',
] as const;
export type StockTxnType = (typeof STOCK_TXN_TYPES)[number];

export const LOT_QUALITY_STATUSES = ['QUARANTINE', 'PASS', 'HOLD', 'REWORK', 'REJECT'] as const;
export type LotQualityStatus = (typeof LOT_QUALITY_STATUSES)[number];

/**
 * Lokasi yang isinya tidak bernilai. Barang di sini tidak ikut rata-rata harga, jadi sparepart
 * bekas tidak menurunkan harga sparepart baru. Stok bernilai tidak bisa dipindah ke atau dari sini;
 * keluarkan dulu dengan alasan, supaya nilainya dibebankan.
 */
export const UNVALUED_LOCATIONS: string[] = [
  'WASTE',
  'AVAL',
  'SPAREPART_2ND',
] satisfies LocationType[];

/** Barangnya tidak ada di gudang, jadi tidak ikut opname satu gudang. */
export const UNCOUNTED_LOCATIONS: string[] = ['IN_TRANSIT', 'DEPT_LOAN'] satisfies LocationType[];

export const isValued = (locationType: string, ownerCustomerId: string | null): boolean =>
  ownerCustomerId === null && !UNVALUED_LOCATIONS.includes(locationType);

/** Jenis transaksi yang bisa diminta modul lain. Transfer selalu dua baris, lihat `to`. */
export type StockMoveType = Exclude<StockTxnType, 'TRANSFER_IN' | 'COST_ADJ' | 'REVERSAL'>;

export interface StockPlace {
  locationId: string;
  binId?: string | null | undefined;
}

export interface StockMove extends StockPlace {
  txnType: StockMoveType;
  itemId: string;
  /** Selalu positif, dalam satuan stok item. */
  qty: string;
  lotId?: string | null | undefined;
  /** Untuk barang masuk, sebagai ganti `lotId`. Lot baru dibuat bila belum ada. */
  lotNo?: string | null | undefined;
  /** Kosong berarti milik perusahaan. */
  ownerCustomerId?: string | null | undefined;
  /**
   * Tujuan; wajib untuk `TRANSFER_OUT` dan hanya untuk itu. Dengan `heldLotNo`, barangnya menjadi
   * lot baru yang ditahan QC, supaya sisa lot asalnya tidak ikut ditahan.
   */
  to?: StockPlace & { heldLotNo?: string | null | undefined };
  /** Hanya untuk barang masuk. Kosong berarti memakai rata-rata saat ini. */
  unitCost?: string | null | undefined;
  reasonCodeId?: string | null | undefined;
  departmentId?: string | null | undefined;
  /** Hanya untuk `ISSUE` dan `PROD_RECEIPT`: akun lawannya barang dalam proses Job ini. */
  jobId?: string | null | undefined;
  /** Hanya untuk `ISSUE`: menjadi biaya material pekerjaan proyek ini. */
  wbsId?: string | null | undefined;
  reference?: string | null | undefined;
  /** Status lot selain lolos yang boleh keluar, misalnya untuk sampel uji. */
  alsoStatuses?: readonly LotQualityStatus[];
}

export interface StockSource {
  type: string;
  id: string;
  /** Nomor dokumen, untuk keterangan jurnal. */
  no: string;
}

export interface StockPosting {
  /** `YYYY-MM-DD` menurut kalender Jakarta. */
  txnDate: string;
  source?: StockSource;
  moves: StockMove[];
  /** Stoknya sudah dipesan dokumen ini lewat ReservationService, dan pesanannya ikut terpakai. */
  reserved?: boolean;
}

/** Koreksi nilai stok tanpa mengubah qty. Akun lawannya barang dalam proses Job ini. */
export interface StockRevaluation {
  txnDate: string;
  source: StockSource;
  /** Job yang ditutup. Kosong berarti selisih faktur vendor. */
  jobId?: string;
  entries: {
    balanceId: string;
    /** Positif menambah nilai, negatif menguranginya. */
    value: Prisma.Decimal;
  }[];
}

export interface PostedStock {
  id: string;
  txnNo: string;
  lotId: string | null;
  /** Nilai yang keluar atau masuk, selalu positif. */
  value: string;
}
