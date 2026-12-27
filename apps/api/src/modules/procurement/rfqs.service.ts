import { BadRequestException, ConflictException, Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { assertCanActIn, readableBusinessUnits } from '../../platform/auth/bu-access.js';
import { permissionsOf } from '../../platform/auth/roles.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import type { Tx } from '../../platform/db/db.service.js';
import {
  documentNotFound,
  DocumentsService,
  today,
  wrongStatus,
} from '../../platform/documents/documents.service.js';
import { reference, stockItem, toStockItem } from '../inventory/stock-select.js';
import type { CreatedDocumentDto } from '../inventory/transfers.dto.js';
import { lineAmount, totalOf } from '../../platform/money/amounts.js';
import { PurchaseOrdersService } from './purchase-orders.service.js';
import { RequisitionLines } from './requisition-lines.service.js';
import type {
  AwardRfqDto,
  CreateRfqDto,
  ListRfqsQuery,
  RfqDetailDto,
  RfqPageDto,
  RfqRowDto,
  RfqStatus,
  SaveQuotationDto,
} from './rfqs.dto.js';

const summary = {
  id: true,
  rfqNo: true,
  status: true,
  dueDate: true,
  version: true,
  warehouse: { select: { ...reference.select, businessUnitId: true } },
  _count: { select: { quotations: true } },
} as const satisfies Prisma.RfqSelect;

const full = {
  ...summary,
  notes: true,
  createdAt: true,
  creator: { select: { displayName: true } },
  purchaseOrder: { select: { id: true, poNo: true } },
  lines: {
    select: {
      id: true,
      requisitionLineId: true,
      qty: true,
      requisitionLine: {
        select: {
          item: stockItem,
          requisition: { select: { id: true, prNo: true, needDate: true } },
        },
      },
    },
    orderBy: { lineNo: 'asc' },
  },
  quotations: {
    select: {
      id: true,
      vendor: { select: { ...reference.select, active: true, paymentTermId: true } },
      quoteNo: true,
      validUntil: true,
      notes: true,
      lines: { select: { rfqLineId: true, unitPrice: true } },
    },
    orderBy: { id: 'asc' },
  },
} as const satisfies Prisma.RfqSelect;

type Row = Prisma.RfqGetPayload<{ select: typeof summary }>;
type Full = Prisma.RfqGetPayload<{ select: typeof full }>;

/** Permintaan penawaran. Satu vendor menang untuk semua barisnya, dan PO-nya langsung dibuat. */
@Injectable()
export class RfqsService {
  constructor(
    @Inject(DocumentsService) private readonly documents: DocumentsService,
    @Inject(RequisitionLines) private readonly requisitions: RequisitionLines,
    @Inject(PurchaseOrdersService) private readonly orders: PurchaseOrdersService,
  ) {}

  async list(tx: Tx, ctx: ActorContext, query: ListRfqsQuery): Promise<RfqPageDto> {
    const { search, status, page, pageSize } = query;
    const contains = { contains: search ?? '', mode: 'insensitive' } as const;
    const where: Prisma.RfqWhereInput = {
      warehouse: { businessUnitId: readableBusinessUnits(ctx) },
      ...(status && { status }),
      ...(search && {
        OR: [
          { rfqNo: contains },
          { quotations: { some: { vendor: { name: contains } } } },
          { lines: { some: { requisitionLine: { item: { name: contains } } } } },
        ],
      }),
    };
    const rows = await tx.rfq.findMany({
      where,
      select: summary,
      orderBy: { id: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return { items: rows.map(toRow), total: await tx.rfq.count({ where }) };
  }

  async detail(tx: Tx, ctx: ActorContext, id: string): Promise<RfqDetailDto> {
    const row = await tx.rfq.findFirst({
      where: { id, warehouse: { businessUnitId: readableBusinessUnits(ctx) } },
      select: full,
    });
    if (!row) throw documentNotFound();
    const { purchaseOrder: order } = row;
    const buys =
      permissionsOf(ctx.roles).includes('purchase-order.create') &&
      ctx.buIds.includes(row.warehouse.businessUnitId);
    return {
      ...toRow(row),
      notes: row.notes,
      createdBy: row.creator.displayName,
      createdAt: row.createdAt,
      lines: row.lines.map(({ id: lineId, qty, requisitionLine: source }) => ({
        id: lineId,
        requisition: { id: source.requisition.id, docNo: source.requisition.prNo },
        item: toStockItem(source.item),
        qty: qty.toFixed(),
      })),
      quotations: ranked(row).map(({ quotation, amount, lowest }) => ({
        id: quotation.id,
        vendor: {
          id: quotation.vendor.id,
          code: quotation.vendor.code,
          name: quotation.vendor.name,
        },
        quoteNo: quotation.quoteNo,
        validUntil: quotation.validUntil?.toISOString().slice(0, 10) ?? null,
        notes: quotation.notes,
        prices: quotation.lines.map(({ rfqLineId, unitPrice }) => ({
          rfqLineId,
          unitPrice: unitPrice.toFixed(),
        })),
        amount: amount.toFixed(),
        lowest,
      })),
      order: order && { id: order.id, docNo: order.poNo },
      commands:
        buys && row.status === 'OPEN'
          ? ['quote', ...(row.quotations.length > 0 ? (['award'] as const) : []), 'cancel']
          : [],
    };
  }

  async create(
    tx: Tx,
    ctx: ActorContext,
    { lines, dueDate, notes }: CreateRfqDto,
  ): Promise<CreatedDocumentDto> {
    const source = await this.requisitions.lock(
      tx,
      ctx,
      lines.map((line) => line.requisitionLineId),
    );
    this.requisitions.assertAvailable(source.lines, lines);
    const { id: warehouseId, businessUnitId } = source.warehouse;
    const rfqNo = await this.documents.nextNumber(tx, ctx, 'RFQ', businessUnitId);
    const { organizationId } = ctx;
    const { id } = await tx.rfq.create({
      data: {
        organizationId,
        rfqNo,
        warehouseId,
        dueDate: new Date(dueDate),
        notes: notes ?? null,
        createdBy: ctx.userId,
      },
      select: { id: true },
    });
    await tx.rfqLine.createMany({
      data: lines.map((line, index) => ({
        ...line,
        organizationId,
        rfqId: id,
        lineNo: index + 1,
      })),
    });
    await this.documents.record(tx, ctx, 'rfq', 'created', id, { rfqNo });
    return { id, docNo: rfqNo };
  }

  /** Menambah penawaran, atau menggantinya bila vendor ini sudah pernah menawar. */
  async quote(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    { version, vendorId, prices, ...input }: SaveQuotationDto,
  ): Promise<void> {
    const rfq = await this.lockOpen(tx, ctx, id, version);
    const vendor = await tx.vendor.findUnique({ where: { id: vendorId } });
    if (!vendor?.active) throw invalid('VENDOR_UNKNOWN', 'Vendor tidak dikenal atau nonaktif');
    const priced = new Set(prices.map((price) => price.rfqLineId));
    if (prices.length !== rfq.lines.length || !rfq.lines.every((line) => priced.has(line.id))) {
      throw invalid('PRICES_INCOMPLETE', 'Setiap baris RFQ harus punya satu harga');
    }
    totalOf(
      rfq.lines.map((line) =>
        lineAmount(line.qty, prices.find((price) => price.rfqLineId === line.id)!.unitPrice),
      ),
    );
    const { organizationId } = ctx;
    const data = {
      quoteNo: input.quoteNo ?? null,
      validUntil: input.validUntil ? new Date(input.validUntil) : null,
      notes: input.notes ?? null,
    };
    const quotation = await tx.vendorQuotation.upsert({
      where: { organizationId_rfqId_vendorId: { organizationId, rfqId: id, vendorId } },
      create: { ...data, organizationId, rfqId: id, vendorId },
      update: { ...data, version: { increment: 1 } },
      select: { id: true },
    });
    await tx.vendorQuotationLine.deleteMany({ where: { quotationId: quotation.id } });
    await tx.vendorQuotationLine.createMany({
      data: prices.map((price) => ({ ...price, organizationId, quotationId: quotation.id })),
    });
    await tx.rfq.update({ where: { id }, data: { version: { increment: 1 } } });
    // Harga lama tetap bisa ditelusuri dari audit.
    await this.documents.record(tx, ctx, 'rfq', 'quoted', id, {
      vendor: vendor.code,
      prices: prices.map(({ rfqLineId, unitPrice }) => ({ rfqLineId, unitPrice })),
    });
  }

  async award(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    { version, quotationId, reason }: AwardRfqDto,
  ): Promise<void> {
    const rfq = await this.lockOpen(tx, ctx, id, version);
    const chosen = ranked(rfq).find(({ quotation }) => quotation.id === quotationId);
    if (!chosen) throw invalid('QUOTATION_UNKNOWN', 'Penawaran ini bukan bagian dari RFQ');
    const { quotation, lowest } = chosen;
    if (!lowest && !reason) {
      throw invalid(
        'VENDOR_REASON_REQUIRED',
        'Vendor ini bukan yang termurah. Isi alasan memilihnya.',
      );
    }
    if (quotation.validUntil && quotation.validUntil < new Date(await today(tx))) {
      throw new ConflictException({
        code: 'QUOTATION_EXPIRED',
        message: 'Masa berlaku penawaran ini sudah lewat. Perbarui penawarannya dulu.',
      });
    }
    const paymentTermId = quotation.vendor.paymentTermId;
    if (!paymentTermId) {
      throw new ConflictException({
        code: 'PAYMENT_TERM_MISSING',
        message: 'Vendor ini belum punya termin pembayaran. Hubungi Master Data.',
      });
    }
    const needDates = rfq.lines.map((line) => line.requisitionLine.requisition.needDate);
    await tx.rfq.update({
      where: { id },
      data: { status: 'AWARDED', version: { increment: 1 } },
    });
    const { docNo } = await this.orders.create(
      tx,
      ctx,
      {
        vendorId: quotation.vendor.id,
        paymentTermId,
        expectedDate: new Date(Math.min(...needDates.map(Number))).toISOString().slice(0, 10),
        vendorReason: reason ?? null,
        notes: null,
        lines: rfq.lines.map((line) => ({
          requisitionLineId: line.requisitionLineId,
          qty: line.qty.toFixed(),
          unitPrice: priceOf(quotation, line.id).toFixed(),
        })),
      },
      id,
    );
    await this.documents.record(tx, ctx, 'rfq', 'awarded', id, {
      vendor: quotation.vendor.code,
      poNo: docNo,
    });
  }

  async cancel(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<void> {
    await this.lockOpen(tx, ctx, id, version);
    await tx.rfq.update({
      where: { id },
      data: { status: 'CANCELLED', version: { increment: 1 } },
    });
    await this.documents.record(tx, ctx, 'rfq', 'cancelled', id);
  }

  private async lockOpen(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<Full> {
    await this.documents.lock(tx, 'rfq', id, version);
    const rfq = await tx.rfq.findUniqueOrThrow({ where: { id }, select: full });
    assertCanActIn(ctx, rfq.warehouse.businessUnitId);
    if (rfq.status !== 'OPEN') throw wrongStatus('RFQ ini sudah selesai atau dibatalkan');
    return rfq;
  }
}

type Quotation = Full['quotations'][number];

const priceOf = (quotation: Quotation, rfqLineId: string) =>
  quotation.lines.find((line) => line.rfqLineId === rfqLineId)!.unitPrice;

/** Penawaran dari yang termurah. Yang nilainya sama-sama terendah semuanya ditandai. */
function ranked({ lines, quotations }: Full) {
  const priced = quotations
    .map((quotation) => ({
      quotation,
      amount: totalOf(lines.map((line) => lineAmount(line.qty, priceOf(quotation, line.id)))),
    }))
    .sort((a, b) => a.amount.comparedTo(b.amount));
  return priced.map((row) => ({ ...row, lowest: row.amount.equals(priced[0]!.amount) }));
}

function toRow(row: Row): RfqRowDto {
  const { id, code, name } = row.warehouse;
  return {
    id: row.id,
    rfqNo: row.rfqNo,
    status: row.status as RfqStatus,
    warehouse: { id, code, name },
    dueDate: row.dueDate.toISOString().slice(0, 10),
    quotationCount: row._count.quotations,
    version: row.version,
  };
}

const invalid = (code: string, message: string) => new BadRequestException({ code, message });
