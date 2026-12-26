import { Controller, Get, Inject, Param, Query, StreamableFile } from '@nestjs/common';
import {
  ApiBadRequestResponse,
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
import { ReadEndpoint } from '../../platform/http/endpoints.js';
import { ErrorDto } from '../../platform/http/error.dto.js';
import { ReportDto, ReportQuery, ReportSummaryDto } from './reports.dto.js';
import { ReportsService } from './reports.service.js';

const READ = 'report.read';

@ApiTags('reports')
@Controller('reports')
export class ReportsController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(ReportsService) private readonly reports: ReportsService,
  ) {}

  @ReadEndpoint('', {
    operationId: 'listReports',
    summary: 'Laporan yang boleh dilihat user',
    permission: READ,
    type: [ReportSummaryDto],
  })
  list(@Actor() ctx: ActorContext): ReportSummaryDto[] {
    return this.reports.available(ctx);
  }

  @ReadEndpoint(':key', {
    operationId: 'getReport',
    summary: 'Isi laporan di BU yang boleh dibaca user',
    permission: READ,
    type: ReportDto,
  })
  @ApiNotFoundResponse({ type: ErrorDto })
  run(
    @Actor() ctx: ActorContext,
    @Param('key') key: string,
    @Query() query: ReportQuery,
  ): Promise<ReportDto> {
    return this.db.run(ctx, (tx) => this.reports.run(tx, ctx, key, query));
  }

  @Get(':key/export')
  @RequirePermission('report-export.read')
  @ApiOperation({ operationId: 'exportReport', summary: 'Unduh seluruh hasil filter sebagai CSV' })
  @ApiProduces('text/csv')
  @ApiOkResponse({ schema: { type: 'string' } })
  @ApiBadRequestResponse({ type: ErrorDto })
  @ApiForbiddenResponse({ type: ErrorDto })
  @ApiNotFoundResponse({ type: ErrorDto })
  async export(
    @Actor() ctx: ActorContext,
    @Param('key') key: string,
    @Query() { search, businessUnitId, from, to }: ReportQuery,
  ): Promise<StreamableFile> {
    const { filename, content } = await this.db.run(ctx, (tx) =>
      this.reports.export(tx, ctx, key, { search, businessUnitId, from, to }),
    );
    return new StreamableFile(Buffer.from(content), {
      type: 'text/csv; charset=utf-8',
      disposition: `attachment; filename="${filename}"`,
    });
  }
}
