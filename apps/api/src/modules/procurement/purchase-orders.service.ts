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
import type { Decimal } from '../../platform/db/sql.js';
import {
  assertEditable,
  DocumentsService,
  EDITABLE,
  wrongStatus,
} from '../../platform/documents/documents.service.js';
import { BudgetControl } from '../engineering/budget-control.service.js';
import { toWbsLink, wbsLink } from '../engineering/wbs-link.dto.js';
import { assertReadable } from '../inventory/goods-access.js';
import { reference, stockItem, toStockItem } from '../inventory/stock-select.js';
import type { CreatedDocumentDto } from '../inventory/transfers.dto.js';
import { lineAmount, needsDirector, totalOf } from '../../platform/money/amounts.js';
import type {
  CreateOrderDto,
  ListOrdersQuery,
  OrderCommand,
  OrderDetailDto,
  OrderPageDto,
  OrderRowDto,
  OrderStatus,
  RevisionLineDto,
} from './purchase-orders.dto.js';
import { RequisitionLines } from './requisition-lines.service.js';

const summary = {
  id: true,
  poNo: true,
  status: true,
  revision: true,
  expectedDate: true,
  version: true,
  vendor: reference,
  warehouse: { select: { ...reference.select, businessUnitId: true } },
  lines: {
    select: {
      qty: true,
      unitPrice: true,
      qtyReceived: true,
      requisitionLine: { select: { item: { select: { stockable: true } } } },
    },
  },
} as const satisfies Prisma.PurchaseOrderSelect;

const full = {
  ...summary,
  paymentTerm: reference,
  rfq: { select: { id: true, rfqNo: true } },
  vendorReason: true,
  notes: true,
  createdAt: true,
  creator: { select: { displayName: true } },
  lines: {
    select: {
      id: true,
      requisitionLineId: true,
      qty: true,
      unitPrice: true,
      qtyReceived: true,
      _count: { select: { receiptLines: true, serviceReceipts: true } },
      requisitionLine: {
        select: {
          item: { select: { ...stockItem.select, stockable: true } },
          requisition: { select: { id: true, prNo: true, jobId: true, wbsId: true } },
        },
      },
      serviceReceipts: {
        select: {
          id: true,
          receiptNo: true,
          status: true,
          receiptDate: true,
          reference: true,
          qty: true,
          job: { select: { id: true, jobNo: true } },
          wbs: wbsLink,
        },
        orderBy: { receiptNo: 'asc' },
      },
    },
    orderBy: { lineNo: 'asc' },
  },
  receipts: {
    select: { id: true, grNo: true, receiptDate: true, deliveryNote: true },
    orderBy: { id: 'asc' },
  },
} as const satisfies Prisma.PurchaseOrderSelect;

type Row = Prisma.PurchaseOrderGetPayload<{ select: typeof summary }>;
export type OrderFull = Prisma.PurchaseOrderGetPayload<{ select: typeof full }>;

/** PO dari baris PR yang disetujui. Qty-nya dipesan dari PR sejak PO masih draft. */
@Injectable()
export class PurchaseOrdersService implements OnModuleInit {
  constructor(
    @Inject(ApprovalService) private readonly approvals: ApprovalService,
    @Inject(BudgetControl) private readonly budgets: BudgetControl,
    @Inject(DocumentsService) private readonly documents: DocumentsService,
    @Inject(RequisitionLines) private readonly requisitions: RequisitionLines,
  ) {}

  onModuleInit(): void {
    const setStatus = async (tx: Tx, id: string, status: OrderStatus) => {
      await tx.purchaseOrder.update({
        where: { id, status: 'SUBMITTED' },
        data: { status, version: { increment: 1 } },
      });
    };
    this.approvals.register('PO', {
      onApproved: async (tx, _, { docId }) => {
        await setStatus(tx, docId, 'APPROVED');
        await this.settle(tx, docId);
      },
      onRejected: (tx, _, { docId }) => setStatus(tx, docId, 'REJECTED'),
      onWithdrawn: (tx, _, { docId }) => setStatus(tx, docId, 'DRAFT'),
    });
  }

  async list(tx: Tx, ctx: ActorContext, query: ListOrdersQuery): Promise<OrderPageDto> {
    const { search, status, page, pageSize } = query;
    const contains = { contains: search ?? '', mode: 'insensitive' } as const;
    const where: Prisma.PurchaseOrderWhereInput = {
      warehouse: { businessUnitId: readableBusinessUnits(ctx) },
      ...(status && { status }),
      ...(search && {
        OR: [
          { poNo: contains },
          { vendor: { name: contains } },
          {
            lines: {
              some: {
                requisitionLine: {
                  OR: [
                    { item: { OR: [{ code: contains }, { name: contains }] } },
                    { requisition: { prNo: contains } },
                  ],
                },
              },
            },
          },
        ],
      }),
    };
    const rows = await tx.purchaseOrder.findMany({
      where,
      select: summary,
      orderBy: { id: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return {
      items: rows.map((row) => toRow(ctx, row)),
      total: await tx.purchaseOrder.count({ where }),
    };
  }

  async detail(tx: Tx, ctx: ActorContext, id: string): Promise<OrderDetailDto> {
    const decidableStepId = await this.approvals.decidableStepOf(tx, ctx, id);
    const visible = await tx.purchaseOrder.count({
      where: { id, warehouse: { businessUnitId: readableBusinessUnits(ctx) } },
    });
    assertReadable(visible > 0, decidableStepId);
    const row = await tx.purchaseOrder.findUniqueOrThrow({ where: { id }, select: full });
    const revisions = await tx.purchaseOrderRevision.findMany({
      where: { orderId: id },
      include: { creator: { select: { displayName: true } } },
      orderBy: { revision: 'desc' },
    });
    const priced = seesPrices(ctx);
    return {
      ...toRow(ctx, row),
      paymentTerm: row.paymentTerm,
      rfq: row.rfq && { id: row.rfq.id, docNo: row.rfq.rfqNo },
      vendorReason: row.vendorReason,
      notes: row.notes,
      createdBy: row.creator.displayName,
      createdAt: row.createdAt,
      lines: row.lines.map(({ requisitionLine: { item: found, requisition }, ...line }) => {
        const { stockable, ...item } = found;
        return {
          id: line.id,
          requisitionLineId: line.requisitionLineId,
          requisition: { id: requisition.id, docNo: requisition.prNo },
          item: toStockItem(item),
          service: !stockable,
          qty: line.qty.toFixed(),
          qtyReceived: line.qtyReceived.toFixed(),
          unitPrice: priced ? line.unitPrice.toFixed() : null,
          amount: priced ? lineAmount(line.qty, line.unitPrice).toFixed() : null,
        };
      }),
      serviceReceipts: row.lines.flatMap(({ serviceReceipts, requisitionLine }) =>
        serviceReceipts.map(({ job, wbs, receiptNo, ...receipt }) => ({
          id: receipt.id,
          docNo: receiptNo,
          cancelled: receipt.status === 'CANCELLED',
          receiptDate: receipt.receiptDate.toISOString().slice(0, 10),
          reference: receipt.reference,
          itemName: requisitionLine.item.name,
          qty: receipt.qty.toFixed(),
          job: job && { id: job.id, docNo: job.jobNo },
          wbs: wbs && toWbsLink(wbs),
        })),
      ),
      receipts: row.receipts.map(({ grNo, receiptDate, ...receipt }) => ({
        ...receipt,
        docNo: grNo,
        receiptDate: receiptDate.toISOString().slice(0, 10),
      })),
      revisions: revisions.map((change) => ({
        revision: change.revision,
        reason: change.reason,
        changedBy: change.creator.displayName,
        changedAt: change.createdAt,
        // Ditulis `amend`, dan tidak bisa diubah.
        lines: (change.content as unknown as RevisionLineDto[]).map((line) =>
          priced ? line : { ...line, unitPrice: null },
        ),
      })),
      commands: commandsFor(ctx, row),
      decidableStepId,
      approvals: await this.approvals.history(tx, 'PO', id),
    };
  }

  /** `rfqId` diisi pemenang RFQ; vendor dan harganya sudah diperiksa di sana. */
  async create(
    tx: Tx,
    ctx: ActorContext,
    { lines, ...input }: CreateOrderDto,
    rfqId: string | null = null,
  ): Promise<CreatedDocumentDto> {
    const source = await this.requisitions.lock(
      tx,
      ctx,
      lines.map((line) => line.requisitionLineId),
    );
    this.requisitions.assertAvailable(source.lines, lines);
    if (!rfqId && !input.vendorReason) throw reasonRequired();
    await assertTerms(tx, input);
    assertTotal(lines);
    const poNo = await this.documents.nextNumber(tx, ctx, 'PO', source.warehouse.businessUnitId);
    const { organizationId } = ctx;
    const { id } = await tx.purchaseOrder.create({
      data: {
        ...dataOf(input),
        poNo,
        organizationId,
        warehouseId: source.warehouse.id,
        rfqId,
        createdBy: ctx.userId,
      },
      select: { id: true },
    });
    await this.budgets.guard(tx, wbsOf(source.lines), async () => {
      await writeLines(tx, ctx, id, lines);
      await this.requisitions.refresh(
        tx,
        lines.map((line) => line.requisitionLineId),
      );
    });
    await this.documents.record(tx, ctx, 'purchase_order', 'created', id, { poNo });
    return { id, docNo: poNo };
  }

  async update(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    version: number,
    { lines, ...input }: CreateOrderDto,
  ): Promise<void> {
    const order = await this.lock(tx, ctx, id, version);
    assertEditable(order.status);
    if (input.vendorId !== order.vendor.id && (order.rfq || order.revision > 0)) {
      throw invalid(
        'VENDOR_FIXED',
        'Vendor hasil RFQ atau dari PO yang pernah disetujui tidak bisa diganti. Buat PO baru.',
      );
    }
    if (!order.rfq && !input.vendorReason) throw reasonRequired();
    await assertTerms(tx, input);
    assertTotal(lines);
    if (order.rfq) await assertQuotedPrices(tx, order.rfq.id, input.vendorId, lines);

    assertReceivedKept(order, lines);

    const held = new Map(order.lines.map((line) => [line.requisitionLineId, line.qty]));
    const touched = [...new Set([...held.keys(), ...lines.map((line) => line.requisitionLineId)])];
    const source = await this.requisitions.lock(tx, ctx, touched);
    assertUnique(lines);
    this.requisitions.assertAvailable(source.lines, lines, held);

    await tx.purchaseOrder.update({
      where: { id },
      data: {
        ...dataOf(input),
        // Alasan pemenang RFQ dicatat saat memilih, dan tidak diubah lagi.
        ...(order.rfq && { vendorReason: order.vendorReason }),
        version: { increment: 1 },
      },
    });
    await this.budgets.guard(tx, wbsOf(source.lines), async () => {
      await writeLines(tx, ctx, id, lines);
      await this.requisitions.refresh(tx, touched);
    });
    await this.documents.record(tx, ctx, 'purchase_order', 'updated', id);
  }

  async submit(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<void> {
    const order = await this.lock(tx, ctx, id, version);
    assertEditable(order.status);
    const total = amountOf(order);
    const change = order.revision > 0 ? ` (perubahan ke-${order.revision})` : '';
    await this.approvals.submit(tx, ctx, {
      docType: 'PO',
      docId: id,
      docNo: order.poNo,
      title: `PO ${order.vendor.name}`.slice(0, 180) + change,
      amount: total.toFixed(),
      businessUnitId: order.warehouse.businessUnitId,
      steps: [
        { role: 'FINANCE' },
        ...(needsDirector(total) ? [{ role: 'DIRECTOR' } as const] : []),
      ],
    });
    await this.setStatus(tx, id, 'SUBMITTED');
  }

  withdraw(tx: Tx, ctx: ActorContext, id: string): Promise<void> {
    return this.approvals.withdraw(tx, ctx, 'PO', id);
  }

  /** Membuka PO yang disetujui untuk diubah. Isi lamanya disimpan, dan approval diulang. */
  async amend(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    version: number,
    reason: string,
  ): Promise<void> {
    const order = await this.lock(tx, ctx, id, version);
    if (order.status !== 'APPROVED') throw wrongStatus('Hanya PO yang disetujui yang bisa diubah');
    const revision = order.revision + 1;
    const content = order.lines.map(({ requisitionLine: { item }, qty, unitPrice }) => ({
      itemCode: item.code,
      itemName: item.name,
      uom: item.uom.code,
      qty: qty.toFixed(),
      unitPrice: unitPrice.toFixed(),
    }));
    await tx.purchaseOrderRevision.create({
      data: {
        organizationId: ctx.organizationId,
        orderId: id,
        revision,
        content,
        reason,
        createdBy: ctx.userId,
      },
    });
    await tx.purchaseOrder.update({
      where: { id },
      data: { status: 'DRAFT', revision, version: { increment: 1 } },
    });
    await this.documents.record(tx, ctx, 'purchase_order', 'amended', id, { revision, reason });
  }

  /** Sisanya tidak akan dikirim. Qty yang belum diterima kembali ke PR. */
  async close(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    version: number,
    reason: string,
  ): Promise<void> {
    const order = await this.lock(tx, ctx, id, version);
    if (order.status !== 'APPROVED' || !received(order)) {
      throw wrongStatus('Hanya PO yang disetujui dan sudah diterima sebagian yang bisa ditutup');
    }
    await this.release(tx, ctx, order, 'CLOSED');
    await this.documents.record(tx, ctx, 'purchase_order', 'closed', id, { reason });
  }

  /** Qty-nya kembali ke PR dan bisa dipesan lagi. */
  async cancel(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    version: number,
    reason: string,
  ): Promise<void> {
    const order = await this.lock(tx, ctx, id, version);
    if (!CANCELLABLE.includes(order.status)) {
      throw wrongStatus('PO yang menunggu approval harus ditarik dulu sebelum dibatalkan');
    }
    if (received(order)) {
      throw wrongStatus('Barangnya sudah diterima. Retur dulu, atau tutup sisanya.');
    }
    await this.release(tx, ctx, order, 'CANCELLED');
    await this.documents.record(tx, ctx, 'purchase_order', 'cancelled', id, { reason });
  }

  /** PO yang dikunci untuk penerimaan atau retur di gudangnya. */
  lockForReceipt(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<OrderFull> {
    return this.lock(tx, ctx, id, version);
  }

  /** Menambah yang diterima, atau menguranginya saat retur, lalu menyesuaikan status PO dan PR. */
  async changeReceived(
    tx: Tx,
    ctx: ActorContext,
    order: OrderFull,
    changes: { orderLineId: string; qty: InstanceType<typeof Decimal> }[],
  ): Promise<void> {
    for (const { orderLineId, qty } of changes) {
      await tx.purchaseOrderLine.update({
        where: { id: orderLineId },
        data: { qtyReceived: { increment: qty } },
      });
    }
    // Hanya di PO yang ditutup qty pesanan mengikuti yang diterima.
    if (order.status === 'CLOSED') await this.release(tx, ctx, order, 'CLOSED');
    else await this.settle(tx, order.id);
  }

  private async release(
    tx: Tx,
    ctx: ActorContext,
    order: OrderFull,
    status: 'CLOSED' | 'CANCELLED',
  ): Promise<void> {
    const lineIds = order.lines.map((line) => line.requisitionLineId);
    await this.requisitions.lock(tx, ctx, lineIds);
    await this.setStatus(tx, order.id, status);
    await this.requisitions.refresh(tx, lineIds);
  }

  /** PO yang disetujui selesai saat semua barisnya penuh, dan terbuka lagi setelah retur. */
  private async settle(tx: Tx, id: string): Promise<void> {
    const { status, lines } = await tx.purchaseOrder.findUniqueOrThrow({
      where: { id },
      select: summary,
    });
    const complete = lines.every((line) => line.qtyReceived.greaterThanOrEqualTo(line.qty));
    const live = status === 'APPROVED' || status === 'RECEIVED';
    const next = live ? (complete ? 'RECEIVED' : 'APPROVED') : (status as OrderStatus);
    await this.setStatus(tx, id, next);
  }

  private async lock(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<OrderFull> {
    await this.documents.lock(tx, 'purchase_order', id, version);
    const order = await tx.purchaseOrder.findUniqueOrThrow({ where: { id }, select: full });
    assertCanActIn(ctx, order.warehouse.businessUnitId);
    return order;
  }

  private async setStatus(tx: Tx, id: string, status: OrderStatus): Promise<void> {
    await tx.purchaseOrder.update({
      where: { id },
      data: { status, version: { increment: 1 } },
    });
  }
}

const CANCELLABLE: readonly string[] = [...EDITABLE, 'APPROVED'];

const amountOf = ({ lines }: Row) =>
  totalOf(lines.map((line) => lineAmount(line.qty, line.unitPrice)));

const received = ({ lines }: Row) => lines.some((line) => line.qtyReceived.greaterThan(0));

const seesPrices = (ctx: ActorContext) => permissionsOf(ctx.roles).includes('purchase-price.read');

/** Stok dan jurnal penerimaan memakai harga PO, jadi baris yang sudah diterima tidak bisa lepas. */
function assertReceivedKept(order: OrderFull, lines: CreateOrderDto['lines']): void {
  for (const line of order.lines) {
    if (line._count.receiptLines + line._count.serviceReceipts === 0) continue;
    const next = lines.find((row) => row.requisitionLineId === line.requisitionLineId);
    if (!next || line.qtyReceived.greaterThan(next.qty) || !line.unitPrice.equals(next.unitPrice)) {
      throw new ConflictException({
        code: 'LINE_RECEIVED',
        message:
          `${line.requisitionLine.item.code} sudah pernah diterima: barisnya tidak bisa dihapus, ` +
          'harganya tetap, dan qty-nya tidak boleh kurang dari yang diterima',
      });
    }
  }
}

const assertTotal = (lines: CreateOrderDto['lines']) =>
  void totalOf(lines.map((line) => lineAmount(line.qty, line.unitPrice)));

function assertUnique(lines: CreateOrderDto['lines']): void {
  if (new Set(lines.map((line) => line.requisitionLineId)).size !== lines.length) {
    throw invalid('LINE_DUPLICATE', 'Baris PR yang sama cukup ditulis sekali');
  }
}

async function assertTerms(
  tx: Tx,
  { vendorId, paymentTermId }: Pick<CreateOrderDto, 'vendorId' | 'paymentTermId'>,
): Promise<void> {
  const vendor = await tx.vendor.findUnique({ where: { id: vendorId } });
  if (!vendor?.active) throw invalid('VENDOR_UNKNOWN', 'Vendor tidak dikenal atau nonaktif');
  const term = await tx.paymentTerm.findUnique({ where: { id: paymentTermId } });
  if (!term?.active) {
    throw invalid('PAYMENT_TERM_UNKNOWN', 'Termin pembayaran tidak dikenal atau nonaktif');
  }
}

/** Harga boleh turun setelah negosiasi, tetapi tidak naik dari penawaran yang menang. */
async function assertQuotedPrices(
  tx: Tx,
  rfqId: string,
  vendorId: string,
  lines: CreateOrderDto['lines'],
): Promise<void> {
  const quoted = await tx.vendorQuotationLine.findMany({
    where: { quotation: { rfqId, vendorId } },
    select: { unitPrice: true, rfqLine: { select: { requisitionLineId: true } } },
  });
  for (const { requisitionLineId, unitPrice } of lines) {
    const quote = quoted.find((row) => row.rfqLine.requisitionLineId === requisitionLineId);
    if (!quote || quote.unitPrice.lessThan(unitPrice)) {
      throw new ConflictException({
        code: 'PRICE_ABOVE_QUOTE',
        message: 'Harga PO hasil RFQ tidak boleh lebih tinggi dari penawaran vendornya',
      });
    }
  }
}

const dataOf = (input: Omit<CreateOrderDto, 'lines'>) => ({
  vendorId: input.vendorId,
  paymentTermId: input.paymentTermId,
  expectedDate: new Date(input.expectedDate),
  vendorReason: input.vendorReason ?? null,
  notes: input.notes ?? null,
});

async function writeLines(
  tx: Tx,
  ctx: ActorContext,
  orderId: string,
  lines: CreateOrderDto['lines'],
): Promise<void> {
  const { organizationId } = ctx;
  await tx.purchaseOrderLine.deleteMany({
    where: {
      orderId,
      requisitionLineId: { notIn: lines.map((line) => line.requisitionLineId) },
    },
  });
  // Baris lama dipertahankan, karena penerimaannya menunjuk ke sana.
  for (const [index, { requisitionLineId, ...values }] of lines.entries()) {
    const data = { ...values, lineNo: index + 1 };
    await tx.purchaseOrderLine.upsert({
      where: {
        organizationId_orderId_requisitionLineId: { organizationId, orderId, requisitionLineId },
      },
      create: { ...data, organizationId, orderId, requisitionLineId },
      update: data,
    });
  }
}

const wbsOf = (lines: { requisition: { wbsId: string | null } }[]) =>
  lines.map(({ requisition }) => requisition.wbsId);

function commandsFor(ctx: ActorContext, row: Row): OrderCommand[] {
  const { status, warehouse } = row;
  if (!ctx.buIds.includes(warehouse.businessUnitId)) return [];
  const permissions = permissionsOf(ctx.roles);
  const open = status === 'APPROVED';
  const has = (stockable: boolean) =>
    row.lines.some(({ requisitionLine: { item } }) => item.stockable === stockable);
  const receives = [
    ...(open && permissions.includes('goods-receipt.create') && has(true)
      ? (['receive'] as const)
      : []),
    ...(permissions.includes('service-receipt.create') && has(false)
      ? (['receive-service'] as const)
      : []),
  ];
  if (!permissions.includes('purchase-order.create')) return receives;
  return [
    ...(EDITABLE.includes(status) ? (['update', 'submit'] as const) : []),
    ...(status === 'SUBMITTED' ? (['withdraw'] as const) : []),
    ...(status === 'APPROVED' ? (['amend'] as const) : []),
    ...(CANCELLABLE.includes(status) && !received(row) ? (['cancel'] as const) : []),
    ...(status === 'APPROVED' && received(row) ? (['close'] as const) : []),
    ...receives,
  ];
}

function toRow(ctx: ActorContext, row: Row): OrderRowDto {
  const { id, code, name } = row.warehouse;
  return {
    id: row.id,
    poNo: row.poNo,
    status: row.status as OrderStatus,
    revision: row.revision,
    vendor: row.vendor,
    warehouse: { id, code, name },
    expectedDate: row.expectedDate.toISOString().slice(0, 10),
    amount: seesPrices(ctx) ? amountOf(row).toFixed() : null,
    version: row.version,
  };
}

const reasonRequired = () =>
  invalid('VENDOR_REASON_REQUIRED', 'PO tanpa RFQ wajib memuat alasan memilih vendor');

const invalid = (code: string, message: string) => new BadRequestException({ code, message });
