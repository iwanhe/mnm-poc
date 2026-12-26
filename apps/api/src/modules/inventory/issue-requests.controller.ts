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
  CreateIssueRequestDto,
  IssueGoodsDto,
  IssueRequestDetailDto,
  IssueRequestPageDto,
  ListIssueRequestsQuery,
  ReturnOldPartDto,
  ReverseIssueDto,
  UpdateIssueRequestDto,
} from './issue-requests.dto.js';
import { IssueRequestsService } from './issue-requests.service.js';
import { CreatedDocumentDto } from './transfers.dto.js';

const READ = 'goods-request.read';
const CREATE = 'goods-request.create';

@ApiTags('issue-requests')
@Controller('issue-requests')
export class IssueRequestsController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(IssueRequestsService) private readonly requests: IssueRequestsService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @ReadEndpoint('', {
    operationId: 'listIssueRequests',
    summary: 'Permintaan sendiri, departemennya, atau semua di BU sesuai role',
    permission: READ,
    type: IssueRequestPageDto,
  })
  list(
    @Actor() ctx: ActorContext,
    @Query() query: ListIssueRequestsQuery,
  ): Promise<IssueRequestPageDto> {
    return this.db.run(ctx, (tx) => this.requests.list(tx, ctx, query));
  }

  @ReadEndpoint(':id', {
    operationId: 'getIssueRequest',
    summary: 'Permintaan beserta baris, pengeluaran, dan riwayat approval',
    permission: READ,
    type: IssueRequestDetailDto,
  })
  detail(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<IssueRequestDetailDto> {
    return this.db.run(ctx, (tx) => this.requests.detail(tx, ctx, id));
  }

  @CreateEndpoint('', {
    operationId: 'createIssueRequest',
    summary: 'Simpan draft',
    permission: CREATE,
    type: CreatedDocumentDto,
  })
  create(
    @Actor() ctx: ActorContext,
    @IdempotencyKey() key: string,
    @Body() body: CreateIssueRequestDto,
  ): Promise<CreatedDocumentDto> {
    return this.idempotency.document(ctx, 'issue-request.create', key, body, (tx) =>
      this.requests.create(tx, ctx, body),
    );
  }

  @CommandEndpoint(':id', {
    operationId: 'updateIssueRequest',
    summary: 'Ubah draft atau yang ditolak; semua baris diganti',
    permission: CREATE,
    method: 'put',
  })
  update(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, ...input }: UpdateIssueRequestDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.requests.update(tx, ctx, id, version, input));
  }

  @CommandEndpoint(':id/submit', {
    operationId: 'submitIssueRequest',
    summary: 'Ajukan ke supervisor departemen (REQ-5.14)',
    permission: CREATE,
  })
  submit(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version }: VersionDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.requests.submit(tx, ctx, id, version));
  }

  @CommandEndpoint(':id/withdraw', {
    operationId: 'withdrawIssueRequest',
    summary: 'Tarik kembali menjadi draft',
    permission: CREATE,
  })
  withdraw(@Actor() ctx: ActorContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.db.run(ctx, (tx) => this.requests.withdraw(tx, ctx, id));
  }

  @CommandEndpoint(':id/issue', {
    operationId: 'issueGoods',
    summary: 'Keluarkan barang, sebagian atau penuh (REQ-5.16)',
    permission: 'stock.post',
  })
  issue(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: IssueGoodsDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.requests.issue(tx, ctx, id, body));
  }

  @CommandEndpoint(':id/reverse-issue', {
    operationId: 'reverseIssue',
    summary: 'Batalkan pengeluaran, sebagian atau penuh',
    permission: 'stock.post',
  })
  reverseIssue(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReverseIssueDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.requests.reverseIssue(tx, ctx, id, body));
  }

  @CommandEndpoint(':id/return-old-part', {
    operationId: 'returnOldPart',
    summary: 'Terima sparepart bekas (REQ-5.19)',
    permission: 'stock.post',
  })
  returnOldPart(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReturnOldPartDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.requests.returnOldPart(tx, ctx, id, body));
  }

  @CommandEndpoint(':id/close', {
    operationId: 'closeIssueRequest',
    summary: 'Tutup sisa yang tidak dipenuhi (REQ-5.18)',
    permission: 'goods-request.close',
  })
  close(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version }: VersionDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.requests.close(tx, ctx, id, version));
  }
}
