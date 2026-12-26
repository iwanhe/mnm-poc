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
import {
  assertEditable,
  DocumentsService,
  EDITABLE,
  wrongStatus,
} from '../../platform/documents/documents.service.js';
import { assertReadable } from '../inventory/goods-access.js';
import { reference, stockItem, toStockItem } from '../inventory/stock-select.js';
import type { CreatedDocumentDto } from '../inventory/transfers.dto.js';
import { lineAmount, needsDirector, totalOf } from './amounts.js';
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
  lines: { select: { qty: true, unitPrice: true } },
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
      requisitionLine: {
        select: { item: stockItem, requisition: { select: { id: true, prNo: true } } },
      },
    },
    orderBy: { lineNo: 'asc' },
  },
} as const satisfies Prisma.PurchaseOrderSelect;

type Row = Prisma.PurchaseOrderGetPayload<{ select: typeof summary }>;
type Full = Prisma.PurchaseOrderGetPayload<{ select: typeof full }>;

/** PO dari baris PR yang disetujui. Qty-nya dipesan dari PR sejak PO masih draft. */
@Injectable()
export class PurchaseOrdersService implements OnModuleInit {
  constructor(
    @Inject(ApprovalService) private readonly approvals: ApprovalService,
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
      onApproved: (tx, _, { docId }) => setStatus(tx, docId, 'APPROVED'),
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
    return { items: rows.map(toRow), total: await tx.purchaseOrder.count({ where }) };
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
    return {
      ...toRow(row),
      paymentTerm: row.paymentTerm,
      rfq: row.rfq && { id: row.rfq.id, docNo: row.rfq.rfqNo },
      vendorReason: row.vendorReason,
      notes: row.notes,
      createdBy: row.creator.displayName,
      createdAt: row.createdAt,
      lines: row.lines.map(({ requisitionLine: { item, requisition }, ...line }) => ({
        id: line.id,
        requisitionLineId: line.requisitionLineId,
        requisition: { id: requisition.id, docNo: requisition.prNo },
        item: toStockItem(item),
        qty: line.qty.toFixed(),
        unitPrice: line.unitPrice.toFixed(),
        amount: lineAmount(line.qty, line.unitPrice).toFixed(),
      })),
      revisions: revisions.map((change) => ({
        revision: change.revision,
        reason: change.reason,
        changedBy: change.creator.displayName,
        changedAt: change.createdAt,
        // Ditulis `amend`, dan tidak bisa diubah.
        lines: change.content as unknown as RevisionLineDto[],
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
    await writeLines(tx, ctx, id, lines);
    await this.requisitions.refresh(
      tx,
      lines.map((line) => line.requisitionLineId),
    );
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
    await tx.purchaseOrderLine.deleteMany({ where: { orderId: id } });
    await writeLines(tx, ctx, id, lines);
    await this.requisitions.refresh(tx, touched);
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
    const lineIds = order.lines.map((line) => line.requisitionLineId);
    await this.requisitions.lock(tx, ctx, lineIds);
    await this.setStatus(tx, id, 'CANCELLED');
    await this.requisitions.refresh(tx, lineIds);
    await this.documents.record(tx, ctx, 'purchase_order', 'cancelled', id, { reason });
  }

  private async lock(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<Full> {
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
  await tx.purchaseOrderLine.createMany({
    data: lines.map((line, index) => ({
      ...line,
      organizationId: ctx.organizationId,
      orderId,
      lineNo: index + 1,
    })),
  });
}

function commandsFor(ctx: ActorContext, { status, warehouse }: Row): OrderCommand[] {
  const buys =
    permissionsOf(ctx.roles).includes('purchase-order.create') &&
    ctx.buIds.includes(warehouse.businessUnitId);
  if (!buys) return [];
  return [
    ...(EDITABLE.includes(status) ? (['update', 'submit'] as const) : []),
    ...(status === 'SUBMITTED' ? (['withdraw'] as const) : []),
    ...(status === 'APPROVED' ? (['amend'] as const) : []),
    ...(CANCELLABLE.includes(status) ? (['cancel'] as const) : []),
  ];
}

function toRow(row: Row): OrderRowDto {
  const { id, code, name } = row.warehouse;
  return {
    id: row.id,
    poNo: row.poNo,
    status: row.status as OrderStatus,
    revision: row.revision,
    vendor: row.vendor,
    warehouse: { id, code, name },
    expectedDate: row.expectedDate.toISOString().slice(0, 10),
    amount: amountOf(row).toFixed(),
    version: row.version,
  };
}

const reasonRequired = () =>
  invalid('VENDOR_REASON_REQUIRED', 'PO tanpa RFQ wajib memuat alasan memilih vendor');

const invalid = (code: string, message: string) => new BadRequestException({ code, message });
