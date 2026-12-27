import { Body, Controller, Inject, Param, ParseUUIDPipe } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Actor } from '../../platform/auth/auth.decorators.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService } from '../../platform/db/db.service.js';
import { CommandEndpoint, ReadEndpoint } from '../../platform/http/endpoints.js';
import { VersionDto } from '../../platform/http/fields.js';
import { JobClosing } from './job-closing.service.js';
import { JobCostDto, ReopenJobDto } from './job-cost.dto.js';

const CLOSE = 'job.close';

@ApiTags('jobs')
@Controller('jobs/:id')
export class JobCostController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(JobClosing) private readonly closing: JobClosing,
  ) {}

  @ReadEndpoint('cost', {
    operationId: 'getJobCost',
    summary: 'Biaya estimasi dan aktual per jenis, saldo WIP, dan hasil penutupannya',
    permission: 'job-cost.read',
    type: JobCostDto,
  })
  cost(@Actor() ctx: ActorContext, @Param('id', ParseUUIDPipe) id: string): Promise<JobCostDto> {
    return this.db.run(ctx, (tx) => this.closing.cost(tx, ctx, id));
  }

  @CommandEndpoint('close', {
    operationId: 'closeJob',
    summary: 'Tutup Job; selisih biayanya dibagi ke stok, Job pemakai, dan HPP',
    permission: CLOSE,
  })
  close(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version }: VersionDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.closing.close(tx, ctx, id, version));
  }

  @CommandEndpoint('reopen', {
    operationId: 'reopenJob',
    summary: 'Ajukan buka kembali ke Direktur, di bulan yang sama dengan penutupannya',
    permission: CLOSE,
  })
  reopen(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, reason }: ReopenJobDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.closing.requestReopen(tx, ctx, id, version, reason));
  }

  @CommandEndpoint('reopen/withdraw', {
    operationId: 'withdrawJobReopen',
    summary: 'Tarik pengajuan buka kembali',
    permission: CLOSE,
  })
  withdraw(@Actor() ctx: ActorContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.db.run(ctx, (tx) => this.closing.withdrawReopen(tx, ctx, id));
  }
}
