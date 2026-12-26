import { Body, Controller, Inject, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Actor } from '../../platform/auth/auth.decorators.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService } from '../../platform/db/db.service.js';
import { MasterQuery } from '../../platform/http/fields.js';
import { CreateMaster, ListMaster, SetMasterActive, UpdateMaster } from './master-endpoints.js';
import { MasterRecords, matching, pageOf, stillInUse } from './master-records.service.js';
import { SetActiveDto } from './organization.dto.js';
import { CreateItemTypeDto, ItemTypePageDto, UpdateItemTypeDto } from './reference.dto.js';

@ApiTags('master-data')
@Controller('item-types')
export class ItemTypesController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(MasterRecords) private readonly records: MasterRecords,
  ) {}

  @ListMaster('ItemType', ItemTypePageDto)
  list(@Actor() ctx: ActorContext, @Query() query: MasterQuery): Promise<ItemTypePageDto> {
    const where = matching(query);
    return this.db.run(ctx, async (tx) => ({
      items: await tx.itemType.findMany({
        where,
        select: {
          id: true,
          code: true,
          name: true,
          active: true,
          version: true,
          stockable: true,
          lotControl: true,
        },
        ...pageOf(query),
      }),
      total: await tx.itemType.count({ where }),
    }));
  }

  @CreateMaster('ItemType')
  create(@Actor() ctx: ActorContext, @Body() body: CreateItemTypeDto): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      await this.records.create(tx, ctx, 'item_type', { ...body }, (row) =>
        tx.itemType.createManyAndReturn({ data: row, select: { id: true }, skipDuplicates: true }),
      );
    });
  }

  @UpdateMaster('ItemType')
  update(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, ...changes }: UpdateItemTypeDto,
  ): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      await this.records.lock(tx, 'item_type', id, version);
      await this.records.update(tx, ctx, 'item_type', id, { ...changes }, (data) =>
        tx.itemType.update({ where: { id }, data }),
      );
    });
  }

  @SetMasterActive('ItemType')
  setActive(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, active }: SetActiveDto,
  ): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      await this.records.lock(tx, 'item_type', id, version);
      if (!active && (await tx.itemCategory.count({ where: { itemTypeId: id, active: true } }))) {
        throw stillInUse('Tipe item ini masih punya kategori yang aktif');
      }
      await this.records.setActive(tx, ctx, 'item_type', id, active);
    });
  }
}
