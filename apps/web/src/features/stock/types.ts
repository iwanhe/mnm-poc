import type { components } from '@mbms/api-client';

type Schemas = components['schemas'];

export type StockBalance = Schemas['StockBalanceDto'];
export type StockTransaction = Schemas['StockTransactionDto'];
export type StockTxnType = Schemas['StockTxnType'];
export type LotQualityStatus = Schemas['LotQualityStatus'];
export type Lot = Schemas['LotDto'];

export const TXN_TYPES: Record<StockTxnType, string> = {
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

export const LOT_QUALITY: Record<LotQualityStatus, string> = {
  QUARANTINE: 'Karantina',
  PASS: 'Lolos',
  HOLD: 'Ditahan',
  REWORK: 'Dikerjakan ulang',
  REJECT: 'Ditolak',
};

/** Tempat stok dalam satu baris teks: lokasi, dan bin bila ada. */
export const placeName = (row: Pick<StockBalance, 'location' | 'bin'>) =>
  row.bin ? `${row.location.code} / ${row.bin.code}` : row.location.code;

/** Kebalikan dari nilai pilihan `loadOptions.places`. */
export function placeOf(value: string): { locationId: string; binId: string | null } {
  const [locationId = '', binId] = value.split('/');
  return { locationId, binId: binId || null };
}
