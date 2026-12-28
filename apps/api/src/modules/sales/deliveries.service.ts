import { BadRequestException, ConflictException, Inject, Injectable } from '@nestjs/common';
import { assertNotClosing } from './order-closing.js';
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
import { lineAmount, totalOf } from '../../platform/money/amounts.js';
import { JournalService } from '../finance/journal.service.js';
import { PostingRules } from '../finance/posting-rules.service.js';
import { ReservationService } from '../inventory/reservation.service.js';
import { StockPostingService } from '../inventory/stock-posting.service.js';
import { reference } from '../inventory/stock-select.js';
import type { StockMove } from '../inventory/stock.types.js';
import type { CreatedDocumentDto } from '../inventory/transfers.dto.js';
import { NOT_FOR_USE } from '../production/job-stock.js';
import type {
  ConfirmDeliveryDto,
  CreateDeliveryDto,
  DeliverableDto,
  DeliveryCommand,
  DeliveryDetailDto,
  DeliveryLineInput,
  DeliveryPageDto,
  DeliveryRowDto,
  DeliveryStatus,
  ListDeliveriesQuery,
} from './deliveries.dto.js';
import { type SalesType, salesTypeOf } from './sales-types.js';

type Amount = InstanceType<typeof Decimal>;

const ZERO = new Decimal(0);

const summary = {
  id: true,
  deliveryNo: true,
  status: true,
  shipDate: true,
  receivedDate: true,
  version: true,
  order: {
    select: {
      id: true,
      orderNo: true,
      customerPo: true,
      salesType: true,
      businessUnitId: true,
      businessUnit: reference,
      customer: reference,
    },
  },
} as const satisfies Prisma.DeliverySelect;

const place = {
  itemId: true,
  locationId: true,
  binId: true,
  lotId: true,
  location: { select: { name: true, warehouseId: true } },
  bin: { select: { code: true } },
  lot: { select: { lotNo: true, sourceLotId: true } },
} as const satisfies Prisma.StockBalanceSelect;

const full = {
  ...summary,
  warehouse: reference,
  vehicle: true,
  notes: true,
  receiverName: true,
  receiptNotes: true,
  createdAt: true,
  creator: { select: { displayName: true } },
  confirmer: { select: { displayName: true } },
  lines: {
    select: {
      id: true,
      orderLineId: true,
      balanceId: true,
      balance: { select: place },
      transitBalanceId: true,
      transitBalance: { select: place },
      qty: true,
      qtyAccepted: true,
      amount: true,
      customerReturnLines: { select: { qty: true } },
      orderLine: {
        select: {
          id: true,
          description: true,
          qty: true,
          overPct: true,
          unitPrice: true,
          uom: { select: { code: true } },
          item: { select: { code: true, itemCategoryId: true } },
        },
      },
    },
    orderBy: { lineNo: 'asc' },
  },
} as const satisfies Prisma.DeliverySelect;

type Row = Prisma.DeliveryGetPayload<{ select: typeof summary }>;
type Full = Prisma.DeliveryGetPayload<{ select: typeof full }>;
type Line = Full['lines'][number];

const sourceOf = ({ id, deliveryNo }: Row) => ({ type: 'SJ', id, no: deliveryNo });

/**
 * Surat jalan. Stoknya dipesan sejak draft, pindah ke lokasi dalam perjalanan saat berangkat, dan
 * keluar saat customer menandatangani. Saat itu juga pendapatan dan HPP diakui (K-16).
 */
@Injectable()
export class DeliveriesService {
  constructor(
    @Inject(DocumentsService) private readonly documents: DocumentsService,
    @Inject(JournalService) private readonly journals: JournalService,
    @Inject(PostingRules) private readonly rules: PostingRules,
    @Inject(ReservationService) private readonly reservations: ReservationService,
    @Inject(StockPostingService) private readonly stock: StockPostingService,
  ) {}

  async list(tx: Tx, ctx: ActorContext, query: ListDeliveriesQuery): Promise<DeliveryPageDto> {
    const { search, status, page, pageSize } = query;
    const contains = { contains: search ?? '', mode: 'insensitive' } as const;
    const where: Prisma.DeliveryWhereInput = {
      order: { businessUnitId: readableBusinessUnits(ctx) },
      ...(status && { status }),
      ...(search && {
        OR: [
          { deliveryNo: contains },
          { order: { orderNo: contains } },
          { order: { customerPo: contains } },
          { order: { customer: { name: contains } } },
        ],
      }),
    };
    const rows = await tx.delivery.findMany({
      where,
      select: summary,
      orderBy: { id: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return { items: rows.map(toRow), total: await tx.delivery.count({ where }) };
  }

  async detail(tx: Tx, ctx: ActorContext, id: string): Promise<DeliveryDetailDto> {
    const row = await tx.delivery.findFirst({
      where: { id, order: { businessUnitId: readableBusinessUnits(ctx) } },
      select: full,
    });
    if (!row) throw documentNotFound();
    const priced = permissionsOf(ctx.roles).includes('sales-price.read');
    return {
      ...toRow(row),
      customerPo: row.order.customerPo,
      weighed: isScrap(row.order),
      businessUnit: row.order.businessUnit,
      warehouse: row.warehouse,
      vehicle: row.vehicle,
      notes: row.notes,
      receiverName: row.receiverName,
      receiptNotes: row.receiptNotes,
      createdBy: row.creator.displayName,
      confirmedBy: row.confirmer?.displayName ?? null,
      createdAt: row.createdAt,
      lines: row.lines.map((line) => ({
        id: line.id,
        description: line.orderLine.description,
        itemCode: line.orderLine.item?.code ?? null,
        lotNo: line.balance?.lot?.lotNo ?? null,
        place: line.balance && placeName(line.balance),
        qty: line.qty.toFixed(),
        uom: line.orderLine.uom.code,
        qtyAccepted: line.qtyAccepted?.toFixed() ?? null,
        qtyReturned: returnedQty(line).toFixed(),
        amount: priced ? (line.amount?.toFixed(2) ?? null) : null,
      })),
      commands: commandsFor(ctx, row),
    };
  }

  /** Stok yang bisa dikirim untuk setiap baris SO yang masih punya sisa, lot terlama lebih dulu. */
  async deliverable(tx: Tx, ctx: ActorContext, orderId: string): Promise<DeliverableDto[]> {
    const order = await tx.salesOrder.findFirst({
      where: { id: orderId, businessUnitId: readableBusinessUnits(ctx) },
      include: {
        lines: {
          include: { uom: true, item: { select: { stockable: true } } },
          orderBy: { lineNo: 'asc' },
        },
      },
    });
    if (!order) throw documentNotFound();
    const sent = await sentQty(tx, orderId);
    const result: DeliverableDto[] = [];
    for (const line of order.lines) {
      const left = limitOf(line).minus(sent.get(line.id) ?? 0);
      if (left.lessThanOrEqualTo(0)) continue;
      const common = {
        orderLineId: line.id,
        description: line.description,
        uom: line.uom.code,
        qtyLeft: left.toFixed(),
      };
      if (!line.item?.stockable) {
        result.push({ ...common, balanceId: null, lotNo: null, place: null, qtyAvailable: null });
        continue;
      }
      const balances = await tx.stockBalance.findMany({
        where: {
          itemId: line.itemId!,
          ownerCustomerId: null,
          location: deliverableFrom(order),
          OR: [{ lotId: null }, { lot: { qualityStatus: 'PASS' } }],
        },
        select: { id: true, qtyOnHand: true, qtyReserved: true, ...place },
        orderBy: [{ lot: { createdAt: 'asc' } }, { id: 'asc' }],
      });
      for (const balance of balances) {
        const available = balance.qtyOnHand.minus(balance.qtyReserved);
        if (available.lessThanOrEqualTo(0)) continue;
        result.push({
          ...common,
          balanceId: balance.id,
          lotNo: balance.lot?.lotNo ?? null,
          place: placeName(balance),
          qtyAvailable: available.toFixed(),
        });
      }
    }
    return result;
  }

  async create(
    tx: Tx,
    ctx: ActorContext,
    { orderId, vehicle, notes, lines }: CreateDeliveryDto,
  ): Promise<CreatedDocumentDto> {
    // Terkunci, supaya dua surat jalan bersamaan tidak memakai sisa yang sama.
    await this.documents.lock(tx, 'sales_order', orderId);
    const order = await tx.salesOrder.findUniqueOrThrow({
      where: { id: orderId },
      include: { lines: { include: { item: { select: { stockable: true } } } } },
    });
    assertCanActIn(ctx, order.businessUnitId);
    if (order.status !== 'CONFIRMED') {
      throw wrongStatus('Surat jalan hanya untuk Sales Order yang sudah dikonfirmasi');
    }
    assertNotClosing(order);
    const sent = await sentQty(tx, orderId);
    for (const { orderLineId, qty } of lines) {
      sent.set(orderLineId, new Decimal(qty).plus(sent.get(orderLineId) ?? 0));
    }
    for (const { orderLineId, balanceId } of lines) {
      const line = order.lines.find(({ id }) => id === orderLineId);
      if (!line) throw invalid('LINE_UNKNOWN', 'Ada baris yang bukan bagian dari Sales Order ini');
      if (Boolean(line.item?.stockable) !== Boolean(balanceId)) {
        throw invalid(
          'BALANCE_REQUIRED',
          `Pilih stok untuk ${line.description}, atau kosongkan untuk jasa`,
        );
      }
      if (sent.get(orderLineId)!.greaterThan(limitOf(line))) {
        throw new ConflictException({
          code: 'DELIVERY_EXCEEDS',
          message: `Qty ${line.description} melebihi sisa Sales Order dan toleransinya`,
        });
      }
    }
    const warehouseId = await this.warehouseOf(tx, order, lines);
    const deliveryNo = await this.documents.nextSalesNumber(tx, ctx, 'DELIVERY', order.salesType);
    const { organizationId } = ctx;
    const { id } = await tx.delivery.create({
      data: {
        organizationId,
        deliveryNo,
        orderId,
        warehouseId,
        vehicle: vehicle ?? null,
        notes: notes ?? null,
        createdBy: ctx.userId,
      },
      select: { id: true },
    });
    await tx.deliveryLine.createMany({
      data: lines.map((line, index) => ({
        ...line,
        balanceId: line.balanceId ?? null,
        organizationId,
        deliveryId: id,
        lineNo: index + 1,
      })),
    });
    const row = await tx.delivery.findUniqueOrThrow({ where: { id }, select: full });
    // Mutu lot dan tempatnya diperiksa sekarang, bukan saat truk sudah menunggu (REQ-18.15).
    const goods = stocked(row, 'balance');
    if (goods.length > 0) {
      await this.stock.check(
        tx,
        ctx,
        isScrap(row.order) ? goods.map(scrapMove) : await this.shipMoves(tx, row),
      );
      await this.reservations.reserve(tx, ctx, sourceOf(row), reserveLines(goods));
    }
    await this.documents.record(tx, ctx, 'delivery', 'created', id, { deliveryNo });
    return { id, docNo: deliveryNo };
  }

  async cancel(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    if (row.status !== 'DRAFT') {
      throw wrongStatus(
        'Yang sudah berangkat dicatat lewat penerimaan customer, juga bila ditolak',
      );
    }
    await this.reservations.release(tx, sourceOf(row));
    await this.setStatus(tx, ctx, id, 'CANCELLED');
  }

  async ship(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    version: number,
    shipDate: string,
  ): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    if (row.status !== 'DRAFT') throw wrongStatus('Surat jalan ini sudah berangkat atau batal');
    if (shipDate > (await today(tx))) {
      throw invalid('DATE_IN_FUTURE', 'Tanggal berangkat tidak boleh lebih dari hari ini');
    }
    // Aval tidak bernilai, jadi tidak lewat lokasi perjalanan yang isinya bernilai.
    const goods = isScrap(row.order) ? [] : stocked(row, 'balance');
    if (goods.length > 0) {
      const moves = await this.shipMoves(tx, row);
      await this.stock.post(tx, ctx, {
        txnDate: shipDate,
        source: sourceOf(row),
        moves,
        reserved: true,
      });
      await this.reservations.consume(tx, sourceOf(row));
      const transit: { line: Line; balanceId: string }[] = [];
      for (const [index, line] of goods.entries()) {
        const { itemId, lotId, to } = moves[index]!;
        const { id: balanceId } = await tx.stockBalance.findFirstOrThrow({
          where: {
            itemId,
            lotId: lotId ?? null,
            locationId: to!.locationId,
            binId: null,
            ownerCustomerId: null,
          },
          select: { id: true },
        });
        transit.push({ line, balanceId });
        await tx.deliveryLine.update({
          where: { id: line.id },
          data: { transitBalanceId: balanceId },
        });
      }
      // Barang di jalan tidak bisa dipakai transfer lain.
      await this.reservations.reserve(
        tx,
        ctx,
        sourceOf(row),
        transit.map(({ line, balanceId }) => ({ balanceId, qty: line.qty.toFixed() })),
      );
    }
    await tx.delivery.update({ where: { id }, data: { shipDate: new Date(shipDate) } });
    await this.setStatus(tx, ctx, id, 'SHIPPED');
  }

  /** Customer menandatangani. Yang tidak diterima kembali ke penahanan sebagai lot tersendiri. */
  async confirm(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    { version, receivedDate, receiverName, notes, lines }: ConfirmDeliveryDto,
  ): Promise<void> {
    const found = await tx.delivery.findUnique({ where: { id }, select: { orderId: true } });
    if (!found) throw documentNotFound();
    // Urutan kuncinya sama dengan pembuatan surat jalan: SO lebih dulu.
    await this.documents.lock(tx, 'sales_order', found.orderId);
    const row = await this.lock(tx, ctx, id, version);
    if (row.status !== 'SHIPPED')
      throw wrongStatus('Hanya yang sudah berangkat yang bisa diterima');
    if (receivedDate > (await today(tx))) {
      throw invalid('DATE_IN_FUTURE', 'Tanggal terima tidak boleh lebih dari hari ini');
    }
    if (new Date(receivedDate) < row.shipDate!) {
      throw invalid('DATE_BEFORE_SHIPPING', 'Tanggal terima tidak boleh sebelum berangkat');
    }
    const accepted = new Map(lines.map((line) => [line.id, new Decimal(line.qtyAccepted)]));
    if (accepted.size !== row.lines.length || row.lines.some((line) => !accepted.has(line.id))) {
      throw invalid('LINES_INVALID', 'Isi qty yang diterima untuk setiap baris');
    }
    const scrap = isScrap(row.order);
    if (scrap) await assertWithinOrder(tx, row, found.orderId, accepted);
    for (const line of row.lines) {
      if (!scrap && accepted.get(line.id)!.greaterThan(line.qty)) {
        throw invalid(
          'ACCEPTED_EXCEEDS',
          `Yang diterima melebihi kiriman ${line.orderLine.description}`,
        );
      }
    }
    if (scrap) await this.handOverScrap(tx, ctx, row, receivedDate, accepted);
    const goods = stocked(row, 'transitBalance');
    if (goods.length > 0) {
      await this.stock.post(tx, ctx, {
        txnDate: receivedDate,
        source: sourceOf(row),
        moves: await this.receiptMoves(tx, row, goods, accepted),
        reserved: true,
      });
      await this.reservations.consume(tx, sourceOf(row));
    }
    const amounts = new Map(
      row.lines.map((line) => [
        line.id,
        lineAmount(accepted.get(line.id)!, line.orderLine.unitPrice).toDecimalPlaces(2),
      ]),
    );
    for (const line of row.lines) {
      await tx.deliveryLine.update({
        where: { id: line.id },
        data: { qtyAccepted: accepted.get(line.id)!, amount: amounts.get(line.id)! },
      });
    }
    const journalId = await this.recogniseRevenue(tx, ctx, row, receivedDate, amounts);
    await tx.delivery.update({
      where: { id },
      data: {
        status: 'CONFIRMED',
        receivedDate: new Date(receivedDate),
        receiverName,
        receiptNotes: notes ?? null,
        journalId,
        confirmedBy: ctx.userId,
        version: { increment: 1 },
      },
    });
    await this.documents.record(tx, ctx, 'delivery', 'confirmed', id, { receiverName });
    await this.closeWhenComplete(tx, ctx, found.orderId);
  }

  private async lock(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<Full> {
    await this.documents.lock(tx, 'delivery', id, version);
    const row = await tx.delivery.findUniqueOrThrow({ where: { id }, select: full });
    assertCanActIn(ctx, row.order.businessUnitId);
    return row;
  }

  private async setStatus(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    status: DeliveryStatus,
  ): Promise<void> {
    await tx.delivery.update({ where: { id }, data: { status, version: { increment: 1 } } });
    await this.documents.record(tx, ctx, 'delivery', status.toLowerCase(), id);
  }

  /** Satu surat jalan berangkat dari satu gudang di BU Sales Order. */
  private async warehouseOf(
    tx: Tx,
    order: {
      businessUnitId: string;
      salesType: string;
      lines: { id: string; itemId: string | null }[];
    },
    lines: DeliveryLineInput[],
  ): Promise<string | null> {
    const goods = lines.filter(({ balanceId }) => balanceId);
    const ids = goods.map(({ balanceId }) => balanceId!);
    const balances = await tx.stockBalance.findMany({
      where: {
        id: { in: ids },
        ownerCustomerId: null,
        location: deliverableFrom(order),
      },
      select: { id: true, itemId: true, location: { select: { warehouseId: true } } },
    });
    for (const { balanceId, orderLineId } of goods) {
      const balance = balances.find(({ id }) => id === balanceId);
      const line = order.lines.find(({ id }) => id === orderLineId);
      if (!balance || balance.itemId !== line?.itemId) {
        throw invalid('BALANCE_UNKNOWN', 'Pilih stok milik kita, item yang dipesan, di BU ini');
      }
    }
    const warehouses = new Set(balances.map(({ location }) => location.warehouseId));
    if (warehouses.size > 1) {
      throw invalid('MIXED_WAREHOUSES', 'Buat surat jalan terpisah untuk setiap gudang');
    }
    return [...warehouses][0] ?? null;
  }

  private async shipMoves(tx: Tx, row: Full): Promise<(StockMove & { txnType: 'TRANSFER_OUT' })[]> {
    const to = await requirePlace(tx, row.warehouse!.id, 'IN_TRANSIT', 'dalam perjalanan');
    return stocked(row, 'balance').map((line) => {
      const { itemId, locationId, binId, lotId } = line.balance!;
      const qty = line.qty.toFixed();
      return { txnType: 'TRANSFER_OUT', itemId, locationId, binId, lotId, qty, to };
    });
  }

  /**
   * Aval diserahkan sebesar berat timbangnya. Bedanya dengan catatan stok menjadi penyesuaian
   * (REQ-23.6). Yang batal diambil tetap di tempatnya.
   */
  private async handOverScrap(
    tx: Tx,
    ctx: ActorContext,
    row: Full,
    txnDate: string,
    accepted: Map<string, Amount>,
  ): Promise<void> {
    await this.reservations.release(tx, sourceOf(row));
    const moves = stocked(row, 'balance').flatMap((line): StockMove[] => {
      const weight = accepted.get(line.id)!;
      if (weight.isZero()) return [];
      const gap = weight.minus(line.qty);
      const move = { ...scrapMove(line), qty: weight.toFixed() };
      if (gap.isZero()) return [move];
      return [
        {
          ...move,
          txnType: gap.isNegative() ? 'COUNT_ADJ_OUT' : 'COUNT_ADJ_IN',
          qty: gap.abs().toFixed(),
          reference: `Selisih timbang ${row.deliveryNo}`,
        },
        move,
      ];
    });
    if (moves.length > 0) await this.stock.post(tx, ctx, { txnDate, source: sourceOf(row), moves });
  }

  private async receiptMoves(
    tx: Tx,
    row: Full,
    goods: Line[],
    accepted: Map<string, Amount>,
  ): Promise<StockMove[]> {
    const moves: StockMove[] = [];
    for (const line of goods) {
      const { itemId, locationId, lotId, lot } = line.transitBalance!;
      const taken = accepted.get(line.id)!;
      const refused = line.qty.minus(taken);
      const common = { itemId, locationId, lotId };
      if (taken.greaterThan(0)) {
        moves.push({ ...common, txnType: 'DELIVERY', qty: taken.toFixed() });
      }
      if (refused.greaterThan(0)) {
        const hold = await requirePlace(tx, row.warehouse!.id, 'HOLD', 'penahanan');
        moves.push({
          ...common,
          txnType: 'TRANSFER_OUT',
          qty: refused.toFixed(),
          // Nomor lotnya maksimal 50 huruf.
          to: { ...hold, heldLotNo: lot && `${lot.lotNo.slice(0, 36)}-R${row.deliveryNo}` },
        });
      }
    }
    return moves;
  }

  /** Sebelum difaktur, pendapatannya menjadi piutang yang belum ditagih. */
  private async recogniseRevenue(
    tx: Tx,
    ctx: ActorContext,
    row: Full,
    date: string,
    amounts: Map<string, Amount>,
  ): Promise<string | null> {
    const { businessUnitId } = row.order;
    const total = totalOf([...amounts.values()]);
    if (total.isZero()) return null;
    const byAccount = new Map<string, Amount>();
    for (const line of row.lines) {
      const amount = amounts.get(line.id)!;
      if (amount.isZero()) continue;
      const accountId = await this.rules.accountFor(tx, {
        purpose: 'REVENUE',
        businessUnitId,
        itemCategoryId: line.orderLine.item?.itemCategoryId,
      });
      byAccount.set(accountId, amount.plus(byAccount.get(accountId) ?? 0));
    }
    const journal = await this.journals.post(tx, ctx, {
      journalDate: date,
      businessUnitId,
      description: `Pendapatan surat jalan ${row.deliveryNo}, SO ${row.order.orderNo}`,
      source: { type: 'DELIVERY', id: row.id },
      lines: [
        {
          accountId: await this.rules.accountFor(tx, { purpose: 'UNBILLED', businessUnitId }),
          businessUnitId,
          debit: total.toFixed(2),
          credit: '0',
        },
        ...[...byAccount].map(([accountId, amount]) => ({
          accountId,
          businessUnitId,
          debit: '0',
          credit: amount.toFixed(2),
        })),
      ],
    });
    return journal.id;
  }

  /** SO yang semua qty-nya sudah diterima customer selesai dengan sendirinya. */
  private async closeWhenComplete(tx: Tx, ctx: ActorContext, orderId: string): Promise<void> {
    const order = await tx.salesOrder.findUniqueOrThrow({
      where: { id: orderId },
      include: { lines: true },
    });
    const accepted = await acceptedQty(tx, orderId);
    const complete = order.lines.every(({ id, qty }) =>
      (accepted.get(id) ?? ZERO).greaterThanOrEqualTo(qty),
    );
    if (!complete || order.status !== 'CONFIRMED' || (await hasOpen(tx, orderId))) return;
    await tx.salesOrder.update({
      where: { id: orderId },
      data: { status: 'CLOSED', version: { increment: 1 } },
    });
    await this.documents.record(tx, ctx, 'sales_order', 'closed', orderId, { automatic: true });
  }
}

/** Aval hanya dari lokasi aval, dan barang lain tidak pernah dari sana. */
const deliverableFrom = (order: {
  businessUnitId: string;
  salesType: string;
}): Prisma.LocationWhereInput => ({
  active: true,
  type: isScrap(order) ? 'AVAL' : { notIn: [...NOT_FOR_USE, 'WIP_STAGING'] },
  warehouse: { businessUnitId: order.businessUnitId },
});

const isScrap = ({ salesType }: { salesType: string }): boolean =>
  salesTypeOf(salesType as SalesType).kind === 'scrap';

const scrapMove = ({ balance, qty }: Line): StockMove => {
  const { itemId, locationId, binId, lotId } = balance!;
  return { txnType: 'DELIVERY', itemId, locationId, binId, lotId, qty: qty.toFixed() };
};

/** Berat timbang boleh lebih dari rencananya, sebatas toleransi kirim SO. */
async function assertWithinOrder(
  tx: Tx,
  row: Full,
  orderId: string,
  weights: Map<string, Amount>,
): Promise<void> {
  const sent = await sentQty(tx, orderId);
  for (const { id, qty, orderLine } of row.lines) {
    sent.set(orderLine.id, sent.get(orderLine.id)!.minus(qty).plus(weights.get(id)!));
  }
  for (const { orderLine } of row.lines) {
    if (sent.get(orderLine.id)!.greaterThan(limitOf(orderLine))) {
      throw new ConflictException({
        code: 'DELIVERY_EXCEEDS',
        message: `Berat ${orderLine.description} melebihi sisa Sales Order dan toleransinya`,
      });
    }
  }
}

/** Qty yang boleh dikirim, termasuk toleransi kirim lebih (K-06). */
const limitOf = ({ qty, overPct }: { qty: Amount; overPct: Amount }): Amount =>
  qty.times(overPct.dividedBy(100).plus(1)).toDecimalPlaces(6, Decimal.ROUND_DOWN);

/** Yang sudah atau akan dikirim per baris SO. Yang ditolak customer bisa dikirim lagi. */
async function sentQty(tx: Tx, orderId: string): Promise<Map<string, Amount>> {
  const rows = await tx.deliveryLine.findMany({
    where: { delivery: { orderId, status: { not: 'CANCELLED' } } },
    select: { orderLineId: true, qty: true, qtyAccepted: true },
  });
  return sums(rows.map((row) => [row.orderLineId, row.qtyAccepted ?? row.qty]));
}

/** Yang sudah diterima customer per baris SO. */
export async function acceptedQty(tx: Tx, orderId: string): Promise<Map<string, Amount>> {
  const rows = await tx.deliveryLine.findMany({
    where: { delivery: { orderId, status: 'CONFIRMED' } },
    select: { orderLineId: true, qtyAccepted: true },
  });
  return sums(rows.map((row) => [row.orderLineId, row.qtyAccepted ?? ZERO]));
}

export const hasOpen = async (tx: Tx, orderId: string): Promise<boolean> =>
  (await tx.delivery.count({ where: { orderId, status: { in: ['DRAFT', 'SHIPPED'] } } })) > 0;

function sums(rows: [string, Amount][]): Map<string, Amount> {
  const result = new Map<string, Amount>();
  for (const [key, qty] of rows) result.set(key, qty.plus(result.get(key) ?? 0));
  return result;
}

const stocked = ({ lines }: Full, at: 'balance' | 'transitBalance') =>
  lines.filter((line) => line[at] !== null);

const reserveLines = (lines: Line[]) =>
  lines.map(({ balanceId, qty }) => ({ balanceId: balanceId!, qty: qty.toFixed() }));

export async function requirePlace(
  tx: Tx,
  warehouseId: string,
  type: 'IN_TRANSIT' | 'HOLD',
  label: string,
): Promise<{ locationId: string; binId: null }> {
  const location = await tx.location.findFirst({
    where: { warehouseId, type, active: true, binControl: false },
    orderBy: { code: 'asc' },
  });
  if (!location) {
    throw new ConflictException({
      code: 'LOCATION_MISSING',
      message: `Gudang ini belum punya lokasi ${label}. Hubungi Master Data.`,
    });
  }
  return { locationId: location.id, binId: null };
}

const placeName = (balance: { location: { name: string }; bin: { code: string } | null }) =>
  balance.bin ? `${balance.location.name}, bin ${balance.bin.code}` : balance.location.name;

export const returnedQty = ({ customerReturnLines }: { customerReturnLines: { qty: Amount }[] }) =>
  customerReturnLines.reduce((sum, { qty }) => sum.plus(qty), ZERO);

const returnable = (line: Line): boolean =>
  line.transitBalanceId !== null && returnedQty(line).lessThan(line.qtyAccepted ?? 0);

function commandsFor(ctx: ActorContext, { status, order, lines }: Full): DeliveryCommand[] {
  if (!ctx.buIds.includes(order.businessUnitId)) return [];
  const permissions = permissionsOf(ctx.roles);
  return [
    ...(status === 'DRAFT' && permissions.includes('delivery.create')
      ? (['cancel', 'ship'] as const)
      : []),
    ...(status === 'SHIPPED' && permissions.includes('delivery.confirm')
      ? (['confirm'] as const)
      : []),
    ...(status === 'CONFIRMED' &&
    permissions.includes('customer-return.create') &&
    lines.some(returnable)
      ? (['return'] as const)
      : []),
  ];
}

const dateOf = (date: Date | null) => date?.toISOString().slice(0, 10) ?? null;

const toRow = (row: Row): DeliveryRowDto => ({
  id: row.id,
  deliveryNo: row.deliveryNo,
  status: row.status as DeliveryStatus,
  order: { id: row.order.id, docNo: row.order.orderNo },
  customer: row.order.customer,
  shipDate: dateOf(row.shipDate),
  receivedDate: dateOf(row.receivedDate),
  version: row.version,
});

const invalid = (code: string, message: string) => new BadRequestException({ code, message });
