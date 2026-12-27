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
  CloseInquiryDto,
  InquiryDetailDto,
  InquiryPageDto,
  ListInquiriesQuery,
  SaveInquiryDto,
  UpdateInquiryDto,
} from './inquiries.dto.js';
import { InquiriesService } from './inquiries.service.js';

const READ = 'inquiry.read';
const CREATE = 'inquiry.create';

@ApiTags('inquiries')
@Controller('inquiries')
export class InquiriesController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(InquiriesService) private readonly inquiries: InquiriesService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @ReadEndpoint('', {
    operationId: 'listInquiries',
    summary: 'Inquiry di BU user',
    permission: READ,
    type: InquiryPageDto,
  })
  list(@Actor() ctx: ActorContext, @Query() query: ListInquiriesQuery): Promise<InquiryPageDto> {
    return this.db.run(ctx, (tx) => this.inquiries.list(tx, ctx, query));
  }

  @ReadEndpoint(':id', {
    operationId: 'getInquiry',
    summary: 'Inquiry beserta estimasi dan quotation',
    permission: READ,
    type: InquiryDetailDto,
  })
  detail(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<InquiryDetailDto> {
    return this.db.run(ctx, (tx) => this.inquiries.detail(tx, ctx, id));
  }

  @CreateEndpoint('', {
    operationId: 'createInquiry',
    summary: 'Catat permintaan customer',
    permission: CREATE,
    type: CreatedDocumentDto,
  })
  create(
    @Actor() ctx: ActorContext,
    @IdempotencyKey() key: string,
    @Body() body: SaveInquiryDto,
  ): Promise<CreatedDocumentDto> {
    return this.idempotency.document(ctx, 'inquiry.create', key, body, (tx) =>
      this.inquiries.create(tx, ctx, body),
    );
  }

  @CommandEndpoint(':id', {
    operationId: 'updateInquiry',
    summary: 'Ubah selama belum dipakai estimasi atau quotation',
    permission: CREATE,
    method: 'put',
  })
  update(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, ...input }: UpdateInquiryDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.inquiries.update(tx, ctx, id, version, input));
  }

  @CommandEndpoint(':id/close', {
    operationId: 'closeInquiry',
    summary: 'Tutup inquiry yang tidak dilanjutkan',
    permission: CREATE,
  })
  close(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, reason }: CloseInquiryDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.inquiries.close(tx, ctx, id, version, reason));
  }
}
