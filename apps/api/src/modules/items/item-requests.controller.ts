import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Actor, RequirePermission } from '../../platform/auth/auth.decorators.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService } from '../../platform/db/db.service.js';
import { ErrorDto } from '../../platform/http/error.dto.js';
import { VersionDto } from '../../platform/http/fields.js';
import {
  ApiIdempotencyKey,
  IdempotencyKey,
} from '../../platform/idempotency/idempotency-key.decorator.js';
import { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import { ItemRequestsService } from './item-requests.service.js';
import {
  CreatedItemDto,
  CreatedRequestDto,
  ItemRequestDetailDto,
  ItemRequestPageDto,
  ListItemRequestsQuery,
  SaveItemRequestDto,
  UpdateItemRequestDto,
} from './items.dto.js';

@ApiTags('item-requests')
@Controller('item-requests')
@ApiForbiddenResponse({ type: ErrorDto })
export class ItemRequestsController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(ItemRequestsService) private readonly requests: ItemRequestsService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @Get()
  @RequirePermission('item-request.read')
  @ApiOperation({
    operationId: 'listItemRequests',
    summary: 'Milik sendiri, atau semua sesuai role',
  })
  @ApiOkResponse({ type: ItemRequestPageDto })
  list(
    @Actor() ctx: ActorContext,
    @Query() query: ListItemRequestsQuery,
  ): Promise<ItemRequestPageDto> {
    return this.db.run(ctx, (tx) => this.requests.list(tx, ctx, query));
  }

  @Get(':id')
  @RequirePermission('item-request.read')
  @ApiOperation({
    operationId: 'getItemRequest',
    summary: 'Detail, item mirip, dan riwayat approval',
  })
  @ApiOkResponse({ type: ItemRequestDetailDto })
  @ApiNotFoundResponse({ type: ErrorDto })
  detail(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ItemRequestDetailDto> {
    return this.db.run(ctx, (tx) => this.requests.detail(tx, ctx, id));
  }

  @Post()
  @RequirePermission('item-request.create')
  @ApiIdempotencyKey()
  @ApiOperation({ operationId: 'createItemRequest', summary: 'Simpan draft' })
  @ApiCreatedResponse({ type: CreatedRequestDto })
  @ApiBadRequestResponse({ type: ErrorDto })
  @ApiConflictResponse({ type: ErrorDto })
  create(
    @Actor() ctx: ActorContext,
    @IdempotencyKey() key: string,
    @Body() body: SaveItemRequestDto,
  ): Promise<CreatedRequestDto> {
    const command = { operation: 'item-request.create', key, request: { ...body } };
    return this.db.run(ctx, (tx) =>
      this.idempotency.run(tx, ctx, command, async () => ({
        ...(await this.requests.create(tx, ctx, body)),
      })),
    );
  }

  @Put(':id')
  @HttpCode(204)
  @RequirePermission('item-request.create')
  @ApiOperation({
    operationId: 'updateItemRequest',
    summary: 'Ubah draft atau request yang ditolak',
  })
  @ApiNoContentResponse()
  @ApiBadRequestResponse({ type: ErrorDto })
  @ApiNotFoundResponse({ type: ErrorDto })
  @ApiConflictResponse({ type: ErrorDto })
  update(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, ...input }: UpdateItemRequestDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.requests.update(tx, ctx, id, version, input));
  }

  @Post(':id/submit')
  @HttpCode(204)
  @RequirePermission('item-request.create')
  @ApiOperation({ operationId: 'submitItemRequest', summary: 'Ajukan untuk approval' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ type: ErrorDto })
  @ApiConflictResponse({ type: ErrorDto })
  submit(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version }: VersionDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.requests.submit(tx, ctx, id, version));
  }

  @Post(':id/withdraw')
  @HttpCode(204)
  @RequirePermission('item-request.create')
  @ApiOperation({ operationId: 'withdrawItemRequest', summary: 'Tarik kembali menjadi draft' })
  @ApiNoContentResponse()
  @ApiConflictResponse({ type: ErrorDto })
  withdraw(@Actor() ctx: ActorContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.db.run(ctx, (tx) => this.requests.withdraw(tx, ctx, id));
  }

  @Post(':id/create-item')
  @RequirePermission('master-data.manage')
  @ApiOperation({
    operationId: 'createItemFromRequest',
    summary: 'Buat item dari request yang disetujui',
  })
  @ApiCreatedResponse({ type: CreatedItemDto })
  @ApiNotFoundResponse({ type: ErrorDto })
  @ApiConflictResponse({ type: ErrorDto })
  createItem(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version }: VersionDto,
  ): Promise<CreatedItemDto> {
    return this.db.run(ctx, (tx) => this.requests.createItem(tx, ctx, id, version));
  }
}
