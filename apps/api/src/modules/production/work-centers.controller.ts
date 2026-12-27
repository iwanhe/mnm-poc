import { Body, Controller, Inject, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Actor } from '../../platform/auth/auth.decorators.js';
import { assertCanActIn, readableBusinessUnits } from '../../platform/auth/bu-access.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService, type Tx } from '../../platform/db/db.service.js';
import {
  CreateMaster,
  ListMaster,
  SetMasterActive,
  UpdateMaster,
} from '../master-data/master-endpoints.js';
import {
  MasterRecords,
  matching,
  pageOf,
  stillInUse,
} from '../master-data/master-records.service.js';
import { SetActiveDto } from '../master-data/organization.dto.js';
import {
  CreateWorkCenterDto,
  ListWorkCentersQuery,
  UpdateWorkCenterDto,
  WorkCenterPageDto,
} from './work-centers.dto.js';

@ApiTags('production')
@Controller('work-centers')
export class WorkCentersController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(MasterRecords) private readonly records: MasterRecords,
  ) {}

  @ListMaster('WorkCenter', WorkCenterPageDto)
  list(
    @Actor() ctx: ActorContext,
    @Query() query: ListWorkCentersQuery,
  ): Promise<WorkCenterPageDto> {
    const where = {
      ...matching(query),
      AND: [
        { businessUnitId: readableBusinessUnits(ctx) },
        { businessUnitId: query.businessUnitId },
      ],
    };
    return this.db.run(ctx, async (tx) => ({
      items: await tx.workCenter.findMany({
        where,
        select: {
          id: true,
          code: true,
          name: true,
          active: true,
          version: true,
          businessUnit: { select: { id: true, code: true, name: true } },
        },
        ...pageOf(query),
      }),
      total: await tx.workCenter.count({ where }),
    }));
  }

  @CreateMaster('WorkCenter')
  create(@Actor() ctx: ActorContext, @Body() body: CreateWorkCenterDto): Promise<void> {
    assertCanActIn(ctx, body.businessUnitId);
    return this.db.run(ctx, async (tx) => {
      await this.records.requireActive(tx, 'business_unit', body.businessUnitId);
      await this.records.create(tx, ctx, 'work_center', { ...body }, (row) =>
        tx.workCenter.createManyAndReturn({
          data: row,
          select: { id: true },
          skipDuplicates: true,
        }),
      );
    });
  }

  @UpdateMaster('WorkCenter')
  update(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, ...changes }: UpdateWorkCenterDto,
  ): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      await this.lock(tx, ctx, id, version);
      await this.records.update(tx, ctx, 'work_center', id, { ...changes }, (data) =>
        tx.workCenter.update({ where: { id }, data }),
      );
    });
  }

  @SetMasterActive('WorkCenter')
  setActive(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, active }: SetActiveDto,
  ): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      const businessUnitId = await this.lock(tx, ctx, id, version);
      if (active) {
        await this.records.requireActive(tx, 'business_unit', businessUnitId);
      } else if (
        await tx.recipeOperation.count({
          where: { workCenterId: id, recipeVersion: { status: { not: 'OBSOLETE' } } },
        })
      ) {
        throw stillInUse('Mesin ini masih dipakai recipe yang berlaku atau sedang disiapkan');
      }
      await this.records.setActive(tx, ctx, 'work_center', id, active);
    });
  }

  private async lock(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<string> {
    await this.records.lock(tx, 'work_center', id, version);
    const { businessUnitId } = await tx.workCenter.findUniqueOrThrow({ where: { id } });
    assertCanActIn(ctx, businessUnitId);
    return businessUnitId;
  }
}
