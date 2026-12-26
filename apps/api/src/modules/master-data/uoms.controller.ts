import { Body, Controller, Inject, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Actor } from '../../platform/auth/auth.decorators.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService } from '../../platform/db/db.service.js';
import { MasterQuery } from '../../platform/http/fields.js';
import { CreateMaster, ListMaster, SetMasterActive, UpdateMaster } from './master-endpoints.js';
import { MasterRecords, matching, pageOf, stillInUse } from './master-records.service.js';
import { SetActiveDto, UpdateNameDto } from './organization.dto.js';
import { CreateUomDto, UomPageDto } from './reference.dto.js';

@ApiTags('master-data')
@Controller('uoms')
export class UomsController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(MasterRecords) private readonly records: MasterRecords,
  ) {}

  @ListMaster('Uom', UomPageDto)
  list(@Actor() ctx: ActorContext, @Query() query: MasterQuery): Promise<UomPageDto> {
    const where = matching(query);
    return this.db.run(ctx, async (tx) => ({
      items: await tx.uom.findMany({
        where,
        select: { id: true, code: true, name: true, active: true, version: true },
        ...pageOf(query),
      }),
      total: await tx.uom.count({ where }),
    }));
  }

  @CreateMaster('Uom')
  create(@Actor() ctx: ActorContext, @Body() body: CreateUomDto): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      await this.records.create(tx, ctx, 'uom', { ...body }, (row) =>
        tx.uom.createManyAndReturn({ data: row, select: { id: true }, skipDuplicates: true }),
      );
    });
  }

  @UpdateMaster('Uom')
  update(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, ...changes }: UpdateNameDto,
  ): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      await this.records.lock(tx, 'uom', id, version);
      await this.records.update(tx, ctx, 'uom', id, { ...changes }, (data) =>
        tx.uom.update({ where: { id }, data }),
      );
    });
  }

  @SetMasterActive('Uom')
  setActive(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, active }: SetActiveDto,
  ): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      await this.records.lock(tx, 'uom', id, version);
      const pairs = { active: true, OR: [{ fromUomId: id }, { toUomId: id }] };
      if (!active && (await tx.uomConversion.count({ where: pairs }))) {
        throw stillInUse('Satuan ini masih dipakai konversi yang aktif');
      }
      if (!active && (await tx.item.count({ where: { uomId: id, active: true } }))) {
        throw stillInUse('Satuan ini masih dipakai item yang aktif');
      }
      await this.records.setActive(tx, ctx, 'uom', id, active);
    });
  }
}
