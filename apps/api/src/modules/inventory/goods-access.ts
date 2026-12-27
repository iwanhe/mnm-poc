import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { assertCanActIn, readableBusinessUnits } from '../../platform/auth/bu-access.js';
import { type Permission, permissionsOf } from '../../platform/auth/roles.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import type { Tx } from '../../platform/db/db.service.js';
import { documentNotFound } from '../../platform/documents/documents.service.js';

/**
 * Permintaan barang, peminjaman tools, dan PR terlihat oleh pengajunya, anggota departemennya,
 * dan pemegang hak `all` di BU gudangnya.
 */
export function readableGoods(ctx: ActorContext, all: Permission) {
  const own = {
    OR: [{ requestedBy: ctx.userId }, { department: { users: { some: { userId: ctx.userId } } } }],
  };
  const readsAll = permissionsOf(ctx.roles).includes(all);
  return { own, units: readsAll ? { businessUnitId: readableBusinessUnits(ctx) } : null };
}

export function assertRequester(ctx: ActorContext, requestedBy: string): void {
  if (requestedBy !== ctx.userId) {
    throw new ForbiddenException({
      code: 'NOT_REQUESTER',
      message: 'Hanya pembuat dokumen yang bisa melakukan ini',
    });
  }
}

/** Approver pengganti boleh membuka dokumen di luar departemennya selama gilirannya memutuskan. */
export function assertReadable(visible: boolean, decidableStepId: string | null): void {
  if (!visible && !decidableStepId) throw documentNotFound();
}

/** Gudang aktif di BU departemen pengaju. */
export async function requireWarehouse(
  tx: Tx,
  ctx: ActorContext,
  department: { businessUnitId: string | null },
  warehouseId: string,
) {
  const warehouse = await tx.warehouse.findUnique({ where: { id: warehouseId } });
  if (!warehouse?.active) throw invalid('WAREHOUSE_UNKNOWN', 'Gudang tidak dikenal atau nonaktif');
  assertCanActIn(ctx, warehouse.businessUnitId);
  if (department.businessUnitId && department.businessUnitId !== warehouse.businessUnitId) {
    throw invalid(
      'WAREHOUSE_UNIT_MISMATCH',
      'Gudangnya harus di BU departemen. Untuk barang di BU lain, minta gudang mentransfernya.',
    );
  }
  return warehouse;
}

/** Nomor dokumen memuat kode BU, jadi BU-nya tidak bisa berubah. */
export function assertSameUnit(before: string, after: string): void {
  if (before !== after) {
    throw invalid('WAREHOUSE_UNIT_FIXED', 'Gudang hanya bisa diganti di BU yang sama');
  }
}

export async function requireStockItems(
  tx: Tx,
  lines: { itemId: string }[],
  allowServices = false,
): Promise<void> {
  const itemIds = lines.map((line) => line.itemId);
  if (new Set(itemIds).size !== itemIds.length) {
    throw invalid('ITEM_DUPLICATE', 'Item yang sama cukup ditulis di satu baris');
  }
  const found = await tx.item.count({
    where: { id: { in: itemIds }, active: true, ...(!allowServices && { stockable: true }) },
  });
  if (found !== itemIds.length) {
    throw invalid('ITEM_NOT_STOCKABLE', 'Ada item yang bukan item stok atau tidak aktif');
  }
}

const invalid = (code: string, message: string) => new BadRequestException({ code, message });
