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
  CreateRequisitionDto,
  ListRequisitionsQuery,
  RequisitionDetailDto,
  RequisitionPageDto,
  UpdateRequisitionDto,
} from './purchase-requisitions.dto.js';
import { PurchaseRequisitionsService } from './purchase-requisitions.service.js';

const READ = 'purchase-requisition.read';
const CREATE = 'purchase-requisition.create';

@ApiTags('purchase-requisitions')
@Controller('purchase-requisitions')
export class PurchaseRequisitionsController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(PurchaseRequisitionsService) private readonly requisitions: PurchaseRequisitionsService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @ReadEndpoint('', {
    operationId: 'listPurchaseRequisitions',
    summary: 'PR sendiri, departemennya, atau semua di BU sesuai role',
    permission: READ,
    type: RequisitionPageDto,
  })
  list(
    @Actor() ctx: ActorContext,
    @Query() query: ListRequisitionsQuery,
  ): Promise<RequisitionPageDto> {
    return this.db.run(ctx, (tx) => this.requisitions.list(tx, ctx, query));
  }

  @ReadEndpoint(':id', {
    operationId: 'getPurchaseRequisition',
    summary: 'PR beserta baris, commitment, dan riwayat approval',
    permission: READ,
    type: RequisitionDetailDto,
  })
  detail(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<RequisitionDetailDto> {
    return this.db.run(ctx, (tx) => this.requisitions.detail(tx, ctx, id));
  }

  @CreateEndpoint('', {
    operationId: 'createPurchaseRequisition',
    summary: 'Simpan draft',
    permission: CREATE,
    type: CreatedDocumentDto,
  })
  create(
    @Actor() ctx: ActorContext,
    @IdempotencyKey() key: string,
    @Body() body: CreateRequisitionDto,
  ): Promise<CreatedDocumentDto> {
    return this.idempotency.document(ctx, 'purchase-requisition.create', key, body, (tx) =>
      this.requisitions.create(tx, ctx, body),
    );
  }

  @CommandEndpoint(':id', {
    operationId: 'updatePurchaseRequisition',
    summary: 'Ubah draft atau yang ditolak; semua baris diganti',
    permission: CREATE,
    method: 'put',
  })
  update(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, ...input }: UpdateRequisitionDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.requisitions.update(tx, ctx, id, version, input));
  }

  @CommandEndpoint(':id/submit', {
    operationId: 'submitPurchaseRequisition',
    summary: 'Ajukan ke supervisor departemen, dan Direktur bila nilainya besar',
    permission: CREATE,
  })
  submit(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version }: VersionDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.requisitions.submit(tx, ctx, id, version));
  }

  @CommandEndpoint(':id/withdraw', {
    operationId: 'withdrawPurchaseRequisition',
    summary: 'Tarik kembali menjadi draft',
    permission: CREATE,
  })
  withdraw(@Actor() ctx: ActorContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.db.run(ctx, (tx) => this.requisitions.withdraw(tx, ctx, id));
  }

  @CommandEndpoint(':id/close', {
    operationId: 'closePurchaseRequisition',
    summary: 'Tutup sisa yang tidak jadi dibeli',
    permission: 'purchase-requisition.close',
  })
  close(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version }: VersionDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.requisitions.close(tx, ctx, id, version));
  }
}
