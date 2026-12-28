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
  CancelSalesOrderDto,
  CloseShortDto,
  CreateSalesOrderDto,
  ListSalesOrdersQuery,
  SalesOrderDetailDto,
  SalesOrderPageDto,
  UpdateSalesOrderDto,
} from './sales-orders.dto.js';
import { SalesOrdersService } from './sales-orders.service.js';

const READ = 'sales-order.read';
const CREATE = 'sales-order.create';

@ApiTags('sales-orders')
@Controller('sales-orders')
export class SalesOrdersController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(SalesOrdersService) private readonly orders: SalesOrdersService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @ReadEndpoint('', {
    operationId: 'listSalesOrders',
    summary: 'Sales Order di BU user',
    permission: READ,
    type: SalesOrderPageDto,
  })
  list(
    @Actor() ctx: ActorContext,
    @Query() query: ListSalesOrdersQuery,
  ): Promise<SalesOrderPageDto> {
    return this.db.run(ctx, (tx) => this.orders.list(tx, ctx, query));
  }

  @ReadEndpoint(':id', {
    operationId: 'getSalesOrder',
    summary: 'Sales Order. Harga hanya untuk role yang berhak',
    permission: READ,
    type: SalesOrderDetailDto,
  })
  detail(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<SalesOrderDetailDto> {
    return this.db.run(ctx, (tx) => this.orders.detail(tx, ctx, id));
  }

  @CreateEndpoint('', {
    operationId: 'createSalesOrder',
    summary: 'Buat draft dari quotation, agreement, atau price list',
    permission: CREATE,
    type: CreatedDocumentDto,
  })
  create(
    @Actor() ctx: ActorContext,
    @IdempotencyKey() key: string,
    @Body() body: CreateSalesOrderDto,
  ): Promise<CreatedDocumentDto> {
    return this.idempotency.document(ctx, 'sales-order.create', key, body, (tx) =>
      this.orders.create(tx, ctx, body),
    );
  }

  @CommandEndpoint(':id', {
    operationId: 'updateSalesOrder',
    summary: 'Ubah draft; semua baris diganti',
    permission: CREATE,
    method: 'put',
  })
  update(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, ...input }: UpdateSalesOrderDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.orders.update(tx, ctx, id, version, input));
  }

  @CommandEndpoint(':id/confirm', {
    operationId: 'confirmSalesOrder',
    summary: 'Konfirmasi, sehingga bisa diproduksi dan dikirim',
    permission: CREATE,
  })
  confirm(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version }: VersionDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.orders.confirm(tx, ctx, id, version));
  }

  @CommandEndpoint(':id/close', {
    operationId: 'closeSalesOrder',
    summary: 'Tutup sisa yang masih di dalam toleransi kirim kurang',
    permission: CREATE,
  })
  close(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version }: VersionDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.orders.close(tx, ctx, id, version));
  }

  @CommandEndpoint(':id/close-short', {
    operationId: 'closeShortSalesOrder',
    summary: 'Minta ditutup walau kirimannya kurang dari toleransi. Diputuskan Direktur',
    permission: CREATE,
  })
  closeShort(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, reason }: CloseShortDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.orders.requestClose(tx, ctx, id, version, reason));
  }

  @CommandEndpoint(':id/withdraw-close', {
    operationId: 'withdrawCloseSalesOrder',
    summary: 'Tarik permintaan tutup, sehingga bisa dikirim lagi',
    permission: CREATE,
  })
  withdrawClose(@Actor() ctx: ActorContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.db.run(ctx, (tx) => this.orders.withdrawClose(tx, ctx, id));
  }

  @CommandEndpoint(':id/cancel', {
    operationId: 'cancelSalesOrder',
    summary: 'Batalkan beserta alasannya',
    permission: CREATE,
  })
  cancel(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, reason }: CancelSalesOrderDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.orders.cancel(tx, ctx, id, version, reason));
  }
}
