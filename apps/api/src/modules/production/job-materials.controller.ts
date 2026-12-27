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
  CreateAdditionDto,
  HeldLinesDto,
  JobMaterialsDto,
  MaterialAdditionDto,
  ReturnIssueDto,
  StageDto,
  UnstageDto,
} from './job-materials.dto.js';
import { JobMaterials } from './job-materials.service.js';
import { MaterialAdditionsService } from './material-additions.service.js';

const READ = 'job.read';
const RESERVE = 'job-material.reserve';
const STAGE = 'job-material.stage';
const ISSUE = 'job-material.issue';
const ADD = 'material-addition.create';

@ApiTags('jobs')
@Controller('jobs')
export class JobMaterialsController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(JobMaterials) private readonly materials: JobMaterials,
    @Inject(MaterialAdditionsService) private readonly additions: MaterialAdditionsService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @ReadEndpoint(':id/materials', {
    operationId: 'getJobMaterials',
    summary: 'Kebutuhan, stok yang dipesan, pemakaian, dan tambahan material',
    permission: READ,
    type: JobMaterialsDto,
  })
  detail(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<JobMaterialsDto> {
    return this.db.run(ctx, (tx) => this.materials.detail(tx, ctx, id));
  }

  @CommandEndpoint(':id/materials/reserve', {
    operationId: 'reserveJobMaterials',
    summary: 'Pesan stok bebas untuk semua kekurangan',
    permission: RESERVE,
  })
  reserve(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version }: VersionDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.materials.reserve(tx, ctx, id, version));
  }

  @CommandEndpoint(':id/materials/release', {
    operationId: 'releaseJobMaterials',
    summary: 'Lepas stok gudang yang sudah dipesan',
    permission: RESERVE,
  })
  release(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, lines }: HeldLinesDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.materials.release(tx, ctx, id, version, lines));
  }

  @CommandEndpoint(':id/materials/stage', {
    operationId: 'stageJobMaterials',
    summary: 'Pindahkan yang dipesan ke staging produksi',
    permission: STAGE,
  })
  stage(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, ...input }: StageDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.materials.stage(tx, ctx, id, version, input));
  }

  @CommandEndpoint(':id/materials/unstage', {
    operationId: 'unstageJobMaterials',
    summary: 'Kembalikan dari staging ke gudang',
    permission: STAGE,
  })
  unstage(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, ...input }: UnstageDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.materials.unstage(tx, ctx, id, version, input));
  }

  @CommandEndpoint(':id/materials/issue', {
    operationId: 'issueJobMaterials',
    summary: 'Catat pemakaian dari staging',
    permission: ISSUE,
  })
  issue(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, lines }: HeldLinesDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.materials.issue(tx, ctx, id, version, lines));
  }

  @CommandEndpoint(':id/materials/return', {
    operationId: 'returnJobMaterials',
    summary: 'Kembalikan yang tidak terpakai ke staging',
    permission: ISSUE,
  })
  returnIssue(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, ...input }: ReturnIssueDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.materials.returnIssue(tx, ctx, id, version, input));
  }

  @CreateEndpoint(':id/additions', {
    operationId: 'createMaterialAddition',
    summary: 'Ajukan tambahan material di luar recipe',
    permission: ADD,
    type: CreatedDocumentDto,
  })
  add(
    @Actor() ctx: ActorContext,
    @IdempotencyKey() key: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: CreateAdditionDto,
  ): Promise<CreatedDocumentDto> {
    return this.idempotency.document(ctx, 'material-addition.create', key, { ...body, id }, (tx) =>
      this.additions.create(tx, ctx, id, body),
    );
  }
}

@ApiTags('jobs')
@Controller('material-additions')
export class MaterialAdditionsController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(MaterialAdditionsService) private readonly additions: MaterialAdditionsService,
  ) {}

  @ReadEndpoint(':id', {
    operationId: 'getMaterialAddition',
    summary: 'Permintaan tambahan material',
    permission: READ,
    type: MaterialAdditionDto,
  })
  detail(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<MaterialAdditionDto> {
    return this.db.run(ctx, (tx) => this.additions.detail(tx, ctx, id));
  }

  @CommandEndpoint(':id/withdraw', {
    operationId: 'withdrawMaterialAddition',
    summary: 'Tarik permintaan yang belum diputuskan',
    permission: ADD,
  })
  withdraw(@Actor() ctx: ActorContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.db.run(ctx, (tx) => this.additions.withdraw(tx, ctx, id));
  }
}
