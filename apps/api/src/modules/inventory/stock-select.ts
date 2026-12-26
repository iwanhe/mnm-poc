import type { Prisma } from '../../generated/prisma/client.js';
import { readableBusinessUnits } from '../../platform/auth/bu-access.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import type { StockBalanceDto, StockItemDto, StockLotDto } from './stock.dto.js';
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

/** Tempat dan pemilik stok, sama untuk saldo dan ledger. */
export const stockKey = {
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

export const stockBalance = {
  id: true,
  qtyOnHand: true,
  qtyReserved: true,
  ...stockKey,
} as const;

export function keyOf(
  row: { id: string } & Prisma.StockBalanceGetPayload<{ select: typeof stockKey }>,
) {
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

export function toBalance(
  row: Prisma.StockBalanceGetPayload<{ select: typeof stockBalance }>,
): StockBalanceDto {
  const usable = !row.lot || row.lot.qualityStatus === 'PASS';
  return {
    ...keyOf(row),
    qtyOnHand: row.qtyOnHand.toFixed(),
    qtyAvailable: usable ? row.qtyOnHand.minus(row.qtyReserved).toFixed() : '0',
  };
}
