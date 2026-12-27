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
  CancelJobDto,
  CreateJobDto,
  JobDetailDto,
  JobPageDto,
  ListJobsQuery,
  UpdateJobDto,
} from './jobs.dto.js';
import { JobsService } from './jobs.service.js';

const READ = 'job.read';
const CREATE = 'job.create';

@ApiTags('jobs')
@Controller('jobs')
export class JobsController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @ReadEndpoint('', {
    operationId: 'listJobs',
    summary: 'Job Order di BU user',
    permission: READ,
    type: JobPageDto,
  })
  list(@Actor() ctx: ActorContext, @Query() query: ListJobsQuery): Promise<JobPageDto> {
    return this.db.run(ctx, (tx) => this.jobs.list(tx, ctx, query));
  }

  @ReadEndpoint(':id', {
    operationId: 'getJob',
    summary: 'Job Order beserta kebutuhan material, proses, dan Job turunannya',
    permission: READ,
    type: JobDetailDto,
  })
  detail(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<JobDetailDto> {
    return this.db.run(ctx, (tx) => this.jobs.detail(tx, ctx, id));
  }

  @CreateEndpoint('', {
    operationId: 'createJob',
    summary: 'Buat draft dari baris Sales Order, quotation, atau kebutuhan internal',
    permission: CREATE,
    type: CreatedDocumentDto,
  })
  create(
    @Actor() ctx: ActorContext,
    @IdempotencyKey() key: string,
    @Body() body: CreateJobDto,
  ): Promise<CreatedDocumentDto> {
    return this.idempotency.document(ctx, 'job.create', key, body, (tx) =>
      this.jobs.create(tx, ctx, body),
    );
  }

  @CommandEndpoint(':id', {
    operationId: 'updateJob',
    summary: 'Ubah draft atau yang ditolak; kebutuhannya dihitung ulang',
    permission: CREATE,
    method: 'put',
  })
  update(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, ...input }: UpdateJobDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.jobs.update(tx, ctx, id, version, input));
  }

  @CommandEndpoint(':id/submit', {
    operationId: 'submitJob',
    summary: 'Ajukan ke Manajer Produksi',
    permission: CREATE,
  })
  submit(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version }: VersionDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.jobs.submit(tx, ctx, id, version));
  }

  @CommandEndpoint(':id/withdraw', {
    operationId: 'withdrawJob',
    summary: 'Tarik kembali menjadi draft',
    permission: CREATE,
  })
  withdraw(@Actor() ctx: ActorContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.db.run(ctx, (tx) => this.jobs.withdraw(tx, ctx, id));
  }

  @CommandEndpoint(':id/cancel', {
    operationId: 'cancelJob',
    summary: 'Batalkan Job yang belum berjalan, beserta turunannya',
    permission: CREATE,
  })
  cancel(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, reason }: CancelJobDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.jobs.cancel(tx, ctx, id, version, reason));
  }
}
