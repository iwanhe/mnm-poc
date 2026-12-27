import { Body, Controller, Inject, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Actor } from '../../platform/auth/auth.decorators.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService } from '../../platform/db/db.service.js';
import { CommandEndpoint, CreateEndpoint, ReadEndpoint } from '../../platform/http/endpoints.js';
import { IdempotencyKey } from '../../platform/idempotency/idempotency-key.decorator.js';
import { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import { CreatedDocumentDto } from '../inventory/transfers.dto.js';
import {
  CancelProjectDto,
  CostControlLineDto,
  CreateProjectDto,
  CreateWbsDto,
  ListProjectsQuery,
  ProjectDetailDto,
  ProjectPageDto,
  ProjectSourceDto,
  RenameWbsDto,
  SaveBoqDto,
  UpdateProjectDto,
} from './projects.dto.js';
import { ProjectsService } from './projects.service.js';

const READ = 'project.read';
const MANAGE = 'project.manage';

@ApiTags('projects')
@Controller('projects')
export class ProjectsController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(ProjectsService) private readonly projects: ProjectsService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @ReadEndpoint('', {
    operationId: 'listProjects',
    summary: 'Proyek di BU user',
    permission: READ,
    type: ProjectPageDto,
  })
  list(@Actor() ctx: ActorContext, @Query() query: ListProjectsQuery): Promise<ProjectPageDto> {
    return this.db.run(ctx, (tx) => this.projects.list(tx, ctx, query));
  }

  @ReadEndpoint('sources', {
    operationId: 'listProjectSources',
    summary: 'Quotation Engineering yang diterima customer dan belum dikerjakan',
    permission: MANAGE,
    type: [ProjectSourceDto],
  })
  sources(@Actor() ctx: ActorContext): Promise<ProjectSourceDto[]> {
    return this.db.run(ctx, (tx) => this.projects.sources(tx, ctx));
  }

  @ReadEndpoint(':id', {
    operationId: 'getProject',
    summary: 'Kontrak, WBS, BOQ, dan versi anggarannya',
    permission: READ,
    type: ProjectDetailDto,
  })
  detail(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ProjectDetailDto> {
    return this.db.run(ctx, (tx) => this.projects.detail(tx, ctx, id));
  }

  @ReadEndpoint(':id/cost-control', {
    operationId: 'getProjectCostControl',
    summary: 'Anggaran dibandingkan dengan pesanan, barang yang diterima, dan biaya aktual',
    permission: 'project-cost.read',
    type: [CostControlLineDto],
  })
  costControl(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<CostControlLineDto[]> {
    return this.db.run(ctx, (tx) => this.projects.costControl(tx, ctx, id));
  }

  @CreateEndpoint('', {
    operationId: 'createProject',
    summary: 'Buat proyek dari quotation yang diterima customer',
    permission: MANAGE,
    type: CreatedDocumentDto,
  })
  create(
    @Actor() ctx: ActorContext,
    @IdempotencyKey() key: string,
    @Body() body: CreateProjectDto,
  ): Promise<CreatedDocumentDto> {
    return this.idempotency.document(ctx, 'project.create', key, body, (tx) =>
      this.projects.create(tx, ctx, body),
    );
  }

  @CommandEndpoint(':id', {
    operationId: 'updateProject',
    summary: 'Ubah data proyek. Isi kontrak tetap setelah anggaran pertama disetujui',
    permission: MANAGE,
    method: 'put',
  })
  update(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, ...content }: UpdateProjectDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.projects.update(tx, ctx, id, version, content));
  }

  @CommandEndpoint(':id/cancel', {
    operationId: 'cancelProject',
    summary: 'Batalkan proyek yang anggarannya belum disetujui; quotation-nya bisa dipakai lagi',
    permission: MANAGE,
  })
  cancel(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, reason }: CancelProjectDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.projects.cancel(tx, ctx, id, version, reason));
  }

  @CommandEndpoint(':id/wbs', {
    operationId: 'addWbs',
    summary: 'Tambah pekerjaan; kodenya dibuat otomatis',
    permission: MANAGE,
  })
  addWbs(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: CreateWbsDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.projects.addWbs(tx, ctx, id, body));
  }

  @CommandEndpoint(':id/wbs/:wbsId', {
    operationId: 'renameWbs',
    summary: 'Ubah nama pekerjaan',
    permission: MANAGE,
    method: 'put',
  })
  renameWbs(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('wbsId', ParseUUIDPipe) wbsId: string,
    @Body() { name }: RenameWbsDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.projects.renameWbs(tx, ctx, id, wbsId, name));
  }

  @CommandEndpoint(':id/wbs/:wbsId/remove', {
    operationId: 'removeWbs',
    summary: 'Hapus pekerjaan yang belum dipakai',
    permission: MANAGE,
  })
  removeWbs(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('wbsId', ParseUUIDPipe) wbsId: string,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.projects.removeWbs(tx, ctx, id, wbsId));
  }

  @CommandEndpoint(':id/boq', {
    operationId: 'saveBoq',
    summary: 'Ganti seluruh isi BOQ',
    permission: MANAGE,
    method: 'put',
  })
  saveBoq(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, lines }: SaveBoqDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.projects.saveBoq(tx, ctx, id, version, lines));
  }
}
