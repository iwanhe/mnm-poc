import { Body, Controller, Inject, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Actor } from '../../platform/auth/auth.decorators.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService } from '../../platform/db/db.service.js';
import { CommandEndpoint, CreateEndpoint, ReadEndpoint } from '../../platform/http/endpoints.js';
import { VersionDto } from '../../platform/http/fields.js';
import { IdempotencyKey } from '../../platform/idempotency/idempotency-key.decorator.js';
import { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import {
  CreateStockCountDto,
  EnterCountDto,
  ListStockCountsQuery,
  StockCountDetailDto,
  StockCountPageDto,
} from './stock-counts.dto.js';
import { StockCountsService } from './stock-counts.service.js';
import { CreatedDocumentDto } from './transfers.dto.js';

@ApiTags('stock-counts')
@Controller('stock-counts')
export class StockCountsController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(StockCountsService) private readonly counts: StockCountsService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @ReadEndpoint('', {
    operationId: 'listStockCounts',
    summary: 'Opname di BU user',
    permission: 'stock-count.read',
    type: StockCountPageDto,
  })
  list(
    @Actor() ctx: ActorContext,
    @Query() query: ListStockCountsQuery,
  ): Promise<StockCountPageDto> {
    return this.db.run(ctx, (tx) => this.counts.list(tx, ctx, query));
  }

  @ReadEndpoint(':id', {
    operationId: 'getStockCount',
    summary: 'Opname beserta baris dan riwayat approval',
    permission: 'stock-count.read',
    type: StockCountDetailDto,
  })
  detail(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<StockCountDetailDto> {
    return this.db.run(ctx, (tx) => this.counts.detail(tx, ctx, id));
  }

  @CreateEndpoint('', {
    operationId: 'createStockCount',
    summary: 'Rencanakan opname satu gudang atau satu lokasi',
    permission: 'stock-count.plan',
    type: CreatedDocumentDto,
  })
  create(
    @Actor() ctx: ActorContext,
    @IdempotencyKey() key: string,
    @Body() body: CreateStockCountDto,
  ): Promise<CreatedDocumentDto> {
    return this.idempotency.document(ctx, 'stock-count.create', key, body, (tx) =>
      this.counts.create(tx, ctx, body),
    );
  }

  @CommandEndpoint(':id/snapshot', {
    operationId: 'snapshotStockCount',
    summary: 'Salin saldo sistem dan bekukan stoknya (REQ-5.23)',
    permission: 'stock-count.snapshot',
  })
  snapshot(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version }: VersionDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.counts.snapshot(tx, ctx, id, version));
  }

  @CommandEndpoint(':id/lines', {
    operationId: 'enterStockCount',
    summary: 'Simpan hasil hitung, boleh bertahap',
    permission: 'stock-count.enter',
    method: 'put',
  })
  enter(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: EnterCountDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.counts.enter(tx, ctx, id, body));
  }

  @CommandEndpoint(':id/submit', {
    operationId: 'submitStockCount',
    summary: 'Ajukan ke Finance (REQ-5.25)',
    permission: 'stock-count.enter',
  })
  submit(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version }: VersionDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.counts.submit(tx, ctx, id, version));
  }

  @CommandEndpoint(':id/withdraw', {
    operationId: 'withdrawStockCount',
    summary: 'Tarik untuk dihitung ulang',
    permission: 'stock-count.enter',
  })
  withdraw(@Actor() ctx: ActorContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.db.run(ctx, (tx) => this.counts.withdraw(tx, ctx, id));
  }

  @CommandEndpoint(':id/cancel', {
    operationId: 'cancelStockCount',
    summary: 'Batalkan dan buka lagi stoknya',
    permission: 'stock-count.plan',
  })
  cancel(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version }: VersionDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.counts.cancel(tx, ctx, id, version));
  }
}
