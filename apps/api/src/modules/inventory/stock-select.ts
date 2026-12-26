import type { Prisma } from '../../generated/prisma/client.js';
import { readableBusinessUnits } from '../../platform/auth/bu-access.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import type { StockItemDto, StockLotDto } from './stock.dto.js';
import type { LotQualityStatus } from './stock.types.js';

export const reference = { select: { id: true, code: true, name: true } } as const;

export const stockItem = {
  select: { id: true, code: true, name: true, uom: { select: { code: true } } },
} as const;

export const stockLot = { select: { id: true, lotNo: true, qualityStatus: true } } as const;

export const toStockItem = (item: Prisma.ItemGetPayload<typeof stockItem>): StockItemDto => ({
  ...item,
  uom: item.uom.code,
});

/** Isinya dijamin check constraint. */
export const toStockLot = (
  lot: Prisma.ItemLotGetPayload<typeof stockLot> | null,
): StockLotDto | null => lot && { ...lot, qualityStatus: lot.qualityStatus as LotQualityStatus };

/** Lokasi di BU yang boleh dibaca user, dan bila diminta hanya di satu BU. */
export const readableLocation = (
  ctx: ActorContext,
  businessUnitId?: string,
): Prisma.LocationWhereInput => ({
  warehouse: {
    AND: [{ businessUnitId: readableBusinessUnits(ctx) }, businessUnitId ? { businessUnitId } : {}],
  },
});
