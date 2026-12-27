import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { AuditService } from '../../platform/audit/audit.service.js';
import { assertCanActIn, readableBusinessUnits } from '../../platform/auth/bu-access.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import type { Tx } from '../../platform/db/db.service.js';
import { Decimal } from '../../platform/db/sql.js';
import { today } from '../../platform/documents/documents.service.js';
import type { PageQuery } from '../../platform/http/fields.js';
import { MasterRecords } from '../master-data/master-records.service.js';
import type { CreateWorkRateDto, WorkRatePageDto } from './work-centers.dto.js';

type Amount = InstanceType<typeof Decimal>;

export interface Rates {
  machineRate: InstanceType<typeof Decimal>;
  labourRate: InstanceType<typeof Decimal>;
  overheadRate: InstanceType<typeof Decimal>;
}

@Injectable()
export class WorkRates {
  constructor(
    @Inject(MasterRecords) private readonly records: MasterRecords,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async list(tx: Tx, ctx: ActorContext, query: PageQuery): Promise<WorkRatePageDto> {
    const contains = { contains: query.search ?? '', mode: 'insensitive' } as const;
    const where = {
      workCenter: {
        businessUnitId: readableBusinessUnits(ctx),
        ...(query.search && { OR: [{ code: contains }, { name: contains }] }),
      },
    };
    const rows = await tx.workRate.findMany({
      where,
      include: {
        workCenter: { select: { id: true, code: true, name: true } },
        creator: { select: { displayName: true } },
      },
      orderBy: [{ workCenter: { code: 'asc' } }, { validFrom: 'desc' }, { id: 'desc' }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    });
    const current = await this.current(
      tx,
      rows.map((row) => row.workCenterId),
      await today(tx),
    );
    return {
      items: rows.map((row) => ({
        id: row.id,
        workCenter: row.workCenter,
        validFrom: row.validFrom.toISOString().slice(0, 10),
        machineRate: row.machineRate.toFixed(),
        labourRate: row.labourRate.toFixed(),
        overheadRate: row.overheadRate.toFixed(),
        current: current.get(row.workCenterId)?.id === row.id,
        createdBy: row.creator.displayName,
        createdAt: row.createdAt,
      })),
      total: await tx.workRate.count({ where }),
    };
  }

  async create(
    tx: Tx,
    ctx: ActorContext,
    { workCenterId, validFrom, ...rates }: CreateWorkRateDto,
  ): Promise<void> {
    await this.records.requireActive(tx, 'work_center', workCenterId);
    const { businessUnitId } = await tx.workCenter.findUniqueOrThrow({
      where: { id: workCenterId },
    });
    assertCanActIn(ctx, businessUnitId);
    const { id } = await tx.workRate.create({
      data: {
        ...rates,
        workCenterId,
        validFrom: new Date(validFrom),
        organizationId: ctx.organizationId,
        createdBy: ctx.userId,
      },
      select: { id: true },
    });
    await this.audit.record(tx, ctx, {
      action: 'work_rate.created',
      actorUserId: ctx.userId,
      entityType: 'work_rate',
      entityId: id,
      details: { workCenterId, validFrom, ...rates },
    });
  }

  /** Tarif yang berlaku di satu tanggal. Mesin yang belum punya tarif tidak ada di hasilnya. */
  async current(
    tx: Tx,
    workCenterIds: string[],
    date: string,
  ): Promise<Map<string, Rates & { id: string }>> {
    const rows = await tx.$queryRaw<({ id: string; workCenterId: string } & Rates)[]>`
      select distinct on (work_center_id) id, work_center_id as "workCenterId",
             machine_rate as "machineRate", labour_rate as "labourRate",
             overhead_rate as "overheadRate"
        from production.work_rate
       where work_center_id = any(${workCenterIds}::uuid[]) and valid_from <= ${date}::date
       order by work_center_id, valid_from desc, id desc`;
    return new Map(rows.map((row) => [row.workCenterId, row]));
  }

  /** Jam kerja kali tarif di satu tanggal. Mesin yang belum bertarif berbiaya nol (K-10). */
  async costOf(
    tx: Tx,
    workCenterId: string | null,
    date: string,
    hours: { machineHours: Amount; labourHours: Amount },
  ): Promise<{ machineCost: Amount; labourCost: Amount; overheadCost: Amount }> {
    const rate =
      workCenterId === null
        ? undefined
        : (await this.current(tx, [workCenterId], date)).get(workCenterId);
    const times = (qty: Amount, price: Amount | undefined) =>
      qty.times(price ?? 0).toDecimalPlaces(2);
    return {
      machineCost: times(hours.machineHours, rate?.machineRate),
      labourCost: times(hours.labourHours, rate?.labourRate),
      overheadCost: times(hours.machineHours, rate?.overheadRate),
    };
  }

  /** Seperti `current`, tetapi menolak bila ada mesin yang belum punya tarif. */
  async require(tx: Tx, workCenterIds: string[], date: string): Promise<Map<string, Rates>> {
    const rates = await this.current(tx, workCenterIds, date);
    const missing = workCenterIds.filter((id) => !rates.has(id));
    if (missing.length > 0) {
      const centers = await tx.workCenter.findMany({
        where: { id: { in: missing } },
        orderBy: { code: 'asc' },
      });
      throw new ConflictException({
        code: 'WORK_RATE_MISSING',
        message: `Tarif mesin ${centers.map(({ code }) => code).join(', ')} belum diisi. Hubungi Finance.`,
      });
    }
    return rates;
  }
}
