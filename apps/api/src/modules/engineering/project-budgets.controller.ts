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
import { CreateBudgetDto, ProjectBudgetDto, SaveBudgetDto } from './project-budgets.dto.js';
import { ProjectBudgets } from './project-budgets.service.js';

const MANAGE = 'project.manage';

@ApiTags('projects')
@Controller()
export class ProjectBudgetsController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(ProjectBudgets) private readonly budgets: ProjectBudgets,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @CreateEndpoint('projects/:id/budgets', {
    operationId: 'createProjectBudget',
    summary: 'Buat versi anggaran baru, disalin dari yang berlaku',
    permission: MANAGE,
    type: CreatedDocumentDto,
  })
  create(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @IdempotencyKey() key: string,
    @Body() body: CreateBudgetDto,
  ): Promise<CreatedDocumentDto> {
    return this.idempotency.document(ctx, 'project-budget.create', key, { id, ...body }, (tx) =>
      this.budgets.create(tx, ctx, id, body.reason),
    );
  }

  @ReadEndpoint('project-budgets/:id', {
    operationId: 'getProjectBudget',
    summary: 'Satu versi anggaran, dibandingkan dengan yang berlaku',
    permission: 'project-cost.read',
    type: ProjectBudgetDto,
  })
  detail(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ProjectBudgetDto> {
    return this.db.run(ctx, (tx) => this.budgets.detail(tx, ctx, id));
  }

  @CommandEndpoint('project-budgets/:id', {
    operationId: 'updateProjectBudget',
    summary: 'Ubah draft atau yang ditolak',
    permission: MANAGE,
    method: 'put',
  })
  update(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SaveBudgetDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.budgets.update(tx, ctx, id, body));
  }

  @CommandEndpoint('project-budgets/:id/submit', {
    operationId: 'submitProjectBudget',
    summary: 'Ajukan ke Manajer Engineering, lalu Direktur',
    permission: MANAGE,
  })
  submit(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version }: VersionDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.budgets.submit(tx, ctx, id, version));
  }

  @CommandEndpoint('project-budgets/:id/withdraw', {
    operationId: 'withdrawProjectBudget',
    summary: 'Tarik kembali menjadi draft',
    permission: MANAGE,
  })
  withdraw(@Actor() ctx: ActorContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.db.run(ctx, (tx) => this.budgets.withdraw(tx, ctx, id));
  }
}
