import { Body, Controller, Inject, Param, ParseUUIDPipe } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Actor } from '../../platform/auth/auth.decorators.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService } from '../../platform/db/db.service.js';
import { CommandEndpoint, ReadEndpoint } from '../../platform/http/endpoints.js';
import { MonthEndDto, RunMonthEndDto } from './month-end.dto.js';
import { MonthEnd } from './month-end.service.js';

@ApiTags('finance')
@Controller('fiscal-periods/:id/month-end')
export class MonthEndController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(MonthEnd) private readonly monthEnd: MonthEnd,
  ) {}

  @ReadEndpoint('', {
    operationId: 'getMonthEnd',
    summary: 'Biaya yang belum terserap dan pendapatan proyek satu bulan, per BU',
    permission: 'finance.read',
    type: MonthEndDto,
  })
  detail(@Actor() ctx: ActorContext, @Param('id', ParseUUIDPipe) id: string): Promise<MonthEndDto> {
    return this.db.run(ctx, (tx) => this.monthEnd.detail(tx, ctx, id));
  }

  @CommandEndpoint('', {
    operationId: 'runMonthEnd',
    summary: 'Bukukan selisihnya untuk satu BU. Bisa diulang setelah ada transaksi susulan',
    permission: 'month-end.run',
  })
  run(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { businessUnitId }: RunMonthEndDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.monthEnd.run(tx, ctx, id, businessUnitId));
  }
}
