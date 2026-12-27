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
  CreateCreditNoteDto,
  CreditNoteDetailDto,
  CreditNotePageDto,
  ListCreditNotesQuery,
} from './credit-notes.dto.js';
import { CreditNotes } from './credit-notes.service.js';
import { CancelCustomerInvoiceDto } from './customer-invoices.dto.js';

const READ = 'receivable.read';
const MANAGE = 'receivable.manage';

@ApiTags('receivables')
@Controller()
export class CreditNotesController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(CreditNotes) private readonly notes: CreditNotes,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @ReadEndpoint('credit-notes', {
    operationId: 'listCreditNotes',
    summary: 'Nota kredit di BU user',
    permission: READ,
    type: CreditNotePageDto,
  })
  list(
    @Actor() ctx: ActorContext,
    @Query() query: ListCreditNotesQuery,
  ): Promise<CreditNotePageDto> {
    return this.db.run(ctx, (tx) => this.notes.list(tx, ctx, query));
  }

  @ReadEndpoint('credit-notes/:id', {
    operationId: 'getCreditNote',
    summary: 'Isi nota kredit',
    permission: READ,
    type: CreditNoteDetailDto,
  })
  detail(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<CreditNoteDetailDto> {
    return this.db.run(ctx, (tx) => this.notes.detail(tx, ctx, id));
  }

  @CreateEndpoint('credit-notes', {
    operationId: 'createCreditNote',
    summary: 'Ajukan nota kredit atas retur, atau koreksi administratif satu faktur',
    permission: MANAGE,
    type: CreatedDocumentDto,
  })
  create(
    @Actor() ctx: ActorContext,
    @IdempotencyKey() key: string,
    @Body() body: CreateCreditNoteDto,
  ): Promise<CreatedDocumentDto> {
    return this.idempotency.document(ctx, 'credit-note.create', key, body, (tx) =>
      this.notes.create(tx, ctx, body),
    );
  }

  @CommandEndpoint('credit-notes/:id/withdraw', {
    operationId: 'withdrawCreditNote',
    summary: 'Tarik sebelum diputuskan',
    permission: MANAGE,
  })
  withdraw(@Actor() ctx: ActorContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.db.run(ctx, (tx) => this.notes.withdraw(tx, ctx, id));
  }

  @CommandEndpoint('credit-notes/:id/cancel', {
    operationId: 'cancelCreditNote',
    summary: 'Batalkan yang sudah berlaku dan balik jurnalnya',
    permission: MANAGE,
  })
  cancel(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: CancelCustomerInvoiceDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.notes.cancel(tx, ctx, id, body));
  }
}
