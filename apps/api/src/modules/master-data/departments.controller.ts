import { Body, Controller, Inject, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Actor } from '../../platform/auth/auth.decorators.js';
import { assertCanActIn, readableBusinessUnits } from '../../platform/auth/bu-access.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService, type Tx } from '../../platform/db/db.service.js';
import { CreateMaster, ListMaster, SetMasterActive, UpdateMaster } from './master-endpoints.js';
import { codeTaken, MasterRecords, matching, pageOf } from './master-records.service.js';
import {
  ByBusinessUnitQuery,
  CreateDepartmentDto,
  DepartmentPageDto,
  SetActiveDto,
  UpdateNameDto,
} from './organization.dto.js';

/** Departemen tanpa BU dipakai bersama; semua pengelola master boleh mengubahnya. */
@ApiTags('master-data')
@Controller('departments')
export class DepartmentsController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(MasterRecords) private readonly records: MasterRecords,
  ) {}

  @ListMaster('Department', DepartmentPageDto)
  list(
    @Actor() ctx: ActorContext,
    @Query() query: ByBusinessUnitQuery,
  ): Promise<DepartmentPageDto> {
    const readable = readableBusinessUnits(ctx);
    const where = {
      AND: [
        matching(query),
        readable ? { OR: [{ businessUnitId: null }, { businessUnitId: readable }] } : {},
        query.businessUnitId ? { businessUnitId: query.businessUnitId } : {},
      ],
    };
    return this.db.run(ctx, async (tx) => ({
      items: await tx.department.findMany({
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
      total: await tx.department.count({ where }),
    }));
  }

  @CreateMaster('Department')
  create(@Actor() ctx: ActorContext, @Body() body: CreateDepartmentDto): Promise<void> {
    const data = { ...body, businessUnitId: body.businessUnitId ?? null };
    if (data.businessUnitId) assertCanActIn(ctx, data.businessUnitId);
    return this.db.run(ctx, async (tx) => {
      if (data.businessUnitId) {
        await this.records.requireActive(tx, 'business_unit', data.businessUnitId);
      }
      const [created] = await tx.department.createManyAndReturn({
        data: { organizationId: ctx.organizationId, ...data },
        select: { id: true },
        skipDuplicates: true,
      });
      if (!created) throw codeTaken(body.code);
      await this.records.record(tx, ctx, 'department', 'created', created.id, data);
    });
  }

  @UpdateMaster('Department')
  update(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, name }: UpdateNameDto,
  ): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      await this.lock(tx, ctx, id, version);
      await tx.department.update({ where: { id }, data: { name, version: { increment: 1 } } });
      await this.records.record(tx, ctx, 'department', 'updated', id, { name });
    });
  }

  @SetMasterActive('Department')
  setActive(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, active }: SetActiveDto,
  ): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      const businessUnitId = await this.lock(tx, ctx, id, version);
      if (active && businessUnitId) {
        await this.records.requireActive(tx, 'business_unit', businessUnitId);
      }
      await this.records.setActive(tx, ctx, 'department', id, active);
    });
  }

  private async lock(tx: Tx, ctx: ActorContext, id: string, version: number) {
    await this.records.lock(tx, 'department', id, version);
    const { businessUnitId } = await tx.department.findUniqueOrThrow({ where: { id } });
    if (businessUnitId) assertCanActIn(ctx, businessUnitId);
    return businessUnitId;
  }
}
