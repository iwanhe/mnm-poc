import { BadRequestException, Inject, Injectable } from '@nestjs/common';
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
import { JournalService } from '../finance/journal.service.js';
import { PostingRules } from '../finance/posting-rules.service.js';
import type { CreatedDocumentDto } from '../inventory/transfers.dto.js';
import { assertWithinTolerance } from './goods-receipts.service.js';
import { PurchaseOrdersService } from './purchase-orders.service.js';
import type { CreateServiceReceiptDto } from './service-receipts.dto.js';

/** Sampai Job ditutup, tagihan jasa vendor masih bisa menyusul. */
const CHARGEABLE: readonly string[] = ['APPROVED', 'IN_PROGRESS', 'COMPLETED'];

/** Jasa vendor yang selesai langsung menjadi biaya Job, tanpa lewat stok (REQ-18.8). */
@Injectable()
export class ServiceReceiptsService {
  constructor(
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
    if (item.stockable || !requisition.jobId) {
      throw invalid('NOT_SERVICE', 'Barang stok diterima gudang lewat penerimaan barang');
    }
    if (receiptDate > (await today(tx))) {
      throw invalid('DATE_IN_FUTURE', 'Tanggal selesai tidak boleh lebih dari hari ini');
    }
    await assertWithinTolerance(tx, order, [{ orderLineId, qty }]);
    const job = await this.lockJob(tx, requisition.jobId);

    const { businessUnitId } = order.warehouse;
    const { itemCategoryId } = await tx.item.findUniqueOrThrow({ where: { id: item.id } });
    const amount = lineAmount(new Decimal(qty), line.unitPrice).toFixed(2);
    const receiptNo = await this.documents.nextNumber(tx, ctx, 'SR', businessUnitId);
    const id = crypto.randomUUID();
    const journal = await this.journals.post(tx, ctx, {
      journalDate: receiptDate,
      businessUnitId,
      description: `Jasa ${receiptNo}, ${order.poNo}, Job ${job.jobNo}`,
      source: { type: 'SERVICE_RECEIPT', id },
      lines: [
        {
          accountId: await this.rules.accountFor(tx, { purpose: 'WIP', businessUnitId }),
          businessUnitId,
          jobId: job.id,
          debit: amount,
          credit: '0',
        },
        {
          accountId: await this.rules.accountFor(tx, {
            purpose: 'RECEIPT',
            businessUnitId,
            itemCategoryId,
          }),
          businessUnitId,
          jobId: job.id,
          debit: '0',
          credit: amount,
        },
      ],
    });
    await tx.serviceReceipt.create({
      data: {
        id,
        organizationId: ctx.organizationId,
        receiptNo,
        orderLineId,
        jobId: job.id,
        receiptDate: new Date(receiptDate),
        reference,
        qty,
        amount,
        journalId: journal.id,
        createdBy: ctx.userId,
      },
    });
    await tx.job.update({
      where: { id: job.id },
      data: {
        ...(job.status === 'APPROVED' && { status: 'IN_PROGRESS' }),
        version: { increment: 1 },
      },
    });
    await this.orders.changeReceived(tx, ctx, order, [{ orderLineId, qty: new Decimal(qty) }]);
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
    await this.lockJob(tx, receipt.jobId);
    await this.journals.reverse(tx, ctx, receipt.journalId, {
      journalDate: await today(tx),
      description: `Pembatalan ${receipt.receiptNo}: ${reason}`,
    });
    await tx.serviceReceipt.update({
      where: { id },
      data: { status: 'CANCELLED', version: { increment: 1 } },
    });
    await tx.job.update({
      where: { id: receipt.jobId },
      data: { version: { increment: 1 } },
    });
    await this.orders.changeReceived(tx, ctx, order, [
      { orderLineId: receipt.orderLineId, qty: receipt.qty.negated() },
    ]);
    await this.documents.record(tx, ctx, 'service_receipt', 'cancelled', id, { reason });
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
