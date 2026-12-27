import { BadRequestException, ConflictException, Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { assertCanActIn, readableBusinessUnits } from '../../platform/auth/bu-access.js';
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
import { lineAmount } from '../../platform/money/amounts.js';
import { StockPostingService } from '../inventory/stock-posting.service.js';
import { reference } from '../inventory/stock-select.js';
import type { LotQualityStatus } from '../inventory/stock.types.js';
import type { CreatedDocumentDto } from '../inventory/transfers.dto.js';
import type {
  CreateCustomerReturnDto,
  CustomerReturnDetailDto,
  CustomerReturnPageDto,
  CustomerReturnRowDto,
  ListCustomerReturnsQuery,
} from './customer-returns.dto.js';
import { requirePlace, returnedQty } from './deliveries.service.js';

type Amount = InstanceType<typeof Decimal>;

const full = {
  id: true,
  returnNo: true,
  receivedDate: true,
  reference: true,
  reason: true,
  createdAt: true,
  creator: { select: { displayName: true } },
  delivery: {
    select: {
      id: true,
      deliveryNo: true,
      order: {
        select: { businessUnitId: true, businessUnit: reference, customer: reference },
      },
    },
  },
  creditNotes: {
    where: { status: { in: ['SUBMITTED', 'POSTED'] } },
    select: { id: true, noteNo: true },
  },
  lines: {
    select: {
      id: true,
      qty: true,
      amount: true,
      lot: { select: { id: true, lotNo: true, qualityStatus: true } },
      deliveryLine: {
        select: {
          orderLine: { select: { description: true, uom: { select: { code: true } } } },
        },
      },
    },
    orderBy: { id: 'asc' },
  },
} as const satisfies Prisma.CustomerReturnSelect;

type Full = Prisma.CustomerReturnGetPayload<{ select: typeof full }>;

/** QC belum memutuskan selama lotnya masih ditahan atau dikarantina. */
const UNDECIDED: readonly string[] = ['QUARANTINE', 'HOLD'] satisfies LotQualityStatus[];

export const isInspected = (lines: { lot: { qualityStatus: string } | null }[]): boolean =>
  lines.every(({ lot }) => !lot || !UNDECIDED.includes(lot.qualityStatus));

/**
 * Barang yang dikembalikan customer. Pengeluarannya dibalik dengan nilai aslinya, sehingga harga
 * pokoknya ikut kembali, lalu barangnya ditahan sebagai lot tersendiri sampai QC memutuskan.
 */
@Injectable()
export class CustomerReturns {
  constructor(
    @Inject(DocumentsService) private readonly documents: DocumentsService,
    @Inject(StockPostingService) private readonly stock: StockPostingService,
  ) {}

  async list(
    tx: Tx,
    ctx: ActorContext,
    { search, page, pageSize }: ListCustomerReturnsQuery,
  ): Promise<CustomerReturnPageDto> {
    const contains = { contains: search ?? '', mode: 'insensitive' } as const;
    const where: Prisma.CustomerReturnWhereInput = {
      delivery: { order: { businessUnitId: readableBusinessUnits(ctx) } },
      ...(search && {
        OR: [
          { returnNo: contains },
          { reference: contains },
          { delivery: { deliveryNo: contains } },
          { delivery: { order: { customer: { name: contains } } } },
        ],
      }),
    };
    const rows = await tx.customerReturn.findMany({
      where,
      select: full,
      orderBy: { id: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return { items: rows.map(toRow), total: await tx.customerReturn.count({ where }) };
  }

  async detail(tx: Tx, ctx: ActorContext, id: string): Promise<CustomerReturnDetailDto> {
    const row = await tx.customerReturn.findFirst({
      where: { id, delivery: { order: { businessUnitId: readableBusinessUnits(ctx) } } },
      select: full,
    });
    if (!row) throw documentNotFound();
    const permissions = permissionsOf(ctx.roles);
    const priced = permissions.includes('sales-price.read');
    return {
      ...toRow(row),
      reference: row.reference,
      lines: row.lines.map(({ id: lineId, qty, amount, lot, deliveryLine: { orderLine } }) => ({
        id: lineId,
        description: orderLine.description,
        qty: qty.toFixed(),
        uom: orderLine.uom.code,
        lot: lot && { id: lot.id, docNo: lot.lotNo },
        qualityStatus: (lot?.qualityStatus as LotQualityStatus | undefined) ?? null,
        amount: priced ? amount.toFixed(2) : null,
      })),
      canCredit:
        permissions.includes('receivable.manage') &&
        ctx.buIds.includes(row.delivery.order.businessUnitId) &&
        row.creditNotes.length === 0 &&
        isInspected(row.lines),
      createdBy: row.creator.displayName,
      createdAt: row.createdAt,
    };
  }

  async create(
    tx: Tx,
    ctx: ActorContext,
    { deliveryId, receivedDate, reference: proof, reason, lines }: CreateCustomerReturnDto,
  ): Promise<CreatedDocumentDto> {
    // Terkunci, supaya dua retur bersamaan tidak melebihi kirimannya.
    await this.documents.lock(tx, 'delivery', deliveryId);
    const delivery = await tx.delivery.findUniqueOrThrow({
      where: { id: deliveryId },
      include: {
        order: { select: { businessUnitId: true } },
        lines: {
          include: {
            orderLine: true,
            transitBalance: { include: { lot: { select: { lotNo: true } } } },
            customerReturnLines: { select: { qty: true, amount: true } },
          },
        },
      },
    });
    const { businessUnitId } = delivery.order;
    assertCanActIn(ctx, businessUnitId);
    if (delivery.status !== 'CONFIRMED') {
      throw wrongStatus('Retur hanya untuk kiriman yang sudah ditandatangani customer');
    }
    if (receivedDate > (await today(tx)) || new Date(receivedDate) < delivery.receivedDate!) {
      throw invalid(
        'DATES_INVALID',
        'Tanggal retur tidak boleh sebelum kirimannya diterima customer atau sesudah hari ini',
      );
    }
    if (new Set(lines.map((line) => line.deliveryLineId)).size < lines.length) {
      throw invalid('LINE_DUPLICATE', 'Satu barang cukup satu baris');
    }
    const wanted = lines.map(({ deliveryLineId, qty }) => {
      const line = delivery.lines.find(({ id }) => id === deliveryLineId);
      if (!line?.transitBalance) {
        throw invalid(
          'LINE_UNKNOWN',
          'Pilih barang dari surat jalan ini. Jasa tidak bisa diretur.',
        );
      }
      const left = line.qtyAccepted!.minus(returnedQty(line));
      if (left.lessThan(qty)) {
        throw new ConflictException({
          code: 'RETURN_EXCEEDS',
          message: `Yang bisa diretur dari ${line.orderLine.description} tinggal ${left.toFixed().replace('.', ',')}`,
        });
      }
      const credited = line.customerReturnLines.reduce(
        (sum, { amount }) => sum.plus(amount),
        new Decimal(0),
      );
      return {
        line,
        balance: line.transitBalance,
        qty: new Decimal(qty),
        // Retur terakhir membawa sisa pembulatannya.
        amount: left.equals(qty)
          ? line.amount!.minus(credited)
          : lineAmount(qty, line.orderLine.unitPrice),
      };
    });
    const returnNo = await this.documents.nextNumber(tx, ctx, 'RT', businessUnitId);
    const { organizationId } = ctx;
    const { id } = await tx.customerReturn.create({
      data: {
        organizationId,
        returnNo,
        deliveryId,
        receivedDate: new Date(receivedDate),
        reference: proof,
        reason,
        createdBy: ctx.userId,
      },
      select: { id: true },
    });
    const source = { type: 'RT', id, no: returnNo };
    const hold = await requirePlace(tx, delivery.warehouseId!, 'HOLD', 'penahanan');
    for (const { line, balance, qty, amount } of wanted) {
      const { itemId, locationId, lotId, lot } = balance;
      await this.stock.reverse(tx, ctx, {
        txnDate: receivedDate,
        source,
        entries: await issuedEntries(tx, deliveryId, { itemId, lotId }, qty),
      });
      await this.stock.post(tx, ctx, {
        txnDate: receivedDate,
        source,
        moves: [
          {
            txnType: 'TRANSFER_OUT',
            itemId,
            locationId,
            lotId,
            qty: qty.toFixed(),
            to: { ...hold, heldLotNo: lot && heldLotNo(lot.lotNo, returnNo) },
          },
        ],
      });
      const held =
        lot &&
        (await tx.itemLot.findUniqueOrThrow({
          where: {
            organizationId_itemId_lotNo: {
              organizationId,
              itemId,
              lotNo: heldLotNo(lot.lotNo, returnNo),
            },
          },
        }));
      await tx.customerReturnLine.create({
        data: {
          organizationId,
          customerReturnId: id,
          deliveryLineId: line.id,
          lotId: held?.id ?? null,
          qty,
          amount,
        },
      });
    }
    await this.documents.record(tx, ctx, 'customer_return', 'created', id, { returnNo });
    return { id, docNo: returnNo };
  }
}

/** Nomor lotnya maksimal 50 huruf. */
const heldLotNo = (lotNo: string, returnNo: string) =>
  `${lotNo.slice(0, 48 - returnNo.length)}-${returnNo}`;

/** Transaksi keluar yang dibalik. Satu barang bisa keluar lewat beberapa baris surat jalan. */
async function issuedEntries(
  tx: Tx,
  deliveryId: string,
  { itemId, lotId }: { itemId: string; lotId: string | null },
  qty: Amount,
): Promise<{ ledgerId: string; qty: string }[]> {
  const issued = await tx.stockLedger.findMany({
    where: { sourceType: 'SJ', sourceId: deliveryId, txnType: 'DELIVERY', itemId, lotId },
    include: { reversals: { select: { qty: true } } },
    orderBy: { id: 'asc' },
  });
  const entries: { ledgerId: string; qty: string }[] = [];
  let left = qty;
  for (const { id, qty: out, reversals } of issued) {
    const open = reversals.reduce((sum, reversal) => sum.minus(reversal.qty), out.abs());
    const part = Decimal.min(open, left);
    if (part.lessThanOrEqualTo(0)) continue;
    entries.push({ ledgerId: id, qty: part.toFixed() });
    left = left.minus(part);
  }
  if (!left.isZero()) throw new Error(`Pengeluaran surat jalan ${deliveryId} tidak lengkap`);
  return entries;
}

const toRow = (row: Full): CustomerReturnRowDto => ({
  id: row.id,
  returnNo: row.returnNo,
  delivery: { id: row.delivery.id, docNo: row.delivery.deliveryNo },
  customer: row.delivery.order.customer,
  businessUnit: row.delivery.order.businessUnit,
  receivedDate: row.receivedDate.toISOString().slice(0, 10),
  reason: row.reason,
  inspected: isInspected(row.lines),
  creditNote: row.creditNotes[0]
    ? { id: row.creditNotes[0].id, docNo: row.creditNotes[0].noteNo }
    : null,
});

const invalid = (code: string, message: string) => new BadRequestException({ code, message });
