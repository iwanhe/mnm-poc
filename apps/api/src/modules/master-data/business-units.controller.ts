import { Body, Controller, Get, Inject, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Actor, RequirePermission } from '../../platform/auth/auth.decorators.js';
import { readableBusinessUnits } from '../../platform/auth/bu-access.js';
import { permissionsOf } from '../../platform/auth/roles.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService } from '../../platform/db/db.service.js';
import { MasterQuery } from '../../platform/http/fields.js';
import { CreateMaster, ListMaster, SetMasterActive, UpdateMaster } from './master-endpoints.js';
import {
  codeTaken,
  MasterRecords,
  matching,
  pageOf,
  stillInUse,
} from './master-records.service.js';
import {
  BusinessUnitDto,
  BusinessUnitPageDto,
  CreateBusinessUnitDto,
  SetActiveDto,
  UpdateNameDto,
} from './organization.dto.js';

/** Business Unit berlaku se-organisasi, jadi pengelolanya tidak perlu ditugaskan di BU itu. */
@ApiTags('master-data')
@Controller('business-units')
export class BusinessUnitsController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(MasterRecords) private readonly records: MasterRecords,
  ) {}

  @Get('readable')
  @RequirePermission('master-data.read')
  @ApiOperation({ operationId: 'listReadableBusinessUnits', summary: 'BU aktif yang boleh dibaca' })
  @ApiOkResponse({ type: [BusinessUnitDto] })
  readable(@Actor() ctx: ActorContext): Promise<BusinessUnitDto[]> {
    return this.db.run(ctx, (tx) =>
      tx.businessUnit.findMany({
        where: { active: true, id: readableBusinessUnits(ctx) },
        select: { id: true, code: true, name: true },
        orderBy: { code: 'asc' },
      }),
    );
  }

  @ListMaster('BusinessUnit', BusinessUnitPageDto)
  list(@Actor() ctx: ActorContext, @Query() query: MasterQuery): Promise<BusinessUnitPageDto> {
    const managesAll = permissionsOf(ctx.roles).includes('master-data.manage');
    const where = { ...matching(query), id: managesAll ? undefined : readableBusinessUnits(ctx) };
    return this.db.run(ctx, async (tx) => ({
      items: await tx.businessUnit.findMany({
        where,
        select: { id: true, code: true, name: true, active: true, version: true },
        ...pageOf(query),
      }),
      total: await tx.businessUnit.count({ where }),
    }));
  }

  @CreateMaster('BusinessUnit')
  create(@Actor() ctx: ActorContext, @Body() body: CreateBusinessUnitDto): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      const [created] = await tx.businessUnit.createManyAndReturn({
        data: { organizationId: ctx.organizationId, ...body },
        select: { id: true },
        skipDuplicates: true,
      });
      if (!created) throw codeTaken(body.code);
      await this.records.record(tx, ctx, 'business_unit', 'created', created.id, { ...body });
    });
  }

  @UpdateMaster('BusinessUnit')
  update(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, name }: UpdateNameDto,
  ): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      await this.records.lock(tx, 'business_unit', id, version);
      await tx.businessUnit.update({
        where: { id },
        data: { name, version: { increment: 1 } },
      });
      await this.records.record(tx, ctx, 'business_unit', 'updated', id, { name });
    });
  }

  @SetMasterActive('BusinessUnit')
  setActive(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, active }: SetActiveDto,
  ): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      await this.records.lock(tx, 'business_unit', id, version);
      if (!active) {
        const where = { businessUnitId: id, active: true };
        if ((await tx.warehouse.count({ where })) || (await tx.department.count({ where }))) {
          throw stillInUse('Business Unit ini masih punya gudang atau departemen yang aktif');
        }
      }
      await this.records.setActive(tx, ctx, 'business_unit', id, active);
    });
  }
}
