import { ForbiddenException } from '@nestjs/common';
import { readableBusinessUnits } from '../../platform/auth/bu-access.js';
import { permissionsOf } from '../../platform/auth/roles.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { documentNotFound } from '../../platform/documents/documents.service.js';

/**
 * Permintaan barang dan peminjaman tools terlihat oleh pengajunya, anggota departemennya, dan
 * gudang, Finance, Direktur, serta Auditor di BU gudangnya.
 */
export function readableGoods(ctx: ActorContext) {
  const own = {
    OR: [{ requestedBy: ctx.userId }, { department: { users: { some: { userId: ctx.userId } } } }],
  };
  const all = permissionsOf(ctx.roles).includes('goods-request-all.read');
  return { own, units: all ? { businessUnitId: readableBusinessUnits(ctx) } : null };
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
