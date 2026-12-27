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
import { ReferenceDto } from '../master-data/organization.dto.js';
import {
  CancelManualJournalDto,
  UpdateManualJournalDto,
  SaveManualJournalDto,
  ManualJournalDetailDto,
  ManualJournalPageDto,
  ListManualJournalsQuery,
} from './manual-journals.dto.js';
import { ManualJournals } from './manual-journals.service.js';

const READ = 'finance.read';
const MANAGE = 'manual-journal.manage';

@ApiTags('finance')
@Controller('manual-journals')
export class ManualJournalsController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(ManualJournals) private readonly journals: ManualJournals,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @ReadEndpoint('', {
    operationId: 'listManualJournals',
    summary: 'Jurnal manual di BU user',
    permission: READ,
    type: ManualJournalPageDto,
  })
  list(
    @Actor() ctx: ActorContext,
    @Query() query: ListManualJournalsQuery,
  ): Promise<ManualJournalPageDto> {
    return this.db.run(ctx, (tx) => this.journals.list(tx, ctx, query));
  }

  @ReadEndpoint('accounts', {
    operationId: 'listManualJournalAccounts',
    summary: 'Akun yang boleh dipakai jurnal manual',
    permission: READ,
    type: [ReferenceDto],
  })
  accounts(@Actor() ctx: ActorContext): Promise<ReferenceDto[]> {
    return this.db.run(ctx, (tx) => this.journals.accounts(tx));
  }

  @ReadEndpoint(':id', {
    operationId: 'getManualJournal',
    summary: 'Isi jurnal manual',
    permission: READ,
    type: ManualJournalDetailDto,
  })
  detail(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ManualJournalDetailDto> {
    return this.db.run(ctx, (tx) => this.journals.detail(tx, ctx, id));
  }

  @CreateEndpoint('', {
    operationId: 'createManualJournal',
    summary: 'Simpan draft jurnal manual',
    permission: MANAGE,
    type: CreatedDocumentDto,
  })
  create(
    @Actor() ctx: ActorContext,
    @IdempotencyKey() key: string,
    @Body() body: SaveManualJournalDto,
  ): Promise<CreatedDocumentDto> {
    return this.idempotency.document(ctx, 'manual-journal.create', key, body, (tx) =>
      this.journals.create(tx, ctx, body),
    );
  }

  @CommandEndpoint(':id', {
    operationId: 'updateManualJournal',
    summary: 'Ubah draft atau yang ditolak',
    permission: MANAGE,
    method: 'put',
  })
  update(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateManualJournalDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.journals.update(tx, ctx, id, body));
  }

  @CommandEndpoint(':id/submit', {
    operationId: 'submitManualJournal',
    summary: 'Ajukan ke Finance lain, ditambah Direktur di atas Rp50 juta',
    permission: MANAGE,
  })
  submit(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version }: VersionDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.journals.submit(tx, ctx, id, version));
  }

  @CommandEndpoint(':id/withdraw', {
    operationId: 'withdrawManualJournal',
    summary: 'Tarik kembali menjadi draft',
    permission: MANAGE,
  })
  withdraw(@Actor() ctx: ActorContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.db.run(ctx, (tx) => this.journals.withdraw(tx, ctx, id));
  }

  @CommandEndpoint(':id/cancel', {
    operationId: 'cancelManualJournal',
    summary: 'Batalkan; yang sudah dibukukan dibalik jurnalnya',
    permission: MANAGE,
  })
  cancel(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: CancelManualJournalDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.journals.cancel(tx, ctx, id, body));
  }
}
