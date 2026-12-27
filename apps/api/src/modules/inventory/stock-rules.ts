import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  isValued,
  type LotQualityStatus,
  type StockMove,
  type StockMoveType,
} from './stock.types.js';

/** Data master yang diperlukan untuk memeriksa satu gerakan stok. */
export interface MoveFacts {
  item: { code: string; active: boolean; stockable: boolean; lotControl: boolean };
  location: PlaceFacts;
  to?: PlaceFacts | undefined;
  lot?: { lotNo: string; qualityStatus: string } | undefined;
  reason?: ReasonFacts | undefined;
}

export interface PlaceFacts {
  code: string;
  type: string;
  active: boolean;
  binControl: boolean;
  /** Undefined bila bin diisi tetapi tidak dikenal. */
  bin?: { locationId: string; active: boolean } | undefined;
}

interface ReasonFacts {
  active: boolean;
  direction: string;
  zeroValue: boolean;
  customerOwned: boolean;
}

export const INBOUND: readonly StockMoveType[] = [
  'RECEIPT',
  'PROD_RECEIPT',
  'RETURN',
  'MISC_IN',
  'CONV_IN',
  'COUNT_ADJ_IN',
];

const LOT_STATUS_LABELS: Record<LotQualityStatus, string> = {
  QUARANTINE: 'karantina',
  PASS: 'lolos',
  HOLD: 'ditahan',
  REWORK: 'dikerjakan ulang',
  REJECT: 'ditolak',
};

/** REQ-5.2 s.d. REQ-5.8. Saldo cukup atau tidaknya diperiksa saat saldo diubah. */
export function assertMoveAllowed(move: StockMove, facts: MoveFacts): void {
  const { item, location, to, lot, reason } = facts;
  const inbound = INBOUND.includes(move.txnType);
  const owner = move.ownerCustomerId ?? null;

  if (!item.active || !item.stockable) {
    throw conflict('ITEM_NOT_STOCKABLE', `Item ${item.code} bukan item stok atau tidak aktif`);
  }
  if (!/^\d{1,12}(\.\d{1,6})?$/.test(move.qty) || Number(move.qty) === 0) {
    throw invalid('QTY_INVALID', 'Qty harus lebih dari nol, maksimal 6 desimal');
  }
  assertPlace(move, location);
  if ((move.txnType === 'TRANSFER_OUT') !== Boolean(move.to && to)) {
    throw new Error('Tujuan wajib untuk transfer, dan hanya untuk transfer');
  }
  if (move.to && to) {
    assertPlace(move.to, to);
    if (
      move.to.locationId === move.locationId &&
      (move.to.binId ?? null) === (move.binId ?? null)
    ) {
      throw invalid('SAME_PLACE', 'Lokasi asal dan tujuan harus berbeda');
    }
    if (isValued(location.type, owner) !== isValued(to.type, owner)) {
      throw conflict(
        'VALUE_BOUNDARY',
        'Stok bernilai tidak bisa dipindah ke atau dari lokasi waste, aval, atau sparepart ' +
          'bekas. Catat sebagai barang keluar dengan kode alasan, lalu terima di lokasi itu.',
      );
    }
  }

  const hasLot = Boolean(move.lotId ?? (inbound && move.lotNo));
  if (item.lotControl && !hasLot)
    throw invalid('LOT_REQUIRED', `Item ${item.code} wajib memakai lot`);
  if (!item.lotControl && (move.lotId ?? move.lotNo)) {
    throw invalid('LOT_NOT_ALLOWED', `Item ${item.code} tidak memakai lot`);
  }
  if (lot) assertLotStatus(move, lot, to);

  assertReason(move, location, reason);
  if (move.jobId && move.txnType !== 'ISSUE' && move.txnType !== 'PROD_RECEIPT') {
    throw new Error('Job hanya untuk pemakaian material dan hasil produksi');
  }
  if (move.wbsId && move.txnType !== 'ISSUE') {
    throw new Error('Pekerjaan proyek hanya untuk pemakaian material');
  }
  // Modul Job memastikan pemiliknya sama dengan customer yang memesan jasanya.
  const forJob = move.txnType === 'ISSUE' && Boolean(move.jobId);
  if (owner && !forJob && (move.txnType === 'ISSUE' || move.txnType === 'CONV_OUT')) {
    throw conflict(
      'CUSTOMER_STOCK',
      'Stok milik customer tidak boleh dipakai untuk keperluan lain',
    );
  }
}

function assertPlace({ binId }: { binId?: string | null | undefined }, place: PlaceFacts): void {
  if (!place.active) throw conflict('LOCATION_INACTIVE', `Lokasi ${place.code} sudah nonaktif`);
  if (place.binControl && !binId) {
    throw invalid('BIN_REQUIRED', `Lokasi ${place.code} wajib memakai bin`);
  }
  if (!place.binControl && binId) {
    throw invalid('BIN_NOT_ALLOWED', `Lokasi ${place.code} tidak memakai bin`);
  }
  if (binId && !place.bin?.active) {
    throw invalid('BIN_UNKNOWN', `Bin tidak dikenal atau nonaktif di lokasi ${place.code}`);
  }
}

/** REQ-5.8. Lot yang ditolak masih bisa dikeluarkan dengan alasan, misalnya untuk dimusnahkan. */
function assertLotStatus(
  { txnType, alsoStatuses = [] }: StockMove,
  { lotNo, qualityStatus }: NonNullable<MoveFacts['lot']>,
  to: PlaceFacts | undefined,
): void {
  const restricted: readonly StockMoveType[] = ['ISSUE', 'MISC_OUT', 'TRANSFER_OUT', 'CONV_OUT'];
  if (qualityStatus === 'PASS' || !restricted.includes(txnType)) return;
  if (alsoStatuses.includes(qualityStatus as LotQualityStatus)) return;
  if (txnType === 'TRANSFER_OUT' && to?.type === 'HOLD') return;
  if (txnType === 'MISC_OUT' && qualityStatus === 'REJECT') return;
  throw conflict(
    'LOT_NOT_RELEASED',
    `Lot ${lotNo} berstatus ${LOT_STATUS_LABELS[qualityStatus as LotQualityStatus]}; belum boleh dipakai`,
  );
}

/** REQ-5.4 s.d. REQ-5.6. */
function assertReason(
  move: StockMove,
  location: PlaceFacts,
  reason: ReasonFacts | undefined,
): void {
  const { txnType, reference } = move;
  const owner = move.ownerCustomerId ?? null;
  if (txnType !== 'MISC_IN' && txnType !== 'MISC_OUT') {
    if (reason) throw invalid('REASON_NOT_ALLOWED', 'Transaksi ini tidak memakai kode alasan');
    return;
  }
  const direction = txnType === 'MISC_IN' ? 'IN' : 'OUT';
  if (!reason?.active || (reason.direction !== 'BOTH' && reason.direction !== direction)) {
    throw invalid('REASON_INVALID', 'Kode alasan wajib dan harus sesuai arah transaksi');
  }
  if (reason.customerOwned !== Boolean(owner)) {
    throw invalid(
      'OWNER_MISMATCH',
      reason.customerOwned
        ? 'Customer wajib diisi untuk material customer'
        : 'Kode alasan ini hanya untuk stok milik perusahaan',
    );
  }
  if (txnType === 'MISC_OUT') return;
  if (reason.zeroValue && !reference) {
    throw invalid(
      'REFERENCE_REQUIRED',
      'Referensi wajib diisi: nomor surat jalan untuk material customer, atau nomor berita acara',
    );
  }
  if (reason.zeroValue === isValued(location.type, owner)) {
    throw invalid(
      'VALUE_LOCATION_MISMATCH',
      reason.zeroValue
        ? 'Barang tanpa nilai hanya bisa diterima di lokasi waste, aval, atau sparepart bekas'
        : 'Lokasi ini hanya untuk barang tanpa nilai. Pakai kode alasan yang bernilai nol.',
    );
  }
}

const invalid = (code: string, message: string) => new BadRequestException({ code, message });
const conflict = (code: string, message: string) => new ConflictException({ code, message });
