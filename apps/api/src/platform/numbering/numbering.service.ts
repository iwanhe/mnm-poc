import { Injectable } from '@nestjs/common';
import type { TenantContext } from '../db/actor-context.js';
import type { Tx } from '../db/db.service.js';

/** Prefix nomor dokumen. */
export const DOC_TYPES = {
  IR: 'Request item',
  CR: 'Request customer',
  IQ: 'Permintaan barang',
  TL: 'Peminjaman tools',
  TR: 'Transfer stok',
  SC: 'Stock opname',
  AV: 'Konversi aval',
  TX: 'Transaksi stok',
  PR: 'Purchase Requisition',
  RFQ: 'Permintaan penawaran',
  PO: 'Purchase Order',
  GR: 'Goods Receipt',
  RC: 'Recipe',
  QT: 'Quotation',
  JO: 'Job Order',
  PRJ: 'Proyek',
  JV: 'Jurnal',
} as const;

export type DocType = keyof typeof DOC_TYPES;

@Injectable()
export class NumberingService {
  /**
   * Nomor berikutnya, misalnya `PR-LEM-2026-0001`. Nomor yang transaksinya batal dipakai lagi,
   * jadi urutannya tidak bolong.
   *
   * Panggil sedekat mungkin dengan akhir transaksi: transaksi lain yang butuh nomor sejenis
   * menunggu sampai transaksi ini selesai.
   *
   * @param date tanggal dokumen `YYYY-MM-DD` menurut kalender Jakarta
   */
  async next(
    tx: Tx,
    ctx: TenantContext,
    docType: DocType,
    buCode: string,
    date: string,
  ): Promise<string> {
    const period = /^(\d{4})-\d{2}-\d{2}$/.exec(date)?.[1];
    if (!period) throw new Error(`Tanggal dokumen harus YYYY-MM-DD, bukan "${date}"`);

    const [row] = await tx.$queryRaw<{ lastNo: number }[]>`
      insert into core.doc_sequence as s (organization_id, bu_code, doc_type, period, last_no)
      values (${ctx.organizationId}::uuid, ${buCode}, ${docType}, ${period}, 1)
      on conflict (organization_id, bu_code, doc_type, period)
      do update set last_no = s.last_no + 1
      returning last_no as "lastNo"`;
    // Setelah 9999, nomor bertambah menjadi 5 digit dan tetap unik.
    return `${docType}-${buCode}-${period}-${String(row!.lastNo).padStart(4, '0')}`;
  }
}
