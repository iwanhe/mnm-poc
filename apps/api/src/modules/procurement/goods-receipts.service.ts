import { BadRequestException, ConflictException, Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { readableBusinessUnits } from '../../platform/auth/bu-access.js';
import { permissionsOf } from '../../platform/auth/roles.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import type { Tx } from '../../platform/db/db.service.js';
import { Decimal } from '../../platform/db/sql.js';
import {
  documentNotFound,
  DocumentsService,
  today,
  wrongStatus,
} from '../../platform/documents/documents.service.js';
import { StockPostingService } from '../inventory/stock-posting.service.js';
import {
  reference,
  stockItem,
  stockLot,
  toStockItem,
  toStockLot,
} from '../inventory/stock-select.js';
import { isValued, UNCOUNTED_LOCATIONS } from '../inventory/stock.types.js';
import type { CreatedDocumentDto } from '../inventory/transfers.dto.js';
import type {
  CreateReceiptDto,
  ListReceiptsQuery,
  ReceiptDetailDto,
  ReceiptPageDto,
  ReceiptRowDto,
  ReturnToVendorDto,
} from './goods-receipts.dto.js';
import { type OrderFull, PurchaseOrdersService } from './purchase-orders.service.js';
import { assertNotBilled } from './receipt-billing.js';

const summary = {
  id: true,
  grNo: true,
  receiptDate: true,
  deliveryNote: true,
  creator: { select: { displayName: true } },
  order: {
    select: {
      id: true,
      poNo: true,
      version: true,
      vendor: reference,
      warehouse: { select: { ...reference.select, businessUnitId: true } },
    },
  },
} as const satisfies Prisma.GoodsReceiptSelect;

const full = {
  ...summary,
  lines: {
    select: {
      id: true,
      orderLineId: true,
      ledger: {
        select: {
          id: true,
          txnNo: true,
          qty: true,
          value: true,
          item: stockItem,
          location: reference,
          bin: { select: { id: true, code: true } },
          lot: stockLot,
          reversals: { select: { qty: true } },
        },
      },
    },
    orderBy: { id: 'asc' },
  },
} as const satisfies Prisma.GoodsReceiptSelect;

type Row = Prisma.GoodsReceiptGetPayload<{ select: typeof summary }>;

/** Penerimaan barang PO. Stok bertambah dengan harga PO, dan lawannya penerimaan belum ditagih. */
@Injectable()
export class GoodsReceiptsService {
  constructor(
    @Inject(DocumentsService) private readonly documents: DocumentsService,
    @Inject(PurchaseOrdersService) private readonly orders: PurchaseOrdersService,
    @Inject(StockPostingService) private readonly stock: StockPostingService,
  ) {}

  async list(tx: Tx, ctx: ActorContext, query: ListReceiptsQuery): Promise<ReceiptPageDto> {
    const { search, page, pageSize } = query;
    const contains = { contains: search ?? '', mode: 'insensitive' } as const;
    const where: Prisma.GoodsReceiptWhereInput = {
      order: { warehouse: { businessUnitId: readableBusinessUnits(ctx) } },
      ...(search && {
        OR: [
          { grNo: contains },
          { deliveryNote: contains },
          { order: { OR: [{ poNo: contains }, { vendor: { name: contains } }] } },
          { lines: { some: { ledger: { lot: { lotNo: contains } } } } },
        ],
      }),
    };
    const rows = await tx.goodsReceipt.findMany({
      where,
      select: summary,
      orderBy: { id: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return { items: rows.map(toRow), total: await tx.goodsReceipt.count({ where }) };
  }

  async detail(tx: Tx, ctx: ActorContext, id: string): Promise<ReceiptDetailDto> {
    const row = await tx.goodsReceipt.findFirst({
      where: { id, order: { warehouse: { businessUnitId: readableBusinessUnits(ctx) } } },
      select: full,
    });
    if (!row) throw documentNotFound();
    const permissions = permissionsOf(ctx.roles);
    return {
      ...toRow(row),
      lines: row.lines.map(({ id: lineId, ledger }) => ({
        id: lineId,
        txnNo: ledger.txnNo,
        item: toStockItem(ledger.item),
        location: ledger.location,
        bin: ledger.bin,
        lot: toStockLot(ledger.lot),
        qty: ledger.qty.toFixed(),
        qtyReturned: ledger.reversals
          .reduce((sum, reversal) => sum.minus(reversal.qty), new Decimal(0))
          .toFixed(),
        value: permissions.includes('purchase-price.read') ? ledger.value.toFixed() : null,
      })),
      orderVersion: row.order.version,
      returnable:
        permissions.includes('goods-receipt.create') &&
        ctx.buIds.includes(row.order.warehouse.businessUnitId),
    };
  }

  /** Boleh sebagian dan berkali-kali. Lot item yang wajib QC masuk sebagai karantina. */
  async receive(
    tx: Tx,
    ctx: ActorContext,
    { orderId, version, receiptDate, deliveryNote, lines }: CreateReceiptDto,
  ): Promise<CreatedDocumentDto> {
    const order = await this.orders.lockForReceipt(tx, ctx, orderId, version);
    if (order.status !== 'APPROVED') {
      throw wrongStatus('Barang hanya bisa diterima untuk PO yang disetujui dan belum lengkap');
    }
    const incoming = lines.map((line) => {
      const orderLine = order.lines.find((row) => row.id === line.orderLineId);
      if (!orderLine) throw invalid('LINE_UNKNOWN', 'Ada baris yang bukan bagian dari PO ini');
      if (!orderLine.requisitionLine.item.stockable) {
        throw invalid('SERVICE_LINE', 'Jasa vendor diterima Manajer Produksi, bukan gudang');
      }
      return { line, orderLine };
    });
    await assertWithinTolerance(tx, order, lines);
    await assertPlaces(tx, order.warehouse.id, lines);

    const grNo = await this.documents.nextNumber(tx, ctx, 'GR', order.warehouse.businessUnitId);
    const { organizationId } = ctx;
    const { id } = await tx.goodsReceipt.create({
      data: {
        organizationId,
        grNo,
        orderId,
        receiptDate: new Date(receiptDate),
        deliveryNote,
        createdBy: ctx.userId,
      },
      select: { id: true },
    });
    const posted = await this.stock.post(tx, ctx, {
      txnDate: receiptDate,
      source: { type: 'GR', id, no: grNo },
      moves: incoming.map(({ line, orderLine }) => ({
        txnType: 'RECEIPT',
        itemId: orderLine.requisitionLine.item.id,
        qty: line.qty,
        locationId: line.locationId,
        binId: line.binId,
        lotNo: line.lotNo,
        unitCost: orderLine.unitPrice.toFixed(),
        reference: deliveryNote,
      })),
    });
    await tx.goodsReceiptLine.createMany({
      data: incoming.map(({ orderLine }, index) => ({
        organizationId,
        receiptId: id,
        orderLineId: orderLine.id,
        ledgerId: posted[index]!.id,
      })),
    });
    await this.orders.changeReceived(
      tx,
      ctx,
      order,
      lines.map(({ orderLineId, qty }) => ({ orderLineId, qty: new Decimal(qty) })),
    );
    await this.documents.record(tx, ctx, 'goods_receipt', 'created', id, {
      grNo,
      poNo: order.poNo,
      deliveryNote,
    });
    return { id, docNo: grNo };
  }

  /**
   * Retur ke vendor membalik penerimaan asalnya dengan nilai yang sama. Barangnya diambil dari
   * lokasi penerimaan, dan sisa PO-nya terbuka lagi untuk pengganti.
   */
  async returnToVendor(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    { version, lineId, qty, reason }: ReturnToVendorDto,
  ): Promise<void> {
    const receipt = await tx.goodsReceipt.findUnique({ where: { id }, select: full });
    if (!receipt) throw documentNotFound();
    const order = await this.orders.lockForReceipt(tx, ctx, receipt.order.id, version);
    const line = receipt.lines.find((row) => row.id === lineId);
    if (!line) throw invalid('LINE_UNKNOWN', 'Baris ini bukan bagian dari penerimaan');
    await assertNotBilled(tx, lineId, qty);
    await this.stock.reverse(tx, ctx, {
      txnDate: await today(tx),
      source: { type: 'GR', id, no: receipt.grNo },
      reference: reason,
      entries: [{ ledgerId: line.ledger.id, qty }],
    });
    await this.orders.changeReceived(tx, ctx, order, [
      { orderLineId: line.orderLineId, qty: new Decimal(qty).negated() },
    ]);
    await this.documents.record(tx, ctx, 'goods_receipt', 'returned', id, {
      item: line.ledger.item.code,
      qty,
      reason,
    });
  }
}

/** Kelebihan yang masih diterima diatur per kategori item; bawaannya nol. */
export async function assertWithinTolerance(
  tx: Tx,
  order: OrderFull,
  lines: { orderLineId: string; qty: string }[],
): Promise<void> {
  const items = await tx.item.findMany({
    where: { id: { in: order.lines.map((line) => line.requisitionLine.item.id) } },
    select: { id: true, itemCategory: { select: { overReceiptPct: true } } },
  });
  for (const line of order.lines) {
    const { item } = line.requisitionLine;
    const total = lines
      .filter((row) => row.orderLineId === line.id)
      .reduce((sum, row) => sum.plus(row.qty), line.qtyReceived);
    const tolerance = items.find((row) => row.id === item.id)!.itemCategory.overReceiptPct;
    const limit = line.qty.times(tolerance.plus(100)).dividedBy(100);
    // Baris lain yang sudah telanjur di atas batas tidak menghalangi penerimaan ini.
    if (total.greaterThan(limit) && total.greaterThan(line.qtyReceived)) {
      throw new ConflictException({
        code: 'RECEIPT_EXCEEDS',
        message: `Qty ${item.code} melebihi sisa PO${tolerance.isZero() ? '' : ` dan toleransi ${local(tolerance)}%`}`,
      });
    }
  }
}

const local = (value: InstanceType<typeof Decimal>) => value.toFixed().replace('.', ',');

/** Barang vendor masuk ke lokasi bernilai di gudang penerima PO. */
async function assertPlaces(
  tx: Tx,
  warehouseId: string,
  lines: CreateReceiptDto['lines'],
): Promise<void> {
  const ids = [...new Set(lines.map((line) => line.locationId))];
  const locations = await tx.location.findMany({ where: { id: { in: ids }, warehouseId } });
  const usable = locations.filter(
    ({ type }) => isValued(type, null) && !UNCOUNTED_LOCATIONS.includes(type),
  );
  if (usable.length !== ids.length) {
    throw invalid('PLACE_UNKNOWN', 'Pilih lokasi penyimpanan di gudang penerima PO');
  }
}

function toRow(row: Row): ReceiptRowDto {
  const { id, code, name } = row.order.warehouse;
  return {
    id: row.id,
    grNo: row.grNo,
    receiptDate: row.receiptDate.toISOString().slice(0, 10),
    deliveryNote: row.deliveryNote,
    order: { id: row.order.id, docNo: row.order.poNo },
    vendor: row.order.vendor,
    warehouse: { id, code, name },
    receivedBy: row.creator.displayName,
  };
}

const invalid = (code: string, message: string) => new BadRequestException({ code, message });
