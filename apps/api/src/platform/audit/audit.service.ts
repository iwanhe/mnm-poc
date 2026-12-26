import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import type { TenantContext } from '../db/actor-context.js';
import type { Tx } from '../db/db.service.js';

export interface AuditRecord {
  action: string;
  actorUserId?: string | undefined;
  entityType?: string;
  entityId?: string | undefined;
  /** Jangan pernah berisi password, token, atau hash. */
  details?: Prisma.InputJsonObject;
  ip?: string | undefined;
}

@Injectable()
export class AuditService {
  /** Ditulis di transaksi yang sama dengan perubahannya, supaya keduanya tersimpan atau batal. */
  async record(tx: Tx, ctx: TenantContext, record: AuditRecord): Promise<void> {
    await tx.auditEvent.createMany({
      data: {
        ...record,
        organizationId: ctx.organizationId,
        correlationId: ctx.correlationId,
      },
    });
  }
}
