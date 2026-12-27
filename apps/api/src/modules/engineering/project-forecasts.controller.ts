import { Body, Controller, Inject, Param, ParseUUIDPipe } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Actor } from '../../platform/auth/auth.decorators.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService } from '../../platform/db/db.service.js';
import { CommandEndpoint, ReadEndpoint } from '../../platform/http/endpoints.js';
import { VersionDto } from '../../platform/http/fields.js';
import { ProjectForecastDto, SaveEstimateDto } from './project-forecasts.dto.js';
import { ProjectForecasts } from './project-forecasts.service.js';

@ApiTags('projects')
@Controller('projects/:id')
export class ProjectForecastsController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(ProjectForecasts) private readonly forecasts: ProjectForecasts,
  ) {}

  @ReadEndpoint('forecast', {
    operationId: 'getProjectForecast',
    summary: 'Perkiraan biaya akhir, margin, dan yang menghalangi penutupan proyek',
    permission: 'project-cost.read',
    type: ProjectForecastDto,
  })
  ofProject(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ProjectForecastDto> {
    return this.db.run(ctx, (tx) => this.forecasts.ofProject(tx, ctx, id));
  }

  @CommandEndpoint('estimate', {
    operationId: 'saveProjectEstimate',
    summary: 'Isi perkiraan sisa biaya bulan ini',
    permission: 'project.manage',
    method: 'put',
  })
  save(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SaveEstimateDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.forecasts.save(tx, ctx, id, body));
  }

  @CommandEndpoint('close', {
    operationId: 'closeProject',
    summary: 'Tutup proyek yang pekerjaannya, tagihannya, dan biayanya sudah selesai',
    permission: 'project.close',
  })
  close(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version }: VersionDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.forecasts.close(tx, ctx, id, version));
  }
}
