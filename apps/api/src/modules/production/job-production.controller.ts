import { Body, Controller, Inject, Param, ParseUUIDPipe } from '@nestjs/common';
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
  CancelOutputDto,
  CancelReportDto,
  CreateReportDto,
  JobProductionDto,
  ReceiveOutputDto,
} from './job-production.dto.js';
import { JobProduction } from './job-production.service.js';

const REPORT = 'production-report.create';
const RECEIVE = 'job-output.receive';
const COMPLETE = 'job.complete';

@ApiTags('jobs')
@Controller()
export class JobProductionController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(JobProduction) private readonly production: JobProduction,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @ReadEndpoint('jobs/:id/production', {
    operationId: 'getJobProduction',
    summary: 'Kemajuan proses, laporan produksi, dan hasil yang masuk stok',
    permission: 'job.read',
    type: JobProductionDto,
  })
  detail(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<JobProductionDto> {
    return this.db.run(ctx, (tx) => this.production.detail(tx, ctx, id));
  }

  @CreateEndpoint('jobs/:id/reports', {
    operationId: 'createProductionReport',
    summary: 'Catat hasil, jam kerja, dan waste satu proses di satu shift',
    permission: REPORT,
    type: CreatedDocumentDto,
  })
  report(
    @Actor() ctx: ActorContext,
    @IdempotencyKey() key: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: CreateReportDto,
  ): Promise<CreatedDocumentDto> {
    return this.idempotency.document(ctx, 'production-report.create', key, { ...body, id }, (tx) =>
      this.production.report(tx, ctx, id, body),
    );
  }

  @CommandEndpoint('production-reports/:id/cancel', {
    operationId: 'cancelProductionReport',
    summary: 'Batalkan laporan beserta biaya dan waste-nya',
    permission: REPORT,
  })
  cancelReport(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, reason }: CancelReportDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.production.cancelReport(tx, ctx, id, version, reason));
  }

  @CommandEndpoint('jobs/:id/outputs', {
    operationId: 'receiveJobOutput',
    summary: 'Terima hasil baik ke stok sebagai lot',
    permission: RECEIVE,
  })
  receive(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReceiveOutputDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.production.receive(tx, ctx, id, body));
  }

  @CommandEndpoint('jobs/:id/outputs/cancel', {
    operationId: 'cancelJobOutput',
    summary: 'Batalkan penerimaan hasil yang belum dipakai',
    permission: RECEIVE,
  })
  cancelOutput(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: CancelOutputDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.production.cancelOutput(tx, ctx, id, body));
  }

  @CommandEndpoint('jobs/:id/complete', {
    operationId: 'completeJob',
    summary: 'Nyatakan produksinya selesai; sisa pesanan materialnya dilepas',
    permission: COMPLETE,
  })
  complete(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version }: VersionDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.production.complete(tx, ctx, id, version));
  }

  @CommandEndpoint('jobs/:id/resume', {
    operationId: 'resumeJob',
    summary: 'Lanjutkan produksi Job yang sudah selesai',
    permission: COMPLETE,
  })
  resume(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version }: VersionDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.production.resume(tx, ctx, id, version));
  }
}
