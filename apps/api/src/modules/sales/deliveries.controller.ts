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
  ConfirmDeliveryDto,
  CreateDeliveryDto,
  DeliverableDto,
  DeliveryDetailDto,
  DeliveryPageDto,
  ListDeliveriesQuery,
  ShipDeliveryDto,
} from './deliveries.dto.js';
import { DeliveriesService } from './deliveries.service.js';

const READ = 'delivery.read';
const CREATE = 'delivery.create';

@ApiTags('deliveries')
@Controller('deliveries')
export class DeliveriesController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(DeliveriesService) private readonly deliveries: DeliveriesService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @ReadEndpoint('', {
    operationId: 'listDeliveries',
    summary: 'Surat jalan di BU user',
    permission: READ,
    type: DeliveryPageDto,
  })
  list(@Actor() ctx: ActorContext, @Query() query: ListDeliveriesQuery): Promise<DeliveryPageDto> {
    return this.db.run(ctx, (tx) => this.deliveries.list(tx, ctx, query));
  }

  @ReadEndpoint('deliverable/:orderId', {
    operationId: 'listDeliverable',
    summary: 'Sisa Sales Order dan stok lolos QC yang bisa dikirim',
    permission: CREATE,
    type: [DeliverableDto],
  })
  deliverable(
    @Actor() ctx: ActorContext,
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ): Promise<DeliverableDto[]> {
    return this.db.run(ctx, (tx) => this.deliveries.deliverable(tx, ctx, orderId));
  }

  @ReadEndpoint(':id', {
    operationId: 'getDelivery',
    summary: 'Surat jalan beserta barisnya',
    permission: READ,
    type: DeliveryDetailDto,
  })
  detail(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<DeliveryDetailDto> {
    return this.db.run(ctx, (tx) => this.deliveries.detail(tx, ctx, id));
  }

  @CreateEndpoint('', {
    operationId: 'createDelivery',
    summary: 'Buat draft surat jalan; stoknya langsung dipesan',
    permission: CREATE,
    type: CreatedDocumentDto,
  })
  create(
    @Actor() ctx: ActorContext,
    @IdempotencyKey() key: string,
    @Body() body: CreateDeliveryDto,
  ): Promise<CreatedDocumentDto> {
    return this.idempotency.document(ctx, 'delivery.create', key, body, (tx) =>
      this.deliveries.create(tx, ctx, body),
    );
  }

  @CommandEndpoint(':id/cancel', {
    operationId: 'cancelDelivery',
    summary: 'Batalkan draft dan lepas stoknya',
    permission: CREATE,
  })
  cancel(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version }: VersionDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.deliveries.cancel(tx, ctx, id, version));
  }

  @CommandEndpoint(':id/ship', {
    operationId: 'shipDelivery',
    summary: 'Berangkat; stoknya pindah ke lokasi dalam perjalanan',
    permission: CREATE,
  })
  ship(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, shipDate }: ShipDeliveryDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.deliveries.ship(tx, ctx, id, version, shipDate));
  }

  @CommandEndpoint(':id/confirm', {
    operationId: 'confirmDelivery',
    summary: 'Ditandatangani customer; pendapatan dan HPP diakui',
    permission: 'delivery.confirm',
  })
  confirm(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ConfirmDeliveryDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.deliveries.confirm(tx, ctx, id, body));
  }
}
