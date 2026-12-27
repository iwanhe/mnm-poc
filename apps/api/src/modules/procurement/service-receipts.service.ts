import { randomUUIDv7 } from 'node:crypto';
import { BadRequestException, ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { effectiveRoles, ROLES } from '../../platform/auth/roles.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import type { Tx } from '../../platform/db/db.service.js';
import { Decimal } from '../../platform/db/sql.js';
import {
  documentNotFound,
  DocumentsService,
  today,
  wrongStatus,
} from '../../platform/documents/documents.service.js';
import { lineAmount } from '../../platform/money/amounts.js';
import { BudgetControl } from '../engineering/budget-control.service.js';
import { wbsLink } from '../engineering/wbs-link.dto.js';
import type { PostingPurpose } from '../finance/finance.dto.js';
import { JournalService } from '../finance/journal.service.js';
import { PostingRules } from '../finance/posting-rules.service.js';
import type { CreatedDocumentDto } from '../inventory/transfers.dto.js';
import { assertWithinTolerance } from './goods-receipts.service.js';
import { PurchaseOrdersService } from './purchase-orders.service.js';
import type { CreateServiceReceiptDto } from './service-receipts.dto.js';
import { assertNotBilled } from './receipt-billing.js';

/** Sampai Job ditutup, tagihan jasa vendor masih bisa menyusul. */
const CHARGEABLE: readonly string[] = ['APPROVED', 'IN_PROGRESS', 'COMPLETED'];

/** Jasa vendor yang selesai langsung menjadi biaya Job atau proyek, tanpa lewat stok (REQ-18.8). */
@Injectable()
export class ServiceReceiptsService {
  constructor(
    @Inject(BudgetControl) private readonly budgets: BudgetControl,
    @Inject(DocumentsService) private readonly documents: DocumentsService,
    @Inject(JournalService) private readonly journals: JournalService,
    @Inject(PostingRules) private readonly rules: PostingRules,
    @Inject(PurchaseOrdersService) private readonly orders: PurchaseOrdersService,
  ) {}

  async create(
    tx: Tx,
    ctx: ActorContext,
    { orderId, version, orderLineId, receiptDate, reference, qty }: CreateServiceReceiptDto,
  ): Promise<CreatedDocumentDto> {
    const order = await this.orders.lockForReceipt(tx, ctx, orderId, version);
    if (order.status !== 'APPROVED') {
      throw wrongStatus('Jasa hanya bisa diterima untuk PO yang disetujui dan belum lengkap');
    }
    const line = order.lines.find(({ id }) => id === orderLineId);
    if (!line) throw invalid('LINE_UNKNOWN', 'Baris ini bukan bagian dari PO');
    const { item, requisition } = line.requisitionLine;
    if (item.stockable || !(requisition.jobId ?? requisition.wbsId)) {
      throw invalid('NOT_SERVICE', 'Barang stok diterima gudang lewat penerimaan barang');
    }
    if (receiptDate > (await today(tx))) {
      throw invalid('DATE_IN_FUTURE', 'Tanggal selesai tidak boleh lebih dari hari ini');
    }
    await assertWithinTolerance(tx, order, [{ orderLineId, qty }]);
    const receiptNo = await this.documents.nextNumber(
      tx,
      ctx,
      'SR',
      order.warehouse.businessUnitId,
    );
    const id = randomUUIDv7();
    await this.budgets.guard(tx, [requisition.wbsId], async () => {
      const target = await this.targetOf(tx, ctx, requisition);
      const { businessUnitId } = order.warehouse;
      const { itemCategoryId } = await tx.item.findUniqueOrThrow({ where: { id: item.id } });
      const amount = lineAmount(new Decimal(qty), line.unitPrice).toFixed(2);
      const accountFor = (purpose: PostingPurpose) =>
        this.rules.accountFor(tx, { purpose, businessUnitId, itemCategoryId });
      const journal = await this.journals.post(tx, ctx, {
        journalDate: receiptDate,
        businessUnitId,
        description: `Jasa ${receiptNo}, ${order.poNo}, ${target.label}`,
        source: { type: 'SERVICE_RECEIPT', id },
        lines: [
          {
            accountId: await accountFor(target.wbsId ? 'PROJECT_COST' : 'WIP'),
            businessUnitId,
            jobId: target.jobId,
            ...(target.wbsId && { wbsId: target.wbsId, projectCostType: 'SUBCON' }),
            debit: amount,
            credit: '0',
          },
          { accountId: await accountFor('RECEIPT'), businessUnitId, debit: '0', credit: amount },
        ],
      });
      await tx.serviceReceipt.create({
        data: {
          id,
          organizationId: ctx.organizationId,
          receiptNo,
          orderLineId,
          jobId: target.jobId,
          wbsId: target.wbsId,
          receiptDate: new Date(receiptDate),
          reference,
          qty,
          amount,
          journalId: journal.id,
          createdBy: ctx.userId,
        },
      });
      await this.touchJob(tx, target.jobId);
      await this.orders.changeReceived(tx, ctx, order, [{ orderLineId, qty: new Decimal(qty) }]);
    });
    await this.documents.record(tx, ctx, 'service_receipt', 'created', id, { receiptNo });
    return { id, docNo: receiptNo };
  }

  async cancel(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    version: number,
    reason: string,
  ): Promise<void> {
    const found = await tx.serviceReceipt.findUnique({
      where: { id },
      select: { orderLine: { select: { orderId: true } } },
    });
    if (!found) throw documentNotFound();
    // PO-nya terkunci lebih dulu, jadi statusnya dibaca setelah itu.
    const order = await this.orders.lockForReceipt(tx, ctx, found.orderLine.orderId, version);
    const receipt = await tx.serviceReceipt.findUniqueOrThrow({ where: { id } });
    if (receipt.status !== 'POSTED') throw wrongStatus('Penerimaan jasa ini sudah dibatalkan');
    await assertNotBilled(tx, id, receipt.qty);
    await this.targetOf(tx, ctx, receipt);
    await this.journals.reverse(tx, ctx, receipt.journalId, {
      journalDate: await today(tx),
      description: `Pembatalan ${receipt.receiptNo}: ${reason}`,
    });
    await tx.serviceReceipt.update({
      where: { id },
      data: { status: 'CANCELLED', version: { increment: 1 } },
    });
    await this.touchJob(tx, receipt.jobId);
    await this.orders.changeReceived(tx, ctx, order, [
      { orderLineId: receipt.orderLineId, qty: receipt.qty.negated() },
    ]);
    await this.documents.record(tx, ctx, 'service_receipt', 'cancelled', id, { reason });
  }

  /** Job atau pekerjaan proyek yang menanggung jasanya. Masing-masing punya manajernya sendiri. */
  private async targetOf(
    tx: Tx,
    ctx: ActorContext,
    { jobId, wbsId }: { jobId: string | null; wbsId: string | null },
  ): Promise<{ jobId: string | null; wbsId: string | null; label: string }> {
    const role = wbsId ? 'PROJECT_MANAGER' : 'PRODUCTION_MANAGER';
    if (!effectiveRoles(ctx.roles).includes(role)) {
      throw new ForbiddenException({
        code: 'NOT_RESPONSIBLE',
        message: `Jasa ini hanya bisa dinyatakan selesai oleh ${ROLES[role].name}`,
      });
    }
    if (jobId) {
      const { jobNo } = await this.lockJob(tx, jobId);
      return { jobId, wbsId: null, label: `Job ${jobNo}` };
    }
    const wbs = await tx.wbs.findUniqueOrThrow({ where: { id: wbsId! }, ...wbsLink });
    return { jobId: null, wbsId, label: `${wbs.project.projectNo} ${wbs.code}` };
  }

  private async touchJob(tx: Tx, id: string | null): Promise<void> {
    if (!id) return;
    const { status } = await tx.job.findUniqueOrThrow({ where: { id } });
    await tx.job.update({
      where: { id },
      data: {
        ...(status === 'APPROVED' && { status: 'IN_PROGRESS' }),
        version: { increment: 1 },
      },
    });
  }

  private async lockJob(tx: Tx, id: string) {
    await this.documents.lock(tx, 'job', id);
    const job = await tx.job.findUniqueOrThrow({
      where: { id },
      select: { id: true, jobNo: true, status: true },
    });
    if (!CHARGEABLE.includes(job.status)) {
      throw wrongStatus(`Job ${job.jobNo} sudah ditutup atau dibatalkan`);
    }
    return job;
  }
}

const invalid = (code: string, message: string) => new BadRequestException({ code, message });
