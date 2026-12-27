import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  StreamableFile,
  UploadedFile,
} from '@nestjs/common';
import {
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import { Actor, RequirePermission } from '../../platform/auth/auth.decorators.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService } from '../../platform/db/db.service.js';
import { FileStore } from '../../platform/files/file-store.js';
import {
  downloadOf,
  FileUpload,
  inspectUpload,
  type RawUpload,
} from '../../platform/files/upload.js';
import { CommandEndpoint, CreateEndpoint, ReadEndpoint } from '../../platform/http/endpoints.js';
import { ErrorDto } from '../../platform/http/error.dto.js';
import { VersionDto } from '../../platform/http/fields.js';
import { IdempotencyKey } from '../../platform/idempotency/idempotency-key.decorator.js';
import { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import { CreatedDocumentDto } from '../inventory/transfers.dto.js';
import {
  AcceptClaimDto,
  ClaimContentDto,
  ClaimDetailDto,
  ClaimReasonDto,
  ProjectProgressDto,
  SaveContractAmountsDto,
  UpdateClaimDto,
} from './progress-claims.dto.js';
import { ProgressClaims } from './progress-claims.service.js';

const READ = 'project-cost.read';
const MANAGE = 'project.manage';

@ApiTags('projects')
@Controller()
export class ProgressClaimsController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(FileStore) private readonly files: FileStore,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
    @Inject(ProgressClaims) private readonly claims: ProgressClaims,
  ) {}

  @ReadEndpoint('projects/:id/progress', {
    operationId: 'getProjectProgress',
    summary: 'Progres yang disetujui customer, dan klaim-klaimnya',
    permission: READ,
    type: ProjectProgressDto,
  })
  ofProject(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ProjectProgressDto> {
    return this.db.run(ctx, (tx) => this.claims.ofProject(tx, ctx, id));
  }

  @CommandEndpoint('projects/:id/contract-amounts', {
    operationId: 'saveContractAmounts',
    summary: 'Bagi nilai kontrak ke setiap pekerjaan',
    permission: MANAGE,
    method: 'put',
  })
  saveAmounts(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SaveContractAmountsDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.claims.saveAmounts(tx, ctx, id, body));
  }

  @CreateEndpoint('projects/:id/progress-claims', {
    operationId: 'createProgressClaim',
    summary: 'Buat klaim progres; persennya kumulatif',
    permission: MANAGE,
    type: CreatedDocumentDto,
  })
  create(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @IdempotencyKey() key: string,
    @Body() body: ClaimContentDto,
  ): Promise<CreatedDocumentDto> {
    return this.idempotency.document(ctx, 'progress-claim.create', key, { id, ...body }, (tx) =>
      this.claims.create(tx, ctx, id, body),
    );
  }

  @ReadEndpoint('progress-claims/:id', {
    operationId: 'getProgressClaim',
    summary: 'Isi klaim, lampiran, dan persetujuannya',
    permission: READ,
    type: ClaimDetailDto,
  })
  detail(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ClaimDetailDto> {
    return this.db.run(ctx, (tx) => this.claims.detail(tx, ctx, id));
  }

  @CommandEndpoint('progress-claims/:id', {
    operationId: 'updateProgressClaim',
    summary: 'Ubah draft atau yang ditolak',
    permission: MANAGE,
    method: 'put',
  })
  update(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateClaimDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.claims.update(tx, ctx, id, body));
  }

  @CommandEndpoint('progress-claims/:id/submit', {
    operationId: 'submitProgressClaim',
    summary: 'Ajukan sertifikasi; progres yang turun juga ke Direktur',
    permission: MANAGE,
  })
  submit(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version }: VersionDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.claims.submit(tx, ctx, id, version));
  }

  @CommandEndpoint('progress-claims/:id/withdraw', {
    operationId: 'withdrawProgressClaim',
    summary: 'Tarik kembali menjadi draft',
    permission: MANAGE,
  })
  withdraw(@Actor() ctx: ActorContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.db.run(ctx, (tx) => this.claims.withdraw(tx, ctx, id));
  }

  @CommandEndpoint('progress-claims/:id/cancel', {
    operationId: 'cancelProgressClaim',
    summary: 'Batalkan draft atau yang ditolak',
    permission: MANAGE,
  })
  cancel(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ClaimReasonDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.claims.cancel(tx, ctx, id, body));
  }

  @CommandEndpoint('progress-claims/:id/accept', {
    operationId: 'acceptProgressClaim',
    summary: 'Catat persetujuan customer (BAST)',
    permission: MANAGE,
  })
  accept(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: AcceptClaimDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.claims.accept(tx, ctx, id, body));
  }

  @CommandEndpoint('progress-claims/:id/return', {
    operationId: 'returnProgressClaim',
    summary: 'Customer meminta perubahan',
    permission: MANAGE,
  })
  returnClaim(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ClaimReasonDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.claims.returnClaim(tx, ctx, id, body));
  }

  @CommandEndpoint('progress-claims/:id/evidence', {
    operationId: 'attachProgressEvidence',
    summary: 'Lampirkan bukti progres, atau BAST setelah klaim disertifikasi',
    permission: MANAGE,
  })
  @FileUpload()
  async attach(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: RawUpload | undefined,
  ): Promise<void> {
    const upload = inspectUpload(file);
    const key = await this.files.save(file!.buffer);
    try {
      await this.db.run(ctx, (tx) => this.claims.attach(tx, ctx, id, upload, key));
    } catch (error) {
      await this.files.remove(key);
      throw error;
    }
  }

  @CommandEndpoint('progress-claims/:id/evidence/:evidenceId/remove', {
    operationId: 'removeProgressEvidence',
    summary: 'Hapus lampiran selama klaimnya masih disiapkan',
    permission: MANAGE,
  })
  async detach(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('evidenceId', ParseUUIDPipe) evidenceId: string,
  ): Promise<void> {
    await this.files.remove(
      await this.db.run(ctx, (tx) => this.claims.detach(tx, ctx, id, evidenceId)),
    );
  }

  @Get('progress-claims/:id/evidence/:evidenceId')
  @RequirePermission(READ)
  @ApiOperation({ operationId: 'downloadProgressEvidence', summary: 'Unduh satu lampiran' })
  @ApiProduces('application/octet-stream')
  @ApiOkResponse({ schema: { type: 'string', format: 'binary' } })
  @ApiForbiddenResponse({ type: ErrorDto })
  @ApiNotFoundResponse({ type: ErrorDto })
  async download(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('evidenceId', ParseUUIDPipe) evidenceId: string,
  ): Promise<StreamableFile> {
    const file = await this.db.run(ctx, (tx) => this.claims.file(tx, ctx, id, evidenceId));
    return new StreamableFile(await this.files.read(file.storageKey), downloadOf(file));
  }
}
