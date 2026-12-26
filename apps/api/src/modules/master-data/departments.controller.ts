import { Body, Controller, Inject, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Actor } from '../../platform/auth/auth.decorators.js';
import { assertCanActIn, readableBusinessUnits } from '../../platform/auth/bu-access.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService, type Tx } from '../../platform/db/db.service.js';
import { ReadEndpoint } from '../../platform/http/endpoints.js';
import { CreateMaster, ListMaster, SetMasterActive, UpdateMaster } from './master-endpoints.js';
import { MasterRecords, matching, pageOf } from './master-records.service.js';
import {
  ByBusinessUnitQuery,
  CreateDepartmentDto,
  DepartmentPageDto,
  MyDepartmentDto,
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

  @ReadEndpoint('mine', {
    operationId: 'listMyDepartments',
    summary: 'Departemen tempat user ini boleh mengajukan permintaan',
    permission: 'master-data.read',
    type: [MyDepartmentDto],
  })
  mine(@Actor() ctx: ActorContext): Promise<MyDepartmentDto[]> {
    return this.db.run(ctx, (tx) =>
      tx.department.findMany({
        where: { active: true, users: { some: { userId: ctx.userId } } },
        select: { id: true, code: true, name: true, businessUnitId: true },
        orderBy: { code: 'asc' },
      }),
    );
  }

  @CreateMaster('Department')
  create(@Actor() ctx: ActorContext, @Body() body: CreateDepartmentDto): Promise<void> {
    const data = { ...body, businessUnitId: body.businessUnitId ?? null };
    if (data.businessUnitId) assertCanActIn(ctx, data.businessUnitId);
    return this.db.run(ctx, async (tx) => {
      if (data.businessUnitId) {
        await this.records.requireActive(tx, 'business_unit', data.businessUnitId);
      }
      await this.records.create(tx, ctx, 'department', { ...data }, (row) =>
        tx.department.createManyAndReturn({
          data: row,
          select: { id: true },
          skipDuplicates: true,
        }),
      );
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
      await this.records.update(tx, ctx, 'department', id, { name }, (data) =>
        tx.department.update({ where: { id }, data }),
      );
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
