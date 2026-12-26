import { Body, Controller, Inject, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Actor } from '../../platform/auth/auth.decorators.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService } from '../../platform/db/db.service.js';
import { CommandEndpoint, CreateEndpoint, ReadEndpoint } from '../../platform/http/endpoints.js';
import { IdempotencyKey } from '../../platform/idempotency/idempotency-key.decorator.js';
import { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import { CreatedDocumentDto } from '../inventory/transfers.dto.js';
import {
  CreateReceiptDto,
  ListReceiptsQuery,
  ReceiptDetailDto,
  ReceiptPageDto,
  ReturnToVendorDto,
} from './goods-receipts.dto.js';
import { GoodsReceiptsService } from './goods-receipts.service.js';

const READ = 'goods-receipt.read';
const CREATE = 'goods-receipt.create';

@ApiTags('goods-receipts')
@Controller('goods-receipts')
export class GoodsReceiptsController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(GoodsReceiptsService) private readonly receipts: GoodsReceiptsService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @ReadEndpoint('', {
    operationId: 'listGoodsReceipts',
    summary: 'Penerimaan barang di BU user',
    permission: READ,
    type: ReceiptPageDto,
  })
  list(@Actor() ctx: ActorContext, @Query() query: ListReceiptsQuery): Promise<ReceiptPageDto> {
    return this.db.run(ctx, (tx) => this.receipts.list(tx, ctx, query));
  }

  @ReadEndpoint(':id', {
    operationId: 'getGoodsReceipt',
    summary: 'Penerimaan beserta baris dan returnya',
    permission: READ,
    type: ReceiptDetailDto,
  })
  detail(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ReceiptDetailDto> {
    return this.db.run(ctx, (tx) => this.receipts.detail(tx, ctx, id));
  }

  @CreateEndpoint('', {
    operationId: 'createGoodsReceipt',
    summary: 'Terima barang PO, sebagian atau penuh; langsung diposting',
    permission: CREATE,
    type: CreatedDocumentDto,
  })
  create(
    @Actor() ctx: ActorContext,
    @IdempotencyKey() key: string,
    @Body() body: CreateReceiptDto,
  ): Promise<CreatedDocumentDto> {
    return this.idempotency.document(ctx, 'goods-receipt.create', key, body, (tx) =>
      this.receipts.receive(tx, ctx, body),
    );
  }

  @CommandEndpoint(':id/return', {
    operationId: 'returnToVendor',
    summary: 'Retur ke vendor, sebagian atau penuh',
    permission: CREATE,
  })
  returnToVendor(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReturnToVendorDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.receipts.returnToVendor(tx, ctx, id, body));
  }
}
