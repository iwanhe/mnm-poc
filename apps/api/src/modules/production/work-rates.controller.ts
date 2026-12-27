import { Body, Controller, Inject, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Actor } from '../../platform/auth/auth.decorators.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService } from '../../platform/db/db.service.js';
import { CommandEndpoint, ReadEndpoint } from '../../platform/http/endpoints.js';
import { PageQuery } from '../../platform/http/fields.js';
import { CreateWorkRateDto, WorkRatePageDto } from './work-centers.dto.js';
import { WorkRates } from './work-rates.service.js';

@ApiTags('production')
@Controller('work-rates')
export class WorkRatesController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(WorkRates) private readonly rates: WorkRates,
  ) {}

  @ReadEndpoint('', {
    operationId: 'listWorkRates',
    summary: 'Riwayat tarif per jam setiap mesin',
    permission: 'work-rate.read',
    type: WorkRatePageDto,
  })
  list(@Actor() ctx: ActorContext, @Query() query: PageQuery): Promise<WorkRatePageDto> {
    return this.db.run(ctx, (tx) => this.rates.list(tx, ctx, query));
  }

  @CommandEndpoint('', {
    operationId: 'createWorkRate',
    summary: 'Tetapkan tarif mulai satu tanggal. Tarif lama tetap tersimpan',
    permission: 'work-rate.manage',
  })
  create(@Actor() ctx: ActorContext, @Body() body: CreateWorkRateDto): Promise<void> {
    return this.db.run(ctx, (tx) => this.rates.create(tx, ctx, body));
  }
}
