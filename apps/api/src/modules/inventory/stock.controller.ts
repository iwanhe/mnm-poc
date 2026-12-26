import {
  Body,
  ConflictException,
  Controller,
  Inject,
  Param,
  ParseUUIDPipe,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Prisma } from '../../generated/prisma/client.js';
import { Actor } from '../../platform/auth/auth.decorators.js';
import { assertCanActIn } from '../../platform/auth/bu-access.js';
import { permissionsOf } from '../../platform/auth/roles.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService } from '../../platform/db/db.service.js';
import { documentNotFound, today } from '../../platform/documents/documents.service.js';
import { CreateEndpoint, ReadEndpoint } from '../../platform/http/endpoints.js';
import { IdempotencyKey } from '../../platform/idempotency/idempotency-key.decorator.js';
import { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import {
  CreatedTransactionDto,
  CreateMiscTransactionDto,
  ListStockBalancesQuery,
  ListStockTransactionsQuery,
  ReverseTransactionDto,
  StockBalancePageDto,
  StockTransactionPageDto,
} from './stock.dto.js';
import { StockPostingService } from './stock-posting.service.js';
import {
  readableLocation,
  reference,
  stockItem,
  stockLot,
  toStockItem,
  toStockLot,
} from './stock-select.js';
import type { StockTxnType } from './stock.types.js';

const where = {
  item: stockItem,
  location: {
    select: {
      id: true,
      code: true,
      name: true,
      warehouse: { select: { businessUnit: reference } },
    },
  },
  bin: { select: { id: true, code: true } },
  lot: stockLot,
  ownerCustomer: reference,
} as const;

@ApiTags('stock')
@Controller()
export class StockController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(StockPostingService) private readonly stock: StockPostingService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @ReadEndpoint('stock-balances', {
    operationId: 'listStockBalances',
    summary: 'Saldo per lokasi, bin, item, lot, dan pemilik; yang kosong tidak ditampilkan',
    permission: 'stock.read',
    type: StockBalancePageDto,
  })
  balances(
    @Actor() ctx: ActorContext,
    @Query() query: ListStockBalancesQuery,
  ): Promise<StockBalancePageDto> {
    const { search, businessUnitId, locationId, itemId, customerOwned, page, pageSize } = query;
    const contains = { contains: search ?? '', mode: 'insensitive' } as const;
    const filter: Prisma.StockBalanceWhereInput = {
      qtyOnHand: { gt: 0 },
      location: readableLocation(ctx, businessUnitId),
      ...(locationId && { locationId }),
      ...(itemId && { itemId }),
      ...(customerOwned !== undefined && {
        ownerCustomerId: customerOwned ? { not: null } : null,
      }),
      ...(search && {
        OR: [
          { item: { OR: [{ code: contains }, { name: contains }] } },
          { lot: { lotNo: contains } },
        ],
      }),
    };
    return this.db.run(ctx, async (tx) => {
      const rows = await tx.stockBalance.findMany({
        where: filter,
        select: { id: true, qtyOnHand: true, ...where },
        orderBy: [{ item: { code: 'asc' } }, { location: { code: 'asc' } }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      });
      return {
        items: rows.map((row) => ({ ...keyOf(row), qtyOnHand: row.qtyOnHand.toFixed() })),
        total: await tx.stockBalance.count({ where: filter }),
      };
    });
  }

  @ReadEndpoint('stock-transactions', {
    operationId: 'listStockTransactions',
    summary: 'Ledger stok dari yang terbaru',
    permission: 'stock.read',
    type: StockTransactionPageDto,
  })
  transactions(
    @Actor() ctx: ActorContext,
    @Query() query: ListStockTransactionsQuery,
  ): Promise<StockTransactionPageDto> {
    const { search, type, businessUnitId, from, to, page, pageSize } = query;
    const contains = { contains: search ?? '', mode: 'insensitive' } as const;
    const filter: Prisma.StockLedgerWhereInput = {
      location: readableLocation(ctx, businessUnitId),
      ...(type && { txnType: type }),
      txnDate: { ...(from && { gte: new Date(from) }), ...(to && { lte: new Date(to) }) },
      ...(search && {
        OR: [
          { txnNo: contains },
          { reference: contains },
          { lot: { lotNo: contains } },
          { item: { OR: [{ code: contains }, { name: contains }] } },
        ],
      }),
    };
    const permissions = permissionsOf(ctx.roles);
    const seesValue = permissions.includes('stock-value.read');
    const posts = permissions.includes('stock.post');
    return this.db.run(ctx, async (tx) => {
      const rows = await tx.stockLedger.findMany({
        where: filter,
        select: {
          id: true,
          txnNo: true,
          txnType: true,
          txnDate: true,
          qty: true,
          value: true,
          reasonCode: reference,
          reference: true,
          sourceType: true,
          createdAt: true,
          creator: { select: { displayName: true } },
          reversals: { select: { id: true }, take: 1 },
          ...where,
        },
        orderBy: { id: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      });
      return {
        items: rows.map((row) => ({
          ...keyOf(row),
          txnNo: row.txnNo,
          txnType: row.txnType as StockTxnType,
          txnDate: row.txnDate.toISOString().slice(0, 10),
          qty: row.qty.toFixed(),
          value: seesValue ? row.value.toFixed(2) : null,
          reasonCode: row.reasonCode,
          reference: row.reference,
          createdBy: row.creator.displayName,
          createdAt: row.createdAt,
          reversible:
            posts &&
            isManual(row) &&
            row.reversals.length === 0 &&
            ctx.buIds.includes(row.location.warehouse.businessUnit.id),
        })),
        total: await tx.stockLedger.count({ where: filter }),
      };
    });
  }

  @CreateEndpoint('stock-transactions', {
    operationId: 'createMiscTransaction',
    summary: 'Barang masuk atau keluar lain-lain, dengan kode alasan (REQ-5.4)',
    permission: 'stock.post',
    type: CreatedTransactionDto,
  })
  create(
    @Actor() ctx: ActorContext,
    @IdempotencyKey() key: string,
    @Body() { txnDate, ...move }: CreateMiscTransactionDto,
  ): Promise<CreatedTransactionDto> {
    const command = { operation: 'stock.misc', key, request: { txnDate, ...move } };
    return this.db.run(ctx, (tx) =>
      this.idempotency.run(tx, ctx, command, async () => {
        const location = await tx.location.findUnique({
          where: { id: move.locationId },
          select: { warehouse: { select: { businessUnitId: true } } },
        });
        if (location) assertCanActIn(ctx, location.warehouse.businessUnitId);
        const [posted] = await this.stock.post(tx, ctx, { txnDate, moves: [move] });
        return { id: posted!.id, txnNo: posted!.txnNo };
      }),
    );
  }

  @CreateEndpoint('stock-transactions/:id/reverse', {
    operationId: 'reverseMiscTransaction',
    summary: 'Membalik transaksi lain-lain bertanggal hari ini. Dokumen lain dibalik dari modulnya',
    permission: 'stock.post',
    type: CreatedTransactionDto,
  })
  reverse(
    @Actor() ctx: ActorContext,
    @IdempotencyKey() key: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { reason }: ReverseTransactionDto,
  ): Promise<CreatedTransactionDto> {
    const command = { operation: 'stock.reverse', key, request: { id, reason } };
    return this.db.run(ctx, (tx) =>
      this.idempotency.run(tx, ctx, command, async () => {
        const row = await tx.stockLedger.findUnique({ where: { id } });
        if (!row) throw documentNotFound();
        assertCanActIn(ctx, row.businessUnitId);
        if (!isManual(row)) {
          throw new ConflictException({
            code: 'NOT_REVERSIBLE',
            message: 'Hanya barang masuk dan keluar lain-lain yang bisa dibalik dari sini',
          });
        }
        const [posted] = await this.stock.reverse(tx, ctx, {
          txnDate: await today(tx),
          reference: reason,
          entries: [{ ledgerId: id }],
        });
        return { id: posted!.id, txnNo: posted!.txnNo };
      }),
    );
  }
}

/** Dicatat langsung oleh gudang, bukan bagian dari dokumen lain. */
const isManual = (row: { txnType: string; sourceType: string | null }) =>
  row.sourceType === null && (row.txnType === 'MISC_IN' || row.txnType === 'MISC_OUT');

function keyOf(row: { id: string } & Prisma.StockBalanceGetPayload<{ select: typeof where }>) {
  const { warehouse, ...location } = row.location;
  return {
    id: row.id,
    item: toStockItem(row.item),
    businessUnit: warehouse.businessUnit,
    location,
    bin: row.bin,
    lot: toStockLot(row.lot),
    owner: row.ownerCustomer,
  };
}
