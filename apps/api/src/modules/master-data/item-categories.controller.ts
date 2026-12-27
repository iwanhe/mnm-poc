import { Body, Controller, Inject, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Actor } from '../../platform/auth/auth.decorators.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService } from '../../platform/db/db.service.js';

import { CreateMaster, ListMaster, SetMasterActive, UpdateMaster } from './master-endpoints.js';
import { MasterRecords, matching, pageOf, stillInUse } from './master-records.service.js';
import { SetActiveDto } from './organization.dto.js';
import {
  CreateItemCategoryDto,
  ItemCategoryPageDto,
  ListItemCategoriesQuery,
  UpdateItemCategoryDto,
  type LotStatus,
  type MaterialGroup,
} from './reference.dto.js';

@ApiTags('master-data')
@Controller('item-categories')
export class ItemCategoriesController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(MasterRecords) private readonly records: MasterRecords,
  ) {}

  @ListMaster('ItemCategory', ItemCategoryPageDto, 'ItemCategories')
  list(
    @Actor() ctx: ActorContext,
    @Query() query: ListItemCategoriesQuery,
  ): Promise<ItemCategoryPageDto> {
    const where = { ...matching(query), itemTypeId: query.itemTypeId };
    return this.db.run(ctx, async (tx) => {
      const rows = await tx.itemCategory.findMany({
        where,
        select: {
          id: true,
          code: true,
          name: true,
          active: true,
          version: true,
          defaultLotStatus: true,
          costClass: true,
          overReceiptPct: true,
          materialGroup: true,
          itemType: { select: { id: true, code: true, name: true } },
        },
        ...pageOf(query),
      });
      return {
        items: rows.map((row) => ({
          ...row,
          defaultLotStatus: row.defaultLotStatus as LotStatus,
          overReceiptPct: row.overReceiptPct.toFixed(),
          materialGroup: row.materialGroup as MaterialGroup,
        })),
        total: await tx.itemCategory.count({ where }),
      };
    });
  }

  @CreateMaster('ItemCategory')
  create(@Actor() ctx: ActorContext, @Body() body: CreateItemCategoryDto): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      await this.records.requireActive(tx, 'item_type', body.itemTypeId);
      await this.records.create(tx, ctx, 'item_category', { ...body }, (row) =>
        tx.itemCategory.createManyAndReturn({
          data: row,
          select: { id: true },
          skipDuplicates: true,
        }),
      );
    });
  }

  @UpdateMaster('ItemCategory')
  update(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, ...changes }: UpdateItemCategoryDto,
  ): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      await this.records.lock(tx, 'item_category', id, version);
      await this.records.update(tx, ctx, 'item_category', id, { ...changes }, (data) =>
        tx.itemCategory.update({ where: { id }, data }),
      );
    });
  }

  @SetMasterActive('ItemCategory')
  setActive(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, active }: SetActiveDto,
  ): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      await this.records.lock(tx, 'item_category', id, version);
      if (active) {
        const { itemTypeId } = await tx.itemCategory.findUniqueOrThrow({ where: { id } });
        await this.records.requireActive(tx, 'item_type', itemTypeId);
      } else if (await tx.item.count({ where: { itemCategoryId: id, active: true } })) {
        throw stillInUse('Kategori ini masih punya item yang aktif');
      }
      await this.records.setActive(tx, ctx, 'item_category', id, active);
    });
  }
}
