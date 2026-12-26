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
  CreateToolLoanDto,
  ListToolLoansQuery,
  ReturnToolsDto,
  ToolLoanDetailDto,
  ToolLoanPageDto,
  UpdateToolLoanDto,
} from './tool-loans.dto.js';
import { ToolLoansService } from './tool-loans.service.js';
import { CreatedDocumentDto } from './transfers.dto.js';

const READ = 'goods-request.read';
const CREATE = 'goods-request.create';

@ApiTags('tool-loans')
@Controller('tool-loans')
export class ToolLoansController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(ToolLoansService) private readonly loans: ToolLoansService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @ReadEndpoint('', {
    operationId: 'listToolLoans',
    summary: 'Peminjaman sendiri, departemennya, atau semua di BU sesuai role',
    permission: READ,
    type: ToolLoanPageDto,
  })
  list(@Actor() ctx: ActorContext, @Query() query: ListToolLoansQuery): Promise<ToolLoanPageDto> {
    return this.db.run(ctx, (tx) => this.loans.list(tx, ctx, query));
  }

  @ReadEndpoint(':id', {
    operationId: 'getToolLoan',
    summary: 'Peminjaman beserta baris dan riwayat approval',
    permission: READ,
    type: ToolLoanDetailDto,
  })
  detail(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ToolLoanDetailDto> {
    return this.db.run(ctx, (tx) => this.loans.detail(tx, ctx, id));
  }

  @CreateEndpoint('', {
    operationId: 'createToolLoan',
    summary: 'Simpan draft',
    permission: CREATE,
    type: CreatedDocumentDto,
  })
  create(
    @Actor() ctx: ActorContext,
    @IdempotencyKey() key: string,
    @Body() body: CreateToolLoanDto,
  ): Promise<CreatedDocumentDto> {
    return this.idempotency.document(ctx, 'tool-loan.create', key, body, (tx) =>
      this.loans.create(tx, ctx, body),
    );
  }

  @CommandEndpoint(':id', {
    operationId: 'updateToolLoan',
    summary: 'Ubah draft atau yang ditolak; semua baris diganti',
    permission: CREATE,
    method: 'put',
  })
  update(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, ...input }: UpdateToolLoanDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.loans.update(tx, ctx, id, version, input));
  }

  @CommandEndpoint(':id/submit', {
    operationId: 'submitToolLoan',
    summary: 'Ajukan ke supervisor departemen',
    permission: CREATE,
  })
  submit(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version }: VersionDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.loans.submit(tx, ctx, id, version));
  }

  @CommandEndpoint(':id/withdraw', {
    operationId: 'withdrawToolLoan',
    summary: 'Tarik kembali menjadi draft',
    permission: CREATE,
  })
  withdraw(@Actor() ctx: ActorContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.db.run(ctx, (tx) => this.loans.withdraw(tx, ctx, id));
  }

  @CommandEndpoint(':id/lend', {
    operationId: 'lendTools',
    summary: 'Serahkan tools ke peminjam (REQ-5.20)',
    permission: 'stock.post',
  })
  lend(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version }: VersionDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.loans.lend(tx, ctx, id, version));
  }

  @CommandEndpoint(':id/return', {
    operationId: 'returnTools',
    summary: 'Terima kembali semua tools (REQ-5.21)',
    permission: 'stock.post',
  })
  return(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, note }: ReturnToolsDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.loans.return(tx, ctx, id, version, note ?? null));
  }

  @CommandEndpoint(':id/cancel', {
    operationId: 'cancelToolLoan',
    summary: 'Batalkan sebelum diserahkan',
    permission: 'goods-request.close',
  })
  cancel(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version }: VersionDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.loans.cancel(tx, ctx, id, version));
  }
}
