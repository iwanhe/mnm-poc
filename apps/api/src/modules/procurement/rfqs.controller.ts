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
  AwardRfqDto,
  CreateRfqDto,
  ListRfqsQuery,
  RfqDetailDto,
  RfqPageDto,
  SaveQuotationDto,
} from './rfqs.dto.js';
import { RfqsService } from './rfqs.service.js';

const READ = 'rfq.read';
const CREATE = 'purchase-order.create';

@ApiTags('rfqs')
@Controller('rfqs')
export class RfqsController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(RfqsService) private readonly rfqs: RfqsService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @ReadEndpoint('', {
    operationId: 'listRfqs',
    summary: 'RFQ di BU user',
    permission: READ,
    type: RfqPageDto,
  })
  list(@Actor() ctx: ActorContext, @Query() query: ListRfqsQuery): Promise<RfqPageDto> {
    return this.db.run(ctx, (tx) => this.rfqs.list(tx, ctx, query));
  }

  @ReadEndpoint(':id', {
    operationId: 'getRfq',
    summary: 'RFQ beserta penawaran vendor',
    permission: READ,
    type: RfqDetailDto,
  })
  detail(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<RfqDetailDto> {
    return this.db.run(ctx, (tx) => this.rfqs.detail(tx, ctx, id));
  }

  @CreateEndpoint('', {
    operationId: 'createRfq',
    summary: 'Buat RFQ dari baris PR yang disetujui',
    permission: CREATE,
    type: CreatedDocumentDto,
  })
  create(
    @Actor() ctx: ActorContext,
    @IdempotencyKey() key: string,
    @Body() body: CreateRfqDto,
  ): Promise<CreatedDocumentDto> {
    return this.idempotency.document(ctx, 'rfq.create', key, body, (tx) =>
      this.rfqs.create(tx, ctx, body),
    );
  }

  @CommandEndpoint(':id/quotations', {
    operationId: 'saveQuotation',
    summary: 'Catat penawaran satu vendor, atau ganti yang lama',
    permission: CREATE,
    method: 'put',
  })
  quote(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SaveQuotationDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.rfqs.quote(tx, ctx, id, body));
  }

  @CommandEndpoint(':id/award', {
    operationId: 'awardRfq',
    summary: 'Pilih pemenang dan buat draft PO-nya',
    permission: CREATE,
  })
  award(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: AwardRfqDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.rfqs.award(tx, ctx, id, body));
  }

  @CommandEndpoint(':id/cancel', {
    operationId: 'cancelRfq',
    summary: 'Batalkan RFQ yang belum ada pemenangnya',
    permission: CREATE,
  })
  cancel(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version }: VersionDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.rfqs.cancel(tx, ctx, id, version));
  }
}
