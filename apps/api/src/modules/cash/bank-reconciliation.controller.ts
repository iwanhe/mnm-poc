import {
  Body,
  Controller,
  Inject,
  Param,
  ParseUUIDPipe,
  Query,
  UploadedFile,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Actor } from '../../platform/auth/auth.decorators.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService } from '../../platform/db/db.service.js';
import { cleanName, FileUpload, type RawUpload } from '../../platform/files/upload.js';
import { CommandEndpoint, ReadEndpoint } from '../../platform/http/endpoints.js';
import {
  BankMatchPageDto,
  ListBankMatchesQuery,
  MatchBankDto,
  ReconciliationDto,
  UnmatchBankDto,
} from './bank-reconciliation.dto.js';
import { BankReconciliation } from './bank-reconciliation.service.js';
import { readStatement } from './bank-statement-csv.js';

const READ = 'bank.read';
const MANAGE = 'bank.manage';

@ApiTags('cash')
@Controller()
export class BankReconciliationController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(BankReconciliation) private readonly banks: BankReconciliation,
  ) {}

  @ReadEndpoint('bank-accounts/:id/reconciliation', {
    operationId: 'getBankReconciliation',
    summary: 'Saldo buku dan bank, serta yang belum cocok',
    permission: READ,
    type: ReconciliationDto,
  })
  overview(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ReconciliationDto> {
    return this.db.run(ctx, (tx) => this.banks.overview(tx, ctx, id));
  }

  @ReadEndpoint('bank-accounts/:id/matches', {
    operationId: 'listBankMatches',
    summary: 'Yang sudah dicocokkan, dari yang terbaru',
    permission: READ,
    type: BankMatchPageDto,
  })
  matches(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: ListBankMatchesQuery,
  ): Promise<BankMatchPageDto> {
    return this.db.run(ctx, (tx) => this.banks.matches(tx, ctx, id, query));
  }

  @CommandEndpoint('bank-accounts/:id/statements', {
    operationId: 'importBankStatement',
    summary: 'Impor mutasi bank dari CSV; baris yang sudah ada dilewati',
    permission: MANAGE,
  })
  @FileUpload()
  importStatement(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: RawUpload | undefined,
  ): Promise<void> {
    const rows = readStatement(file?.buffer);
    return this.db.run(ctx, (tx) =>
      this.banks.importStatement(tx, ctx, id, cleanName(file!.originalname), rows),
    );
  }

  @CommandEndpoint('bank-accounts/:id/matches', {
    operationId: 'matchBankLines',
    summary: 'Cocokkan mutasi dan jurnal yang jumlahnya sama',
    permission: MANAGE,
  })
  match(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: MatchBankDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.banks.match(tx, ctx, id, body));
  }

  @CommandEndpoint('bank-accounts/:id/matches/auto', {
    operationId: 'matchBankAutomatically',
    summary: 'Cocokkan pasangan yang tidak meragukan',
    permission: MANAGE,
  })
  matchAutomatically(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.banks.matchAutomatically(tx, ctx, id));
  }

  @CommandEndpoint('bank-matches/:id/cancel', {
    operationId: 'cancelBankMatch',
    summary: 'Batalkan pencocokan',
    permission: MANAGE,
  })
  cancel(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { reason }: UnmatchBankDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.banks.cancel(tx, ctx, id, reason));
  }
}
