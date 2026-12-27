import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import type { ActorContext } from '../db/actor-context.js';
import type { Tx } from '../db/db.service.js';
import { constantSql, sql } from '../db/sql.js';
import {
  type DocType,
  NumberingService,
  type SalesDocument,
} from '../numbering/numbering.service.js';

/** Tabel yang dikunci dengan kolom `version`. */
const TABLES = {
  item_request: 'mdm.item_request',
  customer_request: 'mdm.customer_request',
  stock_transfer: 'inventory.stock_transfer',
  issue_request: 'inventory.issue_request',
  tool_loan: 'inventory.tool_loan',
  stock_count: 'inventory.stock_count',
  aval_conversion: 'inventory.aval_conversion',
  inspection: 'inventory.inspection',
  item_lot: 'inventory.item_lot',
  purchase_requisition: 'procurement.purchase_requisition',
  rfq: 'procurement.rfq',
  purchase_order: 'procurement.purchase_order',
  service_receipt: 'procurement.service_receipt',
  goods_receipt: 'procurement.goods_receipt',
  recipe_version: 'production.recipe_version',
  inquiry: 'sales.inquiry',
  estimate: 'sales.estimate',
  quotation: 'sales.quotation',
  price_agreement: 'sales.price_agreement',
  sales_order: 'sales.sales_order',
  delivery: 'sales.delivery',
  job: 'production.job',
  project: 'engineering.project',
  project_budget: 'engineering.budget',
  work_order: 'engineering.work_order',
  progress_claim: 'engineering.progress_claim',
  vendor_invoice: 'finance.vendor_invoice',
  vendor_payment: 'finance.vendor_payment',
  customer_invoice: 'finance.customer_invoice',
  customer_receipt: 'finance.customer_receipt',
  customer_return: 'sales.customer_return',
  credit_note: 'finance.credit_note',
  bank_account: 'finance.bank_account',
  bank_match: 'finance.bank_match',
  manual_journal: 'finance.manual_journal',
  fiscal_period: 'finance.fiscal_period',
  production_report: 'production.production_report',
  material_addition: 'production.material_addition',
} as const;

export type DocumentTable = keyof typeof TABLES;

/** Bagian yang sama untuk semua dokumen: nomor, penguncian versi, dan audit. */
@Injectable()
export class DocumentsService {
  constructor(
    @Inject(NumberingService) private readonly numbering: NumberingService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  /** Nomor dokumen hari ini. Tanpa BU, nomornya memakai kode organisasi: `IR-MNM-2026-0001`. */
  async nextNumber(
    tx: Tx,
    ctx: ActorContext,
    docType: DocType,
    businessUnitId?: string,
  ): Promise<string> {
    const owner = businessUnitId
      ? await tx.businessUnit.findUniqueOrThrow({ where: { id: businessUnitId } })
      : await tx.organization.findUniqueOrThrow({ where: { id: ctx.organizationId } });
    return this.numbering.next(tx, ctx, docType, owner.code, await today(tx));
  }

  /** Nomor dokumen penjualan hari ini. Quotation dan agreement memakai tipe `000`. */
  async nextSalesNumber(
    tx: Tx,
    ctx: ActorContext,
    document: SalesDocument,
    salesType = '000',
  ): Promise<string> {
    return this.numbering.nextSales(tx, ctx, document, salesType, await today(tx));
  }

  async nextJobNumber(tx: Tx, ctx: ActorContext, ioCode: string): Promise<string> {
    return this.numbering.nextJob(tx, ctx, ioCode, await today(tx));
  }

  /**
   * Mengunci header sampai transaksi selesai dan menolak perubahan dari data yang usang.
   * Baca isinya setelah ini, bukan sebelumnya.
   */
  async lock(tx: Tx, table: DocumentTable, id: string, version?: number): Promise<void> {
    const [row] = await tx.$queryRaw<{ version: number }[]>(
      sql`select version from ${constantSql(TABLES[table])} where id = ${id}::uuid for update`,
    );
    if (!row) throw documentNotFound();
    if (version !== undefined && row.version !== version) {
      throw new ConflictException({
        code: 'VERSION_CONFLICT',
        message: 'Dokumen sudah berubah sejak dibuka. Muat ulang, lalu coba lagi.',
      });
    }
  }

  record(
    tx: Tx,
    ctx: ActorContext,
    table: DocumentTable,
    change: string,
    entityId: string,
    details?: Prisma.InputJsonObject,
  ): Promise<void> {
    return this.audit.record(tx, ctx, {
      action: `${table}.${change}`,
      actorUserId: ctx.userId,
      entityType: table,
      entityId,
      ...(details && { details }),
    });
  }
}

/** Tanggal hari ini di Jakarta, `YYYY-MM-DD`. */
export async function today(tx: Tx): Promise<string> {
  const [row] = await tx.$queryRaw<{ date: string }[]>`
    select (now() at time zone 'Asia/Jakarta')::date::text as date`;
  return row!.date;
}

export function documentNotFound(): NotFoundException {
  return new NotFoundException({ code: 'DOCUMENT_NOT_FOUND', message: 'Dokumen tidak ditemukan' });
}

/** Dilempar bila status dokumen tidak mengizinkan command-nya. */
export function wrongStatus(message: string): ConflictException {
  return new ConflictException({ code: 'WRONG_STATUS', message });
}

export const EDITABLE: readonly string[] = ['DRAFT', 'REJECTED'];

/** Isi dokumen hanya bisa diubah sebelum diajukan atau setelah ditolak (REQ-4.24). */
export function assertEditable(status: string): void {
  if (!EDITABLE.includes(status)) {
    throw wrongStatus('Dokumen hanya bisa diubah atau diajukan saat draft atau setelah ditolak');
  }
}
