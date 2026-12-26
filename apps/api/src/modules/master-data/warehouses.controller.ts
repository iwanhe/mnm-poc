import { Body, Controller, Inject, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Actor } from '../../platform/auth/auth.decorators.js';
import { assertCanActIn, readableBusinessUnits } from '../../platform/auth/bu-access.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService, type Tx } from '../../platform/db/db.service.js';
import { CreateMaster, ListMaster, SetMasterActive, UpdateMaster } from './master-endpoints.js';
import {
  codeTaken,
  MasterRecords,
  matching,
  pageOf,
  stillInUse,
} from './master-records.service.js';
import {
  ByBusinessUnitQuery,
  CreateWarehouseDto,
  SetActiveDto,
  UpdateWarehouseDto,
  WarehousePageDto,
} from './organization.dto.js';

@ApiTags('master-data')
@Controller('warehouses')
export class WarehousesController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(MasterRecords) private readonly records: MasterRecords,
  ) {}

  @ListMaster('Warehouse', WarehousePageDto)
  list(@Actor() ctx: ActorContext, @Query() query: ByBusinessUnitQuery): Promise<WarehousePageDto> {
    const where = {
      AND: [
        matching(query),
        { businessUnitId: readableBusinessUnits(ctx) },
        { businessUnitId: query.businessUnitId },
      ],
    };
    return this.db.run(ctx, async (tx) => ({
      items: await tx.warehouse.findMany({
        where,
        select: {
          id: true,
          code: true,
          name: true,
          address: true,
          active: true,
          version: true,
          businessUnit: { select: { id: true, code: true, name: true } },
        },
        ...pageOf(query),
      }),
      total: await tx.warehouse.count({ where }),
    }));
  }

  @CreateMaster('Warehouse')
  create(@Actor() ctx: ActorContext, @Body() body: CreateWarehouseDto): Promise<void> {
    assertCanActIn(ctx, body.businessUnitId);
    return this.db.run(ctx, async (tx) => {
      await this.records.requireActive(tx, 'business_unit', body.businessUnitId);
      const [created] = await tx.warehouse.createManyAndReturn({
        data: { organizationId: ctx.organizationId, ...body },
        select: { id: true },
        skipDuplicates: true,
      });
      if (!created) throw codeTaken(body.code);
      await this.records.record(tx, ctx, 'warehouse', 'created', created.id, { ...body });
    });
  }

  @UpdateMaster('Warehouse')
  update(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, ...changes }: UpdateWarehouseDto,
  ): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      await this.lock(tx, ctx, id, version);
      await tx.warehouse.update({
        where: { id },
        data: { ...changes, version: { increment: 1 } },
      });
      await this.records.record(tx, ctx, 'warehouse', 'updated', id, changes);
    });
  }

  @SetMasterActive('Warehouse')
  setActive(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, active }: SetActiveDto,
  ): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      const businessUnitId = await this.lock(tx, ctx, id, version);
      if (active) {
        await this.records.requireActive(tx, 'business_unit', businessUnitId);
      } else if (await tx.location.count({ where: { warehouseId: id, active: true } })) {
        throw stillInUse('Gudang ini masih punya lokasi yang aktif');
      }
      await this.records.setActive(tx, ctx, 'warehouse', id, active);
    });
  }

  private async lock(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<string> {
    await this.records.lock(tx, 'warehouse', id, version);
    const { businessUnitId } = await tx.warehouse.findUniqueOrThrow({ where: { id } });
    assertCanActIn(ctx, businessUnitId);
    return businessUnitId;
  }
}
