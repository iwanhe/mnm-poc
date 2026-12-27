import { Body, Controller, Inject, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Actor } from '../../platform/auth/auth.decorators.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService } from '../../platform/db/db.service.js';
import { CreateEndpoint, ReadEndpoint } from '../../platform/http/endpoints.js';
import { IdempotencyKey } from '../../platform/idempotency/idempotency-key.decorator.js';
import { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import { CreatedDocumentDto } from '../inventory/transfers.dto.js';
import {
  CreateEstimateDto,
  EstimateDetailDto,
  EstimateMaterialDto,
  EstimateMaterialsQuery,
} from './estimates.dto.js';
import { EstimatesService } from './estimates.service.js';

const READ = 'estimate.read';
const CREATE = 'estimate.create';

@ApiTags('estimates')
@Controller('estimates')
export class EstimatesController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(EstimatesService) private readonly estimates: EstimatesService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @ReadEndpoint('materials', {
    operationId: 'listEstimateMaterials',
    summary: 'Material untuk satu baris inquiry beserta harga rata-ratanya',
    permission: CREATE,
    type: [EstimateMaterialDto],
  })
  materials(
    @Actor() ctx: ActorContext,
    @Query() { inquiryLineId }: EstimateMaterialsQuery,
  ): Promise<EstimateMaterialDto[]> {
    return this.db.run(ctx, (tx) => this.estimates.materials(tx, ctx, inquiryLineId));
  }

  @ReadEndpoint(':id', {
    operationId: 'getEstimate',
    summary: 'Rincian biaya satu estimasi',
    permission: READ,
    type: EstimateDetailDto,
  })
  detail(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<EstimateDetailDto> {
    return this.db.run(ctx, (tx) => this.estimates.detail(tx, ctx, id));
  }

  @CreateEndpoint('', {
    operationId: 'createEstimate',
    summary: 'Hitung biaya dari recipe, harga, dan tarif yang berlaku',
    permission: CREATE,
    type: CreatedDocumentDto,
  })
  create(
    @Actor() ctx: ActorContext,
    @IdempotencyKey() key: string,
    @Body() body: CreateEstimateDto,
  ): Promise<CreatedDocumentDto> {
    return this.idempotency.document(ctx, 'estimate.create', key, body, (tx) =>
      this.estimates.create(tx, ctx, body),
    );
  }
}
