import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  type OnModuleInit,
} from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { ApprovalService } from '../../platform/approval/approval.service.js';
import { assertCanActIn, readableBusinessUnits } from '../../platform/auth/bu-access.js';
import { permissionsOf } from '../../platform/auth/roles.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import type { Tx } from '../../platform/db/db.service.js';
import { Decimal } from '../../platform/db/sql.js';
import {
  documentNotFound,
  DocumentsService,
  wrongStatus,
} from '../../platform/documents/documents.service.js';
import { lineAmount, totalOf } from '../../platform/money/amounts.js';
import { reference } from '../inventory/stock-select.js';
import type { CreatedDocumentDto } from '../inventory/transfers.dto.js';
import { MasterRecords } from '../master-data/master-records.service.js';
import type { DeliveryStatus } from './deliveries.dto.js';
import { acceptedQty, hasOpen } from './deliveries.service.js';
import { assertNotClosing, isClosing } from './order-closing.js';
import { unitOf } from './inquiries.service.js';
import { orderedQty, PriceAgreementsService } from './price-agreements.service.js';
import type {
  CreateSalesOrderDto,
  ListSalesOrdersQuery,
  PriceSource,
  SalesOrderCommand,
  SalesOrderContentDto,
  SalesOrderDetailDto,
  SalesOrderLineInput,
  SalesOrderPageDto,
  SalesOrderRowDto,
  SalesOrderStatus,
} from './sales-orders.dto.js';
import type { SalesType } from './sales-types.js';

type Amount = InstanceType<typeof Decimal>;

const summary = {
  id: true,
  orderNo: true,
  status: true,
  salesType: true,
  businessUnitId: true,
  customer: reference,
  customerPo: true,
  version: true,
  lines: { select: { qty: true, unitPrice: true, dueDate: true } },
} as const satisfies Prisma.SalesOrderSelect;

const full = {
  ...summary,
  customerId: true,
  businessUnit: reference,
  paymentTerm: reference,
  notes: true,
  closeReason: true,
  createdAt: true,
  creator: { select: { displayName: true } },
  quotation: { select: { id: true, quotationNo: true } },
  agreement: { select: { id: true, docNo: true } },
  deliveries: { select: { id: true, deliveryNo: true, status: true }, orderBy: { id: 'asc' } },
  lines: {
    select: {
      id: true,
      item: reference,
      description: true,
      uom: { select: { code: true } },
      qty: true,
      unitPrice: true,
      dueDate: true,
      overPct: true,
      underPct: true,
      quotationLineId: true,
      agreementLineId: true,
      itemId: true,
      jobs: {
        select: { id: true, jobNo: true, status: true, qty: true },
        orderBy: { id: 'asc' },
      },
    },
    orderBy: { lineNo: 'asc' },
  },
} as const satisfies Prisma.SalesOrderSelect;

type Row = Prisma.SalesOrderGetPayload<{ select: typeof summary }>;
type Full = Prisma.SalesOrderGetPayload<{ select: typeof full }>;

/** Asal harga SO: satu quotation, satu agreement, atau price list untuk satu customer. */
type Origin =
  | { source: 'QUOTATION'; id: string }
  | { source: 'AGREEMENT'; id: string }
  | { source: 'PRICE_LIST'; salesType: SalesType; customerId: string };

interface PricedLine {
  id: string;
  itemId: string | null;
  description: string;
  uomId: string;
  unitPrice: Amount;
  /** Sisa yang boleh dipesan. Null: tidak dibatasi. */
  available: Amount | null;
}

/** Harga SO selalu diambil dari sumber yang disetujui, tidak pernah diketik (REQ-17.11). */
@Injectable()
export class SalesOrdersService implements OnModuleInit {
  constructor(
    @Inject(ApprovalService) private readonly approvals: ApprovalService,
    @Inject(DocumentsService) private readonly documents: DocumentsService,
    @Inject(PriceAgreementsService) private readonly prices: PriceAgreementsService,
    @Inject(MasterRecords) private readonly records: MasterRecords,
  ) {}

  onModuleInit(): void {
    const reopen = async (tx: Tx, id: string) => {
      await tx.salesOrder.update({
        where: { id },
        data: { closeReason: null, version: { increment: 1 } },
      });
    };
    this.approvals.register('CS', {
      onApproved: (tx, ctx, { docId }) => this.closeShort(tx, ctx, docId),
      onRejected: (tx, _, { docId }) => reopen(tx, docId),
      onWithdrawn: (tx, _, { docId }) => reopen(tx, docId),
    });
  }

  async list(tx: Tx, ctx: ActorContext, query: ListSalesOrdersQuery): Promise<SalesOrderPageDto> {
    const { search, status, page, pageSize } = query;
    const contains = { contains: search ?? '', mode: 'insensitive' } as const;
    const where: Prisma.SalesOrderWhereInput = {
      businessUnitId: readableBusinessUnits(ctx),
      ...(status && { status }),
      ...(search && {
        OR: [
          { orderNo: contains },
          { customerPo: contains },
          { customer: { name: contains } },
          { lines: { some: { description: contains } } },
        ],
      }),
    };
    const rows = await tx.salesOrder.findMany({
      where,
      select: summary,
      orderBy: { id: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return {
      items: rows.map((row) => toRow(ctx, row)),
      total: await tx.salesOrder.count({ where }),
    };
  }

  async detail(tx: Tx, ctx: ActorContext, id: string): Promise<SalesOrderDetailDto> {
    const row = await tx.salesOrder.findFirst({
      where: { id, businessUnitId: readableBusinessUnits(ctx) },
      select: full,
    });
    if (!row) throw documentNotFound();
    const priced = seesPrices(ctx);
    const permissions = permissionsOf(ctx.roles);
    // Selama menunggu Direktur, tidak ada kiriman atau Job baru.
    const waiting = isClosing(row);
    const running =
      row.status === 'CONFIRMED' && !waiting && ctx.buIds.includes(row.businessUnitId);
    const accepted = await acceptedQty(tx, id);
    const decidableStepId = await this.approvals.decidableStepOf(tx, ctx, id);
    const sells =
      permissions.includes('sales-order.create') && ctx.buIds.includes(row.businessUnitId);
    const settled = !row.deliveries.some(({ status }) => OPEN_DELIVERY.includes(status));
    return {
      ...toRow(ctx, row),
      businessUnit: row.businessUnit,
      paymentTerm: row.paymentTerm,
      source: originOf(row).source,
      sourceDocument: row.quotation
        ? { id: row.quotation.id, docNo: row.quotation.quotationNo }
        : row.agreement,
      notes: row.notes,
      closeReason: row.closeReason,
      createdBy: row.creator.displayName,
      createdAt: row.createdAt,
      lines: row.lines.map((line) => ({
        id: line.id,
        priceLineId: (line.quotationLineId ?? line.agreementLineId)!,
        item: line.item,
        description: line.description,
        qty: line.qty.toFixed(),
        uom: line.uom.code,
        dueDate: line.dueDate.toISOString().slice(0, 10),
        overPct: line.overPct.toFixed(),
        underPct: line.underPct.toFixed(),
        unitPrice: priced ? line.unitPrice.toFixed() : null,
        amount: priced ? lineAmount(line.qty, line.unitPrice).toFixed() : null,
        qtyDelivered: (accepted.get(line.id) ?? new Decimal(0)).toFixed(),
        jobs: line.jobs.map(({ jobNo, qty, ...job }) => ({
          ...job,
          docNo: jobNo,
          qty: qty.toFixed(),
        })),
      })),
      deliveries: row.deliveries.map(({ deliveryNo, status, ...delivery }) => ({
        ...delivery,
        docNo: deliveryNo,
        status: status as DeliveryStatus,
      })),
      commands: [
        ...commandsFor(ctx, row),
        ...(running && sells && settled
          ? shortLine(row, accepted)
            ? untouched(row) || unfinishedJob(row)
              ? []
              : (['closeShort'] as const)
            : (['close'] as const)
          : []),
        ...(waiting && sells && !decidableStepId ? (['withdrawClose'] as const) : []),
        ...(running && permissions.includes('job.create') ? (['job'] as const) : []),
        ...(running && permissions.includes('delivery.create') ? (['deliver'] as const) : []),
      ],
      decidableStepId,
      approvals: await this.approvals.history(tx, 'CS', id),
    };
  }

  async create(
    tx: Tx,
    ctx: ActorContext,
    { source, sourceId, salesType, customerId, ...content }: CreateSalesOrderDto,
  ): Promise<CreatedDocumentDto> {
    const origin = requestedOrigin(source, sourceId, salesType, customerId);
    const { header, lines } = await this.resolve(tx, ctx, origin, content);
    const orderNo = await this.documents.nextSalesNumber(tx, ctx, 'ORDER', header.salesType);
    const { organizationId } = ctx;
    const { id } = await tx.salesOrder.create({
      data: {
        ...header,
        organizationId,
        orderNo,
        quotationId: origin.source === 'QUOTATION' ? origin.id : null,
        agreementId: origin.source === 'AGREEMENT' ? origin.id : null,
        createdBy: ctx.userId,
      },
      select: { id: true },
    });
    await tx.salesOrderLine.createMany({
      data: lines.map((line) => ({ ...line, organizationId, orderId: id })),
    });
    await this.documents.record(tx, ctx, 'sales_order', 'created', id, { orderNo });
    return { id, docNo: orderNo };
  }

  async update(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    version: number,
    content: SalesOrderContentDto,
  ): Promise<void> {
    const row = await this.lockDraft(tx, ctx, id, version);
    const { header, lines } = await this.resolve(tx, ctx, originOf(row), content, id);
    await tx.salesOrderLine.deleteMany({ where: { orderId: id } });
    await tx.salesOrderLine.createMany({
      data: lines.map((line) => ({ ...line, organizationId: ctx.organizationId, orderId: id })),
    });
    await tx.salesOrder.update({
      where: { id },
      data: { ...header, version: { increment: 1 } },
    });
    await this.documents.record(tx, ctx, 'sales_order', 'updated', id);
  }

  /** Memeriksa ulang harganya, karena price list atau agreement bisa berakhir selama draft. */
  async confirm(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<void> {
    const row = await this.lockDraft(tx, ctx, id, version);
    const { lines } = await this.resolve(
      tx,
      ctx,
      originOf(row),
      {
        customerPo: row.customerPo,
        paymentTermId: row.quotation || row.agreement ? null : row.paymentTerm.id,
        notes: row.notes,
        lines: row.lines.map((line) => ({
          priceLineId: (line.quotationLineId ?? line.agreementLineId)!,
          qty: line.qty.toFixed(),
          dueDate: line.dueDate.toISOString().slice(0, 10),
          overPct: line.overPct.toFixed(),
          underPct: line.underPct.toFixed(),
        })),
      },
      id,
    );
    if (lines.some((line, index) => !line.unitPrice.equals(row.lines[index]!.unitPrice))) {
      throw priceChanged();
    }
    await tx.salesOrder.update({
      where: { id },
      data: { status: 'CONFIRMED', version: { increment: 1 } },
    });
    await this.documents.record(tx, ctx, 'sales_order', 'confirmed', id);
  }

  async cancel(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    version: number,
    reason: string,
  ): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    if (!CANCELLABLE.includes(row.status)) throw wrongStatus('Sales Order ini sudah selesai');
    const job = await tx.job.findFirst({
      where: { salesOrderLine: { orderId: id }, status: { not: 'CANCELLED' } },
      select: { jobNo: true },
    });
    if (job) throw wrongStatus(`Batalkan dulu Job ${job.jobNo} dari Sales Order ini`);
    const delivery = await tx.delivery.findFirst({
      where: { orderId: id, status: { not: 'CANCELLED' } },
      select: { deliveryNo: true },
    });
    if (delivery) {
      throw wrongStatus(`Sales Order ini sudah punya surat jalan ${delivery.deliveryNo}`);
    }
    await tx.salesOrder.update({
      where: { id },
      data: { status: 'CANCELLED', version: { increment: 1 } },
    });
    await this.documents.record(tx, ctx, 'sales_order', 'cancelled', id, { reason });
  }

  /** Menutup sisa yang masih di dalam toleransi kirim kurang (K-06). */
  async close(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    if (row.status !== 'CONFIRMED')
      throw wrongStatus('Hanya Sales Order berjalan yang bisa ditutup');
    if (await hasOpen(tx, id)) throw wrongStatus('Masih ada surat jalan yang belum selesai');
    const accepted = await acceptedQty(tx, id);
    const short = shortLine(row, accepted);
    if (short) {
      throw new ConflictException({
        code: 'DELIVERY_SHORT',
        message: `Kiriman ${short.description} masih kurang dari toleransinya`,
      });
    }
    await tx.salesOrder.update({
      where: { id },
      data: { status: 'CLOSED', version: { increment: 1 } },
    });
    await this.documents.record(tx, ctx, 'sales_order', 'closed', id);
  }

  /**
   * Kiriman yang kurang dari toleransinya hanya ditutup dengan persetujuan Direktur. Sisanya tidak
   * kembali ke quotation atau agreement asalnya.
   */
  async requestClose(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    version: number,
    reason: string,
  ): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    assertNotClosing(row);
    await this.assertSettled(tx, row);
    if (untouched(row)) {
      throw wrongStatus(
        'Belum ada yang diproduksi atau dikirim, jadi Sales Order ini cukup dibatalkan',
      );
    }
    const accepted = await acceptedQty(tx, id);
    if (!shortLine(row, accepted)) {
      throw wrongStatus('Kirimannya masih di dalam toleransi, jadi bisa langsung ditutup');
    }
    const left = row.lines.map(({ id: lineId, qty, unitPrice }) =>
      lineAmount(Decimal.max(qty.minus(accepted.get(lineId) ?? 0), 0), unitPrice),
    );
    await this.approvals.submit(tx, ctx, {
      docType: 'CS',
      docId: id,
      docNo: row.orderNo,
      title: `Tutup SO ${row.customer.name} yang kirimannya kurang: ${reason}`.slice(0, 200),
      // Nilai yang batal dikirim.
      amount: totalOf(left).toFixed(),
      businessUnitId: row.businessUnitId,
      steps: [{ role: 'DIRECTOR' }],
    });
    await tx.salesOrder.update({
      where: { id },
      data: { closeReason: reason, version: { increment: 1 } },
    });
  }

  withdrawClose(tx: Tx, ctx: ActorContext, id: string): Promise<void> {
    return this.approvals.withdraw(tx, ctx, 'CS', id);
  }

  private async closeShort(tx: Tx, ctx: ActorContext, id: string): Promise<void> {
    await this.documents.lock(tx, 'sales_order', id);
    const row = await tx.salesOrder.findUniqueOrThrow({ where: { id }, select: full });
    // Job yang sudah selesai bisa saja dilanjutkan lagi selama menunggu keputusan.
    await this.assertSettled(tx, row);
    await tx.salesOrder.update({
      where: { id },
      data: { status: 'CLOSED', version: { increment: 1 } },
    });
    await this.documents.record(tx, ctx, 'sales_order', 'closed', id, {
      reason: row.closeReason,
    });
  }

  /** Tidak ada barang yang masih dikirim atau diproduksi untuk SO ini. */
  private async assertSettled(tx: Tx, row: Full): Promise<void> {
    if (row.status !== 'CONFIRMED') {
      throw wrongStatus('Hanya Sales Order berjalan yang bisa ditutup');
    }
    if (await hasOpen(tx, row.id)) throw wrongStatus('Masih ada surat jalan yang belum selesai');
    const job = unfinishedJob(row);
    if (job) throw wrongStatus(`Selesaikan atau batalkan dulu Job ${job.jobNo}`);
  }

  private async lock(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<Full> {
    await this.documents.lock(tx, 'sales_order', id, version);
    const row = await tx.salesOrder.findUniqueOrThrow({ where: { id }, select: full });
    assertCanActIn(ctx, row.businessUnitId);
    return row;
  }

  private async lockDraft(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<Full> {
    const row = await this.lock(tx, ctx, id, version);
    if (row.status !== 'DRAFT') throw wrongStatus('Sales Order ini sudah dikonfirmasi');
    return row;
  }

  private async resolve(
    tx: Tx,
    ctx: ActorContext,
    origin: Origin,
    { customerPo, paymentTermId, notes, lines }: SalesOrderContentDto,
    exceptOrderId?: string,
  ) {
    const { terms, priced } = await this.pricesOf(tx, ctx, origin, paymentTermId, exceptOrderId);
    await this.records.requireActive(tx, 'customer', terms.customerId);
    const wanted = new Map<string, Amount>();
    for (const { priceLineId, qty } of lines) {
      wanted.set(priceLineId, new Decimal(qty).plus(wanted.get(priceLineId) ?? 0));
    }
    for (const [id, qty] of wanted) {
      const price = priced.get(id);
      if (!price) {
        if (origin.source === 'PRICE_LIST') throw priceChanged();
        throw invalid('PRICE_UNKNOWN', 'Ada baris yang bukan bagian dari sumber harganya');
      }
      if (price.available && qty.greaterThan(price.available)) {
        throw new ConflictException({
          code: 'ORDER_EXCEEDS',
          message: `Qty ${price.description} melebihi sisa ${price.available.toFixed()}`,
        });
      }
    }
    totalOf(lines.map((line) => lineAmount(line.qty, priced.get(line.priceLineId)!.unitPrice)));
    return {
      header: { ...terms, customerPo, notes: notes ?? null },
      lines: lines.map((line, index) =>
        toLine(origin.source, priced.get(line.priceLineId)!, line, index),
      ),
    };
  }

  private async pricesOf(
    tx: Tx,
    ctx: ActorContext,
    origin: Origin,
    paymentTermId: string | null,
    exceptOrderId?: string,
  ) {
    if (origin.source === 'PRICE_LIST') {
      const { salesType, customerId } = origin;
      if (!paymentTermId) throw invalid('PAYMENT_TERM_REQUIRED', 'Pilih termin pembayaran');
      await this.records.requireActive(tx, 'payment_term', paymentTermId);
      const current = await this.prices.current(tx, ctx, { salesType, customerId });
      const items = await tx.item.findMany({
        where: { id: { in: current.map(({ item }) => item.id) } },
        select: { id: true, uomId: true },
      });
      const { id: businessUnitId } = await unitOf(tx, salesType);
      return {
        terms: { salesType, customerId, businessUnitId, paymentTermId },
        priced: new Map<string, PricedLine>(
          current.map(({ priceLineId, item, unitPrice }) => [
            priceLineId,
            {
              id: priceLineId,
              itemId: item.id,
              description: item.name,
              uomId: items.find(({ id }) => id === item.id)!.uomId,
              unitPrice: new Decimal(unitPrice),
              available: null,
            },
          ]),
        ),
      };
    }
    // Termin dan customer ikut sumbernya, supaya tidak berbeda dari yang disetujui.
    return origin.source === 'QUOTATION'
      ? this.quotationPrices(tx, ctx, origin.id, exceptOrderId)
      : this.agreementPrices(tx, ctx, origin.id, exceptOrderId);
  }

  private async quotationPrices(tx: Tx, ctx: ActorContext, id: string, exceptOrderId?: string) {
    // Terkunci, supaya dua SO bersamaan tidak memakai sisa yang sama.
    await this.documents.lock(tx, 'quotation', id);
    const quotation = await tx.quotation.findUniqueOrThrow({
      where: { id },
      include: { inquiry: true, lines: { include: { inquiryLine: true } } },
    });
    const { customerId, businessUnitId, salesType } = quotation.inquiry;
    assertCanActIn(ctx, businessUnitId);
    if (quotation.status !== 'ACCEPTED') {
      throw new ConflictException({
        code: 'QUOTATION_NOT_ACCEPTED',
        message: `Quotation ${quotation.quotationNo} belum diterima customer`,
      });
    }
    const project = await projectOf(tx, id);
    if (project) throw wrongStatus(`Quotation ini sudah menjadi proyek ${project.projectNo}`);
    const ordered = await orderedQty(tx, 'quotation', id, exceptOrderId);
    return {
      terms: {
        customerId,
        businessUnitId,
        salesType: salesType as SalesType,
        paymentTermId: quotation.paymentTermId,
      },
      priced: new Map<string, PricedLine>(
        quotation.lines.map(({ id: lineId, unitPrice, inquiryLine }) => [
          lineId,
          {
            id: lineId,
            itemId: inquiryLine.itemId,
            description: inquiryLine.description,
            uomId: inquiryLine.uomId,
            unitPrice,
            available: inquiryLine.qty.minus(ordered.get(lineId) ?? 0),
          },
        ]),
      ),
    };
  }

  private async agreementPrices(tx: Tx, ctx: ActorContext, id: string, exceptOrderId?: string) {
    const agreement = await this.prices.lockForOrder(tx, ctx, id);
    const ordered = await orderedQty(tx, 'agreement', id, exceptOrderId);
    const items = await tx.item.findMany({
      where: { id: { in: agreement.lines.map((line) => line.itemId) } },
      select: { id: true, uomId: true },
    });
    return {
      // Keempatnya wajib untuk agreement, dijamin check constraint.
      terms: {
        customerId: agreement.customer!.id,
        businessUnitId: agreement.businessUnitId,
        salesType: agreement.salesType as SalesType,
        paymentTermId: agreement.paymentTerm!.id,
      },
      priced: new Map<string, PricedLine>(
        agreement.lines.map(({ id: lineId, itemId, item, unitPrice, maxQty }) => [
          lineId,
          {
            id: lineId,
            itemId,
            description: item.name,
            uomId: items.find((row) => row.id === itemId)!.uomId,
            unitPrice,
            available: maxQty && maxQty.minus(ordered.get(lineId) ?? 0),
          },
        ]),
      ),
    };
  }
}

const CANCELLABLE: readonly string[] = ['DRAFT', 'CONFIRMED'];

function requestedOrigin(
  source: PriceSource,
  id: string | null,
  salesType: SalesType | null,
  customerId: string | null,
): Origin {
  if (source === 'PRICE_LIST') {
    if (!salesType || !customerId) {
      throw invalid('CUSTOMER_REQUIRED', 'Pilih tipe penjualan dan customer');
    }
    return { source, salesType, customerId };
  }
  if (!id) throw invalid('SOURCE_REQUIRED', 'Pilih quotation atau agreement asalnya');
  return { source, id };
}

function originOf(row: Full): Origin {
  if (row.quotation) return { source: 'QUOTATION', id: row.quotation.id };
  if (row.agreement) return { source: 'AGREEMENT', id: row.agreement.id };
  return {
    source: 'PRICE_LIST',
    salesType: row.salesType as SalesType,
    customerId: row.customerId,
  };
}

function toLine(source: PriceSource, price: PricedLine, line: SalesOrderLineInput, index: number) {
  return {
    lineNo: index + 1,
    itemId: price.itemId,
    description: price.description,
    uomId: price.uomId,
    unitPrice: price.unitPrice,
    qty: line.qty,
    dueDate: new Date(line.dueDate),
    overPct: line.overPct,
    underPct: line.underPct,
    quotationLineId: source === 'QUOTATION' ? price.id : null,
    agreementLineId: source === 'QUOTATION' ? null : price.id,
  };
}

/** Proyek yang memakai quotation ini. Quotation yang sama tidak bisa menjadi SO. */
export const projectOf = (tx: Tx, quotationId: string) =>
  tx.project.findFirst({
    where: {
      OR: [{ quotationId }, { additions: { some: { id: quotationId } } }],
      status: { not: 'CANCELLED' },
    },
    select: { id: true, projectNo: true },
  });

const seesPrices = (ctx: ActorContext) => permissionsOf(ctx.roles).includes('sales-price.read');

const OPEN_DELIVERY = ['DRAFT', 'SHIPPED'];

/** Baris yang kirimannya masih di bawah toleransi kurang. */
const shortLine = (row: Full, accepted: Map<string, Amount>) =>
  row.lines.find(({ id, qty, underPct }) =>
    qty
      .times(new Decimal(100).minus(underPct))
      .dividedBy(100)
      .greaterThan(accepted.get(id) ?? 0),
  );

/** Belum pernah diproduksi atau dikirim, jadi cukup dibatalkan. */
const untouched = (row: Full) =>
  [...row.deliveries, ...row.lines.flatMap(({ jobs }) => jobs)].every(
    ({ status }) => status === 'CANCELLED',
  );

const FINISHED_JOB = ['COMPLETED', 'CLOSED', 'CANCELLED'];

const unfinishedJob = (row: Full) =>
  row.lines.flatMap(({ jobs }) => jobs).find(({ status }) => !FINISHED_JOB.includes(status));

function commandsFor(ctx: ActorContext, row: Full): SalesOrderCommand[] {
  const sells =
    permissionsOf(ctx.roles).includes('sales-order.create') &&
    ctx.buIds.includes(row.businessUnitId);
  if (!sells) return [];
  return [
    ...(row.status === 'DRAFT' ? (['update', 'confirm'] as const) : []),
    ...(CANCELLABLE.includes(row.status) && untouched(row) ? (['cancel'] as const) : []),
  ];
}

function toRow(ctx: ActorContext, row: Row): SalesOrderRowDto {
  const amount = totalOf(row.lines.map((line) => lineAmount(line.qty, line.unitPrice)));
  return {
    id: row.id,
    orderNo: row.orderNo,
    status: row.status as SalesOrderStatus,
    salesType: row.salesType as SalesType,
    customer: row.customer,
    customerPo: row.customerPo,
    dueDate: new Date(Math.min(...row.lines.map((line) => Number(line.dueDate))))
      .toISOString()
      .slice(0, 10),
    amount: seesPrices(ctx) ? amount.toFixed() : null,
    version: row.version,
  };
}

const invalid = (code: string, message: string) => new BadRequestException({ code, message });

const priceChanged = () =>
  new ConflictException({
    code: 'PRICE_CHANGED',
    message: 'Harga di price list sudah berubah atau berakhir. Ubah Sales Order dengan harga baru.',
  });
