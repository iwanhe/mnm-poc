import { ForbiddenException } from '@nestjs/common';
import type { ActorContext } from '../db/actor-context.js';
import { readsAllBusinessUnits } from './roles.js';

/** Filter id Business Unit yang boleh dibaca, untuk `where` Prisma. Undefined = semua BU. */
export function readableBusinessUnits(ctx: ActorContext): { in: string[] } | undefined {
  return readsAllBusinessUnits(ctx.roles) ? undefined : { in: [...ctx.buIds] };
}

/** Dipanggil sebelum setiap perubahan data milik satu BU, termasuk approval. */
export function assertCanActIn(ctx: ActorContext, businessUnitId: string): void {
  if (!ctx.buIds.includes(businessUnitId)) {
    throw new ForbiddenException({
      code: 'BU_FORBIDDEN',
      message: 'Anda tidak ditugaskan di Business Unit ini',
    });
  }
}
