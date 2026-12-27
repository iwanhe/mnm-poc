import { Body, Controller, Inject, Param, ParseUUIDPipe } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Actor } from '../../platform/auth/auth.decorators.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService } from '../../platform/db/db.service.js';
import { CommandEndpoint, ReadEndpoint } from '../../platform/http/endpoints.js';
import { ReopenPeriodDto } from '../finance/finance.dto.js';
import { PeriodClosingDto } from './period-closing.dto.js';
import { PeriodClosing } from './period-closing.service.js';

const PERMISSION = 'finance-setup.manage';

@ApiTags('finance')
@Controller('fiscal-periods/:id')
export class PeriodClosingController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(PeriodClosing) private readonly closing: PeriodClosing,
  ) {}

  @ReadEndpoint('closing', {
    operationId: 'getPeriodClosing',
    summary: 'Checklist penutupan periode',
    permission: 'finance.read',
    type: PeriodClosingDto,
  })
  detail(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<PeriodClosingDto> {
    return this.db.run(ctx, (tx) => this.closing.detail(tx, ctx, id));
  }

  @CommandEndpoint('close', {
    operationId: 'closeFiscalPeriod',
    summary: 'Tutup periode setelah semua checklist beres. Desember sekaligus menutup tahunnya',
    permission: PERMISSION,
  })
  close(@Actor() ctx: ActorContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.db.run(ctx, (tx) => this.closing.close(tx, ctx, id));
  }

  @CommandEndpoint('reopen', {
    operationId: 'reopenFiscalPeriod',
    summary: 'Minta periode yang terakhir ditutup dibuka lagi. Diputuskan Direktur',
    permission: PERMISSION,
  })
  reopen(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { reason }: ReopenPeriodDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.closing.requestReopen(tx, ctx, id, reason));
  }

  @CommandEndpoint('withdraw-reopen', {
    operationId: 'withdrawReopenFiscalPeriod',
    summary: 'Tarik permintaan buka kembali',
    permission: PERMISSION,
  })
  withdraw(@Actor() ctx: ActorContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.db.run(ctx, (tx) => this.closing.withdraw(tx, ctx, id));
  }
}
