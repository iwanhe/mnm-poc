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
  CreateSalesQuotationDto,
  ListSalesQuotationsQuery,
  QuotationResponseDto,
  SalesQuotationDetailDto,
  SalesQuotationPageDto,
  UpdateSalesQuotationDto,
} from './quotations.dto.js';
import { QuotationsService } from './quotations.service.js';

const READ = 'quotation.read';
const CREATE = 'quotation.create';

@ApiTags('quotations')
@Controller('quotations')
export class QuotationsController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(QuotationsService) private readonly quotations: QuotationsService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @ReadEndpoint('', {
    operationId: 'listSalesQuotations',
    summary: 'Quotation di BU user',
    permission: READ,
    type: SalesQuotationPageDto,
  })
  list(
    @Actor() ctx: ActorContext,
    @Query() query: ListSalesQuotationsQuery,
  ): Promise<SalesQuotationPageDto> {
    return this.db.run(ctx, (tx) => this.quotations.list(tx, ctx, query));
  }

  @ReadEndpoint(':id', {
    operationId: 'getSalesQuotation',
    summary: 'Quotation beserta biaya, margin, dan approval',
    permission: READ,
    type: SalesQuotationDetailDto,
  })
  detail(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<SalesQuotationDetailDto> {
    return this.db.run(ctx, (tx) => this.quotations.detail(tx, ctx, id));
  }

  @CreateEndpoint('', {
    operationId: 'createSalesQuotation',
    summary: 'Buat draft dari inquiry',
    permission: CREATE,
    type: CreatedDocumentDto,
  })
  create(
    @Actor() ctx: ActorContext,
    @IdempotencyKey() key: string,
    @Body() body: CreateSalesQuotationDto,
  ): Promise<CreatedDocumentDto> {
    return this.idempotency.document(ctx, 'quotation.create', key, body, (tx) =>
      this.quotations.create(tx, ctx, body),
    );
  }

  @CommandEndpoint(':id', {
    operationId: 'updateSalesQuotation',
    summary: 'Ubah draft atau yang ditolak; semua baris diganti',
    permission: CREATE,
    method: 'put',
  })
  update(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, ...content }: UpdateSalesQuotationDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.quotations.update(tx, ctx, id, version, content));
  }

  @CommandEndpoint(':id/submit', {
    operationId: 'submitSalesQuotation',
    summary: 'Ajukan ke Direktur',
    permission: CREATE,
  })
  submit(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version }: VersionDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.quotations.submit(tx, ctx, id, version));
  }

  @CommandEndpoint(':id/withdraw', {
    operationId: 'withdrawSalesQuotation',
    summary: 'Tarik kembali menjadi draft',
    permission: CREATE,
  })
  withdraw(@Actor() ctx: ActorContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.db.run(ctx, (tx) => this.quotations.withdraw(tx, ctx, id));
  }

  @CommandEndpoint(':id/accept', {
    operationId: 'acceptSalesQuotation',
    summary: 'Catat bahwa customer menerima',
    permission: CREATE,
  })
  accept(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, response }: QuotationResponseDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) =>
      this.quotations.respond(tx, ctx, id, version, 'ACCEPTED', response),
    );
  }

  @CommandEndpoint(':id/decline', {
    operationId: 'declineSalesQuotation',
    summary: 'Catat bahwa customer menolak',
    permission: CREATE,
  })
  decline(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, response }: QuotationResponseDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) =>
      this.quotations.respond(tx, ctx, id, version, 'DECLINED', response),
    );
  }

  @CommandEndpoint(':id/cancel', {
    operationId: 'cancelSalesQuotation',
    summary: 'Batalkan sebelum dijawab customer',
    permission: CREATE,
  })
  cancel(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version }: VersionDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.quotations.cancel(tx, ctx, id, version));
  }
}
