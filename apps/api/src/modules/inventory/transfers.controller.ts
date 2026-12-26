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
  CreatedDocumentDto,
  CreateTransferDto,
  ListTransfersQuery,
  TransferDestinationDto,
  TransferDetailDto,
  TransferPageDto,
  UpdateTransferDto,
} from './transfers.dto.js';
import { TransfersService } from './transfers.service.js';

const READ = 'stock-transfer.read';
const CREATE = 'stock-transfer.create';

@ApiTags('stock-transfers')
@Controller('stock-transfers')
export class TransfersController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(TransfersService) private readonly transfers: TransfersService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @ReadEndpoint('', {
    operationId: 'listStockTransfers',
    summary: 'Transfer dari atau ke BU user',
    permission: READ,
    type: TransferPageDto,
  })
  list(@Actor() ctx: ActorContext, @Query() query: ListTransfersQuery): Promise<TransferPageDto> {
    return this.db.run(ctx, (tx) => this.transfers.list(tx, ctx, query));
  }

  @ReadEndpoint('destinations', {
    operationId: 'listTransferDestinations',
    summary: 'Pilihan tujuan di semua BU',
    permission: CREATE,
    type: [TransferDestinationDto],
  })
  destinations(@Actor() ctx: ActorContext): Promise<TransferDestinationDto[]> {
    return this.db.run(ctx, (tx) => this.transfers.destinations(tx));
  }

  @ReadEndpoint(':id', {
    operationId: 'getStockTransfer',
    summary: 'Transfer beserta barisnya',
    permission: READ,
    type: TransferDetailDto,
  })
  detail(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<TransferDetailDto> {
    return this.db.run(ctx, (tx) => this.transfers.detail(tx, ctx, id));
  }

  @CreateEndpoint('', {
    operationId: 'createStockTransfer',
    summary: 'Simpan draft',
    permission: CREATE,
    type: CreatedDocumentDto,
  })
  create(
    @Actor() ctx: ActorContext,
    @IdempotencyKey() key: string,
    @Body() body: CreateTransferDto,
  ): Promise<CreatedDocumentDto> {
    return this.idempotency.document(ctx, 'stock-transfer.create', key, body, (tx) =>
      this.transfers.create(tx, ctx, body),
    );
  }

  @CommandEndpoint(':id', {
    operationId: 'updateStockTransfer',
    summary: 'Ubah draft; semua baris diganti',
    permission: CREATE,
    method: 'put',
  })
  update(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, ...input }: UpdateTransferDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.transfers.update(tx, ctx, id, version, input));
  }

  @CommandEndpoint(':id/reserve', {
    operationId: 'reserveStockTransfer',
    summary: 'Pesan stoknya, supaya tidak dipakai dokumen lain',
    permission: CREATE,
  })
  reserve(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version }: VersionDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.transfers.reserve(tx, ctx, id, version));
  }

  @CommandEndpoint(':id/post', {
    operationId: 'postStockTransfer',
    summary: 'Pindahkan stoknya (REQ-5.10, REQ-5.11)',
    permission: CREATE,
  })
  post(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version }: VersionDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.transfers.post(tx, ctx, id, version));
  }

  @CommandEndpoint(':id/receive', {
    operationId: 'receiveStockTransfer',
    summary: 'Gudang tujuan mengonfirmasi penerimaan (REQ-5.11)',
    permission: 'stock-transfer.receive',
  })
  receive(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version }: VersionDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.transfers.receive(tx, ctx, id, version));
  }

  @CommandEndpoint(':id/cancel', {
    operationId: 'cancelStockTransfer',
    summary: 'Batalkan sebelum diposting, dan lepas pesanannya',
    permission: CREATE,
  })
  cancel(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version }: VersionDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.transfers.cancel(tx, ctx, id, version));
  }
}
