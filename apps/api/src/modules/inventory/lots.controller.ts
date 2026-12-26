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
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService, type Tx } from '../../platform/db/db.service.js';
import { documentNotFound, DocumentsService } from '../../platform/documents/documents.service.js';
import { CommandEndpoint, ReadEndpoint } from '../../platform/http/endpoints.js';
import {
  ChangeLotStatusDto,
  ListLotsQuery,
  LotDetailDto,
  type LotDto,
  LotPageDto,
} from './stock.dto.js';
import { readableLocation, stockItem, toStockItem } from './stock-select.js';
import type { LotQualityStatus } from './stock.types.js';

const summary = {
  id: true,
  lotNo: true,
  qualityStatus: true,
  createdAt: true,
  version: true,
  item: stockItem,
} as const;

@ApiTags('stock')
@Controller('lots')
export class LotsController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(DocumentsService) private readonly documents: DocumentsService,
  ) {}

  @ReadEndpoint('', {
    operationId: 'listLots',
    summary: 'Lot yang pernah disimpan di BU user',
    permission: 'stock.read',
    type: LotPageDto,
  })
  list(@Actor() ctx: ActorContext, @Query() query: ListLotsQuery): Promise<LotPageDto> {
    const { search, status, itemId, page, pageSize } = query;
    const contains = { contains: search ?? '', mode: 'insensitive' } as const;
    const where: Prisma.ItemLotWhereInput = {
      ...readable(ctx),
      ...(status && { qualityStatus: status }),
      ...(itemId && { itemId }),
      ...(search && {
        OR: [{ lotNo: contains }, { item: { OR: [{ code: contains }, { name: contains }] } }],
      }),
    };
    return this.db.run(ctx, async (tx) => {
      const rows = await tx.itemLot.findMany({
        where,
        select: summary,
        orderBy: { id: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      });
      return {
        items: await withQty(tx, ctx, rows),
        total: await tx.itemLot.count({ where }),
      };
    });
  }

  @ReadEndpoint(':id', {
    operationId: 'getLot',
    summary: 'Lot beserta riwayat status mutunya',
    permission: 'stock.read',
    type: LotDetailDto,
  })
  detail(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<LotDetailDto> {
    return this.db.run(ctx, async (tx) => {
      const row = await tx.itemLot.findFirst({
        where: { id, ...readable(ctx) },
        select: {
          ...summary,
          lotStatusChanges: {
            include: { changer: { select: { displayName: true } } },
            orderBy: { id: 'desc' },
          },
        },
      });
      if (!row) throw documentNotFound();
      const { lotStatusChanges, ...lot } = row;
      const [dto] = await withQty(tx, ctx, [lot]);
      return {
        ...dto!,
        history: lotStatusChanges.map((change) => ({
          oldStatus: change.oldStatus as LotQualityStatus,
          newStatus: change.newStatus as LotQualityStatus,
          note: change.note,
          changedBy: change.changer.displayName,
          createdAt: change.createdAt,
        })),
      };
    });
  }

  @CommandEndpoint(':id/status', {
    operationId: 'changeLotStatus',
    summary: 'Ubah status mutu lot (REQ-5.9)',
    permission: 'lot-quality.update',
  })
  changeStatus(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, status, note }: ChangeLotStatusDto,
  ): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      await this.documents.lock(tx, 'item_lot', id, version);
      const { qualityStatus } = await tx.itemLot.findUniqueOrThrow({ where: { id } });
      // Status berlaku untuk seluruh lot, jadi QC harus bertugas di semua BU yang menyimpannya.
      const units = await tx.warehouse.findMany({
        where: {
          locations: { some: { stockBalances: { some: { lotId: id, qtyOnHand: { gt: 0 } } } } },
        },
        select: { businessUnitId: true },
      });
      for (const { businessUnitId } of units) assertCanActIn(ctx, businessUnitId);
      if (qualityStatus === status) {
        throw new ConflictException({
          code: 'STATUS_UNCHANGED',
          message: 'Lot ini sudah berstatus itu',
        });
      }
      await tx.itemLot.update({
        where: { id },
        data: { qualityStatus: status, version: { increment: 1 } },
      });
      await tx.lotStatusChange.create({
        data: {
          organizationId: ctx.organizationId,
          lotId: id,
          oldStatus: qualityStatus,
          newStatus: status,
          note: note ?? null,
          changedBy: ctx.userId,
        },
      });
    });
  }
}

const readable = (ctx: ActorContext): Prisma.ItemLotWhereInput => ({
  stockBalances: { some: { location: readableLocation(ctx) } },
});

type LotRow = Prisma.ItemLotGetPayload<{ select: typeof summary }>;

async function withQty(tx: Tx, ctx: ActorContext, rows: LotRow[]): Promise<LotDto[]> {
  const sums = await tx.stockBalance.groupBy({
    by: ['lotId'],
    where: { lotId: { in: rows.map((row) => row.id) }, location: readableLocation(ctx) },
    _sum: { qtyOnHand: true },
  });
  const qty = new Map(sums.map((row) => [row.lotId, row._sum.qtyOnHand?.toFixed() ?? '0']));
  return rows.map((row) => ({
    ...row,
    item: toStockItem(row.item),
    qualityStatus: row.qualityStatus as LotQualityStatus,
    qtyOnHand: qty.get(row.id) ?? '0',
  }));
}
