import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { ActorContext } from '../db/actor-context.js';
import type { Tx } from '../db/db.service.js';
import { TODAY } from '../db/sql.js';
import type { CandidateDto, CreateDelegationDto, DelegationDto } from './approvals.dto.js';

@Injectable()
export class DelegationService {
  constructor(@Inject(AuditService) private readonly audit: AuditService) {}

  /** Yang diberikan atau diterima user ini, dan belum lewat. */
  list(tx: Tx, ctx: ActorContext): Promise<DelegationDto[]> {
    return tx.$queryRaw<DelegationDto[]>`
      select d.id, a.display_name as "delegator", b.display_name as "delegate",
             d.delegator_id = ${ctx.userId}::uuid as "givenByMe",
             d.starts_on::text as "startsOn", d.ends_on::text as "endsOn"
        from workflow.approval_delegation d
        join core.app_user a on a.organization_id = d.organization_id and a.id = d.delegator_id
        join core.app_user b on b.organization_id = d.organization_id and b.id = d.delegate_id
       where ${ctx.userId}::uuid in (d.delegator_id, d.delegate_id)
         and d.revoked_at is null and d.ends_on >= ${TODAY}
       order by d.starts_on, d.id`;
  }

  /** User aktif yang punya semua role dan BU milik user ini. */
  candidates(tx: Tx, ctx: ActorContext, id?: string): Promise<CandidateDto[]> {
    return tx.appUser.findMany({
      where: {
        active: true,
        id: { not: ctx.userId, ...(id && { equals: id }) },
        AND: [
          ...ctx.roles.map((roleCode) => ({ roles: { some: { roleCode } } })),
          ...ctx.buIds.map((businessUnitId) => ({ buScopes: { some: { businessUnitId } } })),
        ],
      },
      select: { id: true, displayName: true },
      orderBy: { displayName: 'asc' },
    });
  }

  async create(tx: Tx, ctx: ActorContext, input: CreateDelegationDto): Promise<void> {
    const { delegateId, startsOn, endsOn } = input;
    const [period] = await tx.$queryRaw<{ valid: boolean }[]>`
      select ${startsOn}::date >= ${TODAY} and ${endsOn}::date >= ${startsOn}::date as valid`;
    if (!period!.valid) {
      throw new BadRequestException({
        code: 'PERIOD_INVALID',
        message: 'Tanggal mulai paling cepat hari ini, dan tanggal selesai tidak boleh sebelumnya',
      });
    }
    const [delegate] = await this.candidates(tx, ctx, delegateId);
    if (!delegate) {
      throw new BadRequestException({
        code: 'DELEGATE_INVALID',
        message: 'Pengganti harus user aktif dengan role dan Business Unit yang sama',
      });
    }

    // Mengunci user pemberi, supaya dua penunjukan bersamaan tidak lolos dari pemeriksaan.
    await tx.$executeRaw`select 1 from core.app_user where id = ${ctx.userId}::uuid for update`;
    const [overlap] = await tx.$queryRaw<{ id: string }[]>`
      select id from workflow.approval_delegation
       where delegator_id = ${ctx.userId}::uuid and revoked_at is null
         and starts_on <= ${endsOn}::date and ends_on >= ${startsOn}::date
       limit 1`;
    if (overlap) {
      throw new ConflictException({
        code: 'DELEGATION_OVERLAP',
        message: 'Sudah ada pengganti di rentang tanggal itu. Batalkan dulu yang lama.',
      });
    }

    const { id } = await tx.approvalDelegation.create({
      data: {
        organizationId: ctx.organizationId,
        delegatorId: ctx.userId,
        delegateId,
        startsOn: new Date(startsOn),
        endsOn: new Date(endsOn),
      },
      select: { id: true },
    });
    await this.record(tx, ctx, 'approval.delegation_created', id, { delegateId, startsOn, endsOn });
  }

  async revoke(tx: Tx, ctx: ActorContext, id: string): Promise<void> {
    const { count } = await tx.approvalDelegation.updateMany({
      where: { id, delegatorId: ctx.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (count === 0) {
      throw new NotFoundException({
        code: 'DELEGATION_NOT_FOUND',
        message: 'Penunjukan pengganti tidak ditemukan atau sudah dibatalkan',
      });
    }
    await this.record(tx, ctx, 'approval.delegation_revoked', id);
  }

  private record(
    tx: Tx,
    ctx: ActorContext,
    action: string,
    entityId: string,
    details: Record<string, string> = {},
  ): Promise<void> {
    return this.audit.record(tx, ctx, {
      action,
      actorUserId: ctx.userId,
      entityType: 'approval_delegation',
      entityId,
      details,
    });
  }
}
