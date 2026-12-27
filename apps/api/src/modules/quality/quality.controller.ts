import { Body, Controller, Inject, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Actor } from '../../platform/auth/auth.decorators.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService } from '../../platform/db/db.service.js';
import { CommandEndpoint, CreateEndpoint, ReadEndpoint } from '../../platform/http/endpoints.js';
import { PageQuery } from '../../platform/http/fields.js';
import { IdempotencyKey } from '../../platform/idempotency/idempotency-key.decorator.js';
import { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import { CreatedDocumentDto } from '../inventory/transfers.dto.js';
import { InspectionsService } from './inspections.service.js';
import { QcSpecsService } from './qc-specs.service.js';
import {
  CreateInspectionDto,
  CreateSpecDto,
  DecideInspectionDto,
  InspectionPageDto,
  ListInspectionsQuery,
  LotInspectionsDto,
  SpecDetailDto,
  SpecPageDto,
} from './quality.dto.js';

const READ = 'inspection.read';

@ApiTags('quality')
@Controller()
export class QualityController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
    @Inject(InspectionsService) private readonly inspections: InspectionsService,
    @Inject(QcSpecsService) private readonly specs: QcSpecsService,
  ) {}

  @ReadEndpoint('qc-specs', {
    operationId: 'listQcSpecs',
    summary: 'Spesifikasi uji yang berlaku per item',
    permission: READ,
    type: SpecPageDto,
  })
  listSpecs(@Actor() ctx: ActorContext, @Query() query: PageQuery): Promise<SpecPageDto> {
    return this.db.run(ctx, (tx) => this.specs.list(tx, ctx, query));
  }

  @ReadEndpoint('qc-specs/:id', {
    operationId: 'getQcSpec',
    summary: 'Satu versi spesifikasi uji',
    permission: READ,
    type: SpecDetailDto,
  })
  spec(@Actor() ctx: ActorContext, @Param('id', ParseUUIDPipe) id: string): Promise<SpecDetailDto> {
    return this.db.run(ctx, (tx) => this.specs.detail(tx, ctx, id));
  }

  @CreateEndpoint('qc-specs', {
    operationId: 'createQcSpec',
    summary: 'Buat versi baru; langsung berlaku untuk uji berikutnya',
    permission: 'qc-spec.manage',
    type: CreatedDocumentDto,
  })
  createSpec(
    @Actor() ctx: ActorContext,
    @IdempotencyKey() key: string,
    @Body() body: CreateSpecDto,
  ): Promise<CreatedDocumentDto> {
    return this.idempotency.document(ctx, 'qc-spec.create', key, body, (tx) =>
      this.specs.create(tx, ctx, body),
    );
  }

  @ReadEndpoint('inspections', {
    operationId: 'listInspections',
    summary: 'Hasil uji lot di BU user',
    permission: READ,
    type: InspectionPageDto,
  })
  list(
    @Actor() ctx: ActorContext,
    @Query() query: ListInspectionsQuery,
  ): Promise<InspectionPageDto> {
    return this.db.run(ctx, (tx) => this.inspections.list(tx, ctx, query));
  }

  @ReadEndpoint('lots/:id/inspections', {
    operationId: 'getLotInspections',
    summary: 'Spesifikasi yang berlaku dan semua hasil uji satu lot',
    permission: READ,
    type: LotInspectionsDto,
  })
  ofLot(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<LotInspectionsDto> {
    return this.db.run(ctx, (tx) => this.inspections.ofLot(tx, ctx, id));
  }

  @CreateEndpoint('lots/:id/inspections', {
    operationId: 'createInspection',
    summary: 'Catat hasil uji; lolos otomatis atau ditahan menunggu keputusan',
    permission: 'inspection.create',
    type: CreatedDocumentDto,
  })
  create(
    @Actor() ctx: ActorContext,
    @IdempotencyKey() key: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: CreateInspectionDto,
  ): Promise<CreatedDocumentDto> {
    return this.idempotency.document(ctx, 'inspection.create', key, { ...body, id }, (tx) =>
      this.inspections.create(tx, ctx, id, body),
    );
  }

  @CommandEndpoint('inspections/:id/decide', {
    operationId: 'decideInspection',
    summary: 'Putuskan lot yang ditahan (K-11)',
    permission: 'lot-quality.update',
  })
  decide(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, decision, note }: DecideInspectionDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) =>
      this.inspections.decide(tx, ctx, id, version, decision, note ?? null),
    );
  }
}
