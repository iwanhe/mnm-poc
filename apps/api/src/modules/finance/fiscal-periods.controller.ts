import { Body, ConflictException, Controller, Inject } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AuditService } from '../../platform/audit/audit.service.js';
import { Actor } from '../../platform/auth/auth.decorators.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService, type Tx } from '../../platform/db/db.service.js';
import { sql, TODAY } from '../../platform/db/sql.js';
import { CommandEndpoint, ReadEndpoint } from '../../platform/http/endpoints.js';
import { CreateFiscalYearDto, FiscalPeriodDto } from './finance.dto.js';

const PERMISSION = 'finance-setup.manage';

/** Berlaku untuk semua BU. Penutupannya ada di `PeriodClosing`. */
@ApiTags('finance')
@Controller('fiscal-periods')
export class FiscalPeriodsController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  @ReadEndpoint('', {
    operationId: 'listFiscalPeriods',
    summary: 'Semua periode, dari yang terbaru',
    permission: 'finance.read',
    type: [FiscalPeriodDto],
  })
  list(@Actor() ctx: ActorContext): Promise<FiscalPeriodDto[]> {
    return this.db.run(ctx, periodsOf);
  }

  @CommandEndpoint('', {
    operationId: 'createFiscalYear',
    summary: 'Membuka 12 periode untuk satu tahun',
    permission: PERMISSION,
  })
  createYear(@Actor() ctx: ActorContext, @Body() { year }: CreateFiscalYearDto): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      await lockCalendar(tx);
      const last = await tx.fiscalPeriod.findFirst({ orderBy: { month: 'desc' } });
      const expected = last && last.month.getUTCFullYear() + 1;
      if (expected && expected !== year) {
        throw new ConflictException({
          code: 'FISCAL_YEAR_ORDER',
          message: `Tahun berikutnya yang bisa dibuka adalah ${expected}`,
        });
      }
      await tx.fiscalPeriod.createMany({
        data: Array.from({ length: 12 }, (_, month) => ({
          organizationId: ctx.organizationId,
          month: new Date(Date.UTC(year, month)),
        })),
      });
      await this.audit.record(tx, ctx, {
        action: 'fiscal_period.year-created',
        actorUserId: ctx.userId,
        entityType: 'fiscal_period',
        details: { year },
      });
    });
  }
}

/** Satu perubahan kalender pada satu waktu, supaya urutannya tidak bisa dilompati. */
export async function lockCalendar(tx: Tx): Promise<void> {
  await tx.$executeRaw`select pg_advisory_xact_lock(hashtext('mbms-fiscal-calendar'))`;
}

export function periodsOf(tx: Tx): Promise<FiscalPeriodDto[]> {
  return tx.$queryRaw<FiscalPeriodDto[]>(sql`
    select p.id, p.month::text as month, p.status,
           (select count(*)::int from finance.journal j
             where j.organization_id = p.organization_id and j.fiscal_period_id = p.id)
             as "journalCount",
           p.status = 'OPEN' and p.month + interval '1 month' <= ${TODAY}
             and p.month = min(p.month) filter (where p.status = 'OPEN') over () as "canClose",
           p.status = 'CLOSED'
             and p.month = max(p.month) filter (where p.status = 'CLOSED') over () as "canReopen"
      from finance.fiscal_period p
     order by p.month desc`);
}
