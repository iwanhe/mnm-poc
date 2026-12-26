import {
  Body,
  Controller,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Actor, RequirePermission } from '../../platform/auth/auth.decorators.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService } from '../../platform/db/db.service.js';
import { ErrorDto } from '../../platform/http/error.dto.js';
import {
  ApiIdempotencyKey,
  IdempotencyKey,
} from '../../platform/idempotency/idempotency-key.decorator.js';
import { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import { ListMaster, SetMasterActive, UpdateMaster } from '../master-data/master-endpoints.js';
import {
  MasterRecords,
  matching,
  pageOf,
  stillInUse,
} from '../master-data/master-records.service.js';
import { SetActiveDto } from '../master-data/organization.dto.js';
import {
  CreatedItemDto,
  CreateItemDto,
  ItemPageDto,
  ListItemsQuery,
  UpdateItemDto,
} from './items.dto.js';
import { assertLotRule, erpCodeUnique, ItemsService } from './items.service.js';
import { assertNoStock } from '../master-data/stock-guard.js';

const reference = { select: { id: true, code: true, name: true } } as const;

@ApiTags('items')
@Controller('items')
export class ItemsController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(MasterRecords) private readonly records: MasterRecords,
    @Inject(ItemsService) private readonly items: ItemsService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @ListMaster('Item', ItemPageDto)
  list(@Actor() ctx: ActorContext, @Query() query: ListItemsQuery): Promise<ItemPageDto> {
    const { OR = [], ...filters } = matching(query);
    const where = {
      ...filters,
      ...(query.search && {
        OR: [...OR, { erpItemCode: { contains: query.search, mode: 'insensitive' as const } }],
      }),
      stockable: query.stockable,
      itemCategoryId: query.itemCategoryId,
      itemCategory: { itemTypeId: query.itemTypeId },
    };
    return this.db.run(ctx, async (tx) => {
      const rows = await tx.item.findMany({
        where,
        select: {
          id: true,
          code: true,
          name: true,
          active: true,
          version: true,
          stockable: true,
          lotControl: true,
          costClass: true,
          minStock: true,
          erpItemCode: true,
          uom: reference,
          itemCategory: { select: { ...reference.select, itemType: reference } },
          request: { select: { requestNo: true } },
        },
        ...pageOf(query),
      });
      return {
        items: rows.map(({ itemCategory: { itemType, ...itemCategory }, request, ...row }) => ({
          ...row,
          itemType,
          itemCategory,
          minStock: row.minStock.toFixed(),
          requestNo: request?.requestNo ?? null,
        })),
        total: await tx.item.count({ where }),
      };
    });
  }

  @Post()
  @HttpCode(201)
  @RequirePermission('master-data.manage')
  @ApiIdempotencyKey()
  @ApiOperation({ operationId: 'createItem', summary: 'Buat item dengan kode otomatis' })
  @ApiCreatedResponse({ type: CreatedItemDto })
  @ApiForbiddenResponse({ type: ErrorDto })
  @ApiConflictResponse({ type: ErrorDto })
  create(
    @Actor() ctx: ActorContext,
    @IdempotencyKey() key: string,
    @Body() body: CreateItemDto,
  ): Promise<CreatedItemDto> {
    return this.db.run(ctx, (tx) =>
      this.idempotency.run(
        tx,
        ctx,
        { operation: 'item.create', key, request: { ...body } },
        async () => ({
          ...(await this.items.create(tx, ctx, body)),
        }),
      ),
    );
  }

  @UpdateMaster('Item')
  update(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, ...changes }: UpdateItemDto,
  ): Promise<void> {
    assertLotRule(changes);
    return this.db.run(ctx, async (tx) => {
      await this.records.lock(tx, 'item', id, version);
      const item = await tx.item.findUniqueOrThrow({ where: { id } });
      const rulesChanged =
        item.stockable !== changes.stockable || item.lotControl !== changes.lotControl;
      if (rulesChanged && (await tx.stockLedger.count({ where: { itemId: id } }))) {
        throw stillInUse(
          'Pengaturan stok dan lot tidak bisa diubah karena item ini sudah punya transaksi stok',
        );
      }
      await this.records.update(tx, ctx, 'item', id, { ...changes }, (data) =>
        erpCodeUnique(() => tx.item.update({ where: { id }, data })),
      );
    });
  }

  @SetMasterActive('Item')
  setActive(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, active }: SetActiveDto,
  ): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      await this.records.lock(tx, 'item', id, version);
      if (active) {
        const { itemCategoryId, uomId } = await tx.item.findUniqueOrThrow({ where: { id } });
        await this.records.requireActive(tx, 'item_category', itemCategoryId);
        await this.records.requireActive(tx, 'uom', uomId);
      } else if (await tx.uomConversion.count({ where: { itemId: id, active: true } })) {
        throw stillInUse('Item ini masih punya konversi satuan khusus yang aktif');
      } else {
        await assertNoStock(tx, { itemId: id }, 'Item ini masih punya stok');
      }
      await this.records.setActive(tx, ctx, 'item', id, active);
    });
  }
}
