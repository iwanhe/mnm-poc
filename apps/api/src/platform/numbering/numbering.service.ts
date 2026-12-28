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
  INQ: 'Inquiry',
  PL: 'Price list dan agreement',
  ES: 'Estimasi biaya',
  CS: 'Tutup Sales Order',
  QT: 'Quotation',
  JO: 'Job Order',
  SR: 'Penerimaan jasa',
  QC: 'Hasil uji',
  LP: 'Laporan produksi',
  XM: 'Tambahan material Job',
  RO: 'Buka kembali Job',
  PRJ: 'Proyek',
  BG: 'Anggaran proyek',
  WO: 'Work Order proyek',
  LK: 'Laporan kerja proyek',
  PC: 'Klaim progres proyek',
  VI: 'Faktur vendor',
  VP: 'Pembayaran vendor',
  RV: 'Penerimaan kas dari customer',
  RT: 'Retur customer',
  CN: 'Nota kredit',
  MJ: 'Jurnal manual',
  FP: 'Buka kembali periode',
  JV: 'Jurnal',
} as const;

export type DocType = keyof typeof DOC_TYPES;

/** Digit keempat nomor dokumen penjualan. */
const SALES_DOCUMENTS = {
  ORDER: 1,
  DELIVERY: 2,
  QUOTATION: 3,
  AGREEMENT: 4,
  INVOICE: 5,
} as const;
export type SalesDocument = keyof typeof SALES_DOCUMENTS;

/** Kode MNM di nomor dokumen penjualan. */
const COMPANY_DIGIT = 3;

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

    const lastNo = await this.increment(tx, ctx, buCode, docType, period);
    // Setelah 9999, nomor bertambah menjadi 5 digit dan tetap unik.
    return `${docType}-${buCode}-${period}-${String(lastNo).padStart(4, '0')}`;
  }

  /**
   * Nomor dokumen penjualan 12 digit menurut pola FPM OTS (K-04): tahun, kode PT, jenis dokumen,
   * tipe penjualan, lalu nomor urut per tahun. Misalnya `263110100001`.
   */
  async nextSales(
    tx: Tx,
    ctx: TenantContext,
    document: SalesDocument,
    salesType: string,
    date: string,
  ): Promise<string> {
    const prefix = `${COMPANY_DIGIT}${SALES_DOCUMENTS[document]}${salesType}`;
    const lastNo = await this.increment(tx, ctx, 'SALES', prefix, date.slice(0, 4));
    if (lastNo > 99_999) throw new Error(`Nomor ${document} ${salesType} tahun ini sudah habis`);
    return `${date.slice(2, 4)}${prefix}${String(lastNo).padStart(5, '0')}`;
  }

  /**
   * Nomor Job 10 digit menurut pola FPM STP (K-04): tahun, `2`, kode IO lokasi produksi, lalu nomor
   * urut per lokasi per tahun. Misalnya `2623310001`.
   */
  async nextJob(tx: Tx, ctx: TenantContext, ioCode: string, date: string): Promise<string> {
    const lastNo = await this.increment(tx, ctx, 'JOB', ioCode, date.slice(0, 4));
    if (lastNo > 9_999) throw new Error(`Nomor Job lokasi ${ioCode} tahun ini sudah habis`);
    return `${date.slice(2, 4)}2${ioCode}${String(lastNo).padStart(4, '0')}`;
  }

  private async increment(
    tx: Tx,
    { organizationId }: TenantContext,
    scope: string,
    docType: string,
    period: string,
  ): Promise<number> {
    const [row] = await tx.$queryRaw<{ lastNo: number }[]>`
      insert into core.doc_sequence as s (organization_id, bu_code, doc_type, period, last_no)
      values (${organizationId}::uuid, ${scope}, ${docType}, ${period}, 1)
      on conflict (organization_id, bu_code, doc_type, period)
      do update set last_no = s.last_no + 1
      returning last_no as "lastNo"`;
    return row!.lastNo;
  }
}
