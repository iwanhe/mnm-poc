import { Body, ConflictException, Controller, Inject, Param, ParseUUIDPipe } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AuditService } from '../../platform/audit/audit.service.js';
import { Actor } from '../../platform/auth/auth.decorators.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService, type Tx } from '../../platform/db/db.service.js';
import { sql, TODAY } from '../../platform/db/sql.js';
import { documentNotFound } from '../../platform/documents/documents.service.js';
import { CommandEndpoint, ReadEndpoint } from '../../platform/http/endpoints.js';
import { CreateFiscalYearDto, FiscalPeriodDto, ReopenPeriodDto } from './finance.dto.js';

const PERMISSION = 'finance-setup.manage';

/** Periode ditutup berurutan dan dibuka lagi dari yang paling akhir. Berlaku untuk semua BU. */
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
      await this.record(tx, ctx, 'year-created', undefined, { year });
    });
  }

  @CommandEndpoint(':id/close', {
    operationId: 'closeFiscalPeriod',
    summary: 'Tutup periode. Jurnal di bulan itu ditolak setelahnya',
    permission: PERMISSION,
  })
  close(@Actor() ctx: ActorContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      const period = await find(tx, id);
      if (!period.canClose) {
        throw new ConflictException({
          code: 'PERIOD_NOT_CLOSABLE',
          message: 'Periode ditutup berurutan, setelah bulannya lewat',
        });
      }
      await this.setStatus(tx, ctx, period, 'CLOSED');
    });
  }

  @CommandEndpoint(':id/reopen', {
    operationId: 'reopenFiscalPeriod',
    summary: 'Buka lagi periode yang terakhir ditutup',
    permission: PERMISSION,
  })
  reopen(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { reason }: ReopenPeriodDto,
  ): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      const period = await find(tx, id);
      if (!period.canReopen) {
        throw new ConflictException({
          code: 'PERIOD_NOT_REOPENABLE',
          message: 'Hanya periode yang terakhir ditutup yang bisa dibuka lagi',
        });
      }
      await this.setStatus(tx, ctx, period, 'OPEN', reason);
    });
  }

  private async setStatus(
    tx: Tx,
    ctx: ActorContext,
    { id, month }: FiscalPeriodDto,
    status: 'OPEN' | 'CLOSED',
    reason?: string,
  ): Promise<void> {
    // Menunggu transaksi yang sedang menulis jurnal di periode ini.
    await tx.fiscalPeriod.update({
      where: { id },
      data: { status, version: { increment: 1 } },
    });
    await this.record(tx, ctx, status === 'OPEN' ? 'reopened' : 'closed', id, {
      month,
      ...(reason && { reason }),
    });
  }

  private record(
    tx: Tx,
    ctx: ActorContext,
    change: string,
    entityId: string | undefined,
    details: Record<string, string | number>,
  ): Promise<void> {
    return this.audit.record(tx, ctx, {
      action: `fiscal_period.${change}`,
      actorUserId: ctx.userId,
      entityType: 'fiscal_period',
      entityId,
      details,
    });
  }
}

/** Satu perubahan kalender pada satu waktu, supaya urutannya tidak bisa dilompati. */
async function lockCalendar(tx: Tx): Promise<void> {
  await tx.$executeRaw`select pg_advisory_xact_lock(hashtext('mbms-fiscal-calendar'))`;
}

async function find(tx: Tx, id: string): Promise<FiscalPeriodDto> {
  await lockCalendar(tx);
  const period = (await periodsOf(tx)).find((row) => row.id === id);
  if (!period) throw documentNotFound();
  return period;
}

function periodsOf(tx: Tx): Promise<FiscalPeriodDto[]> {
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
