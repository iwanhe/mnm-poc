import { Body, Controller, Inject, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Actor } from '../../platform/auth/auth.decorators.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService } from '../../platform/db/db.service.js';
import { CommandEndpoint, CreateEndpoint, ReadEndpoint } from '../../platform/http/endpoints.js';
import { VersionDto } from '../../platform/http/fields.js';
import { IdempotencyKey } from '../../platform/idempotency/idempotency-key.decorator.js';
import { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import { CreatedDocumentDto } from '../inventory/transfers.dto.js';
import {
  CreateOrderDto,
  ListOpenLinesQuery,
  ListOrdersQuery,
  OpenLinePageDto,
  OrderDetailDto,
  OrderPageDto,
  ReasonDto,
  UpdateOrderDto,
} from './purchase-orders.dto.js';
import { PurchaseOrdersService } from './purchase-orders.service.js';
import { RequisitionLines } from './requisition-lines.service.js';

const READ = 'purchase-order.read';
const CREATE = 'purchase-order.create';

@ApiTags('purchase-orders')
@Controller('purchase-orders')
export class PurchaseOrdersController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(PurchaseOrdersService) private readonly orders: PurchaseOrdersService,
    @Inject(RequisitionLines) private readonly requisitions: RequisitionLines,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @ReadEndpoint('', {
    operationId: 'listPurchaseOrders',
    summary: 'PO di BU user',
    permission: READ,
    type: OrderPageDto,
  })
  list(@Actor() ctx: ActorContext, @Query() query: ListOrdersQuery): Promise<OrderPageDto> {
    return this.db.run(ctx, (tx) => this.orders.list(tx, ctx, query));
  }

  @ReadEndpoint('open-lines', {
    operationId: 'listOpenRequisitionLines',
    summary: 'Baris PR yang disetujui dan belum seluruhnya dipesan',
    permission: CREATE,
    type: OpenLinePageDto,
  })
  openLines(
    @Actor() ctx: ActorContext,
    @Query() query: ListOpenLinesQuery,
  ): Promise<OpenLinePageDto> {
    return this.db.run(ctx, (tx) => this.requisitions.open(tx, ctx, query));
  }

  @ReadEndpoint(':id', {
    operationId: 'getPurchaseOrder',
    summary: 'PO beserta baris, riwayat perubahan, dan approval',
    permission: READ,
    type: OrderDetailDto,
  })
  detail(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<OrderDetailDto> {
    return this.db.run(ctx, (tx) => this.orders.detail(tx, ctx, id));
  }

  @CreateEndpoint('', {
    operationId: 'createPurchaseOrder',
    summary: 'Buat draft PO langsung dari baris PR, tanpa RFQ',
    permission: CREATE,
    type: CreatedDocumentDto,
  })
  create(
    @Actor() ctx: ActorContext,
    @IdempotencyKey() key: string,
    @Body() body: CreateOrderDto,
  ): Promise<CreatedDocumentDto> {
    return this.idempotency.document(ctx, 'purchase-order.create', key, body, (tx) =>
      this.orders.create(tx, ctx, body),
    );
  }

  @CommandEndpoint(':id', {
    operationId: 'updatePurchaseOrder',
    summary: 'Ubah draft atau yang ditolak; semua baris diganti',
    permission: CREATE,
    method: 'put',
  })
  update(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, ...input }: UpdateOrderDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.orders.update(tx, ctx, id, version, input));
  }

  @CommandEndpoint(':id/submit', {
    operationId: 'submitPurchaseOrder',
    summary: 'Ajukan ke Finance, dan Direktur bila nilainya besar',
    permission: CREATE,
  })
  submit(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version }: VersionDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.orders.submit(tx, ctx, id, version));
  }

  @CommandEndpoint(':id/withdraw', {
    operationId: 'withdrawPurchaseOrder',
    summary: 'Tarik kembali menjadi draft',
    permission: CREATE,
  })
  withdraw(@Actor() ctx: ActorContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.db.run(ctx, (tx) => this.orders.withdraw(tx, ctx, id));
  }

  @CommandEndpoint(':id/amend', {
    operationId: 'amendPurchaseOrder',
    summary: 'Buka PO yang disetujui untuk diubah; approval diulang',
    permission: CREATE,
  })
  amend(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, reason }: ReasonDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.orders.amend(tx, ctx, id, version, reason));
  }

  @CommandEndpoint(':id/close', {
    operationId: 'closePurchaseOrder',
    summary: 'Tutup sisa yang tidak akan dikirim vendor',
    permission: CREATE,
  })
  close(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, reason }: ReasonDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.orders.close(tx, ctx, id, version, reason));
  }

  @CommandEndpoint(':id/cancel', {
    operationId: 'cancelPurchaseOrder',
    summary: 'Batalkan; qty-nya kembali ke PR',
    permission: CREATE,
  })
  cancel(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, reason }: ReasonDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.orders.cancel(tx, ctx, id, version, reason));
  }
}
