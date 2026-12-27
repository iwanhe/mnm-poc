import { Body, Controller, Inject, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Actor } from '../../platform/auth/auth.decorators.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService } from '../../platform/db/db.service.js';
import { CommandEndpoint, ReadEndpoint } from '../../platform/http/endpoints.js';
import {
  CalculateStandardCostsDto,
  ListStandardCostsQuery,
  StandardCostPageDto,
} from './standard-costs.dto.js';
import { StandardCosts } from './standard-costs.service.js';

@ApiTags('production')
@Controller('standard-costs')
export class StandardCostsController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(StandardCosts) private readonly standards: StandardCosts,
  ) {}

  @ReadEndpoint('', {
    operationId: 'listStandardCosts',
    summary: 'Biaya standar per satuan setiap produk, per tahun',
    permission: 'job-cost.read',
    type: StandardCostPageDto,
  })
  list(
    @Actor() ctx: ActorContext,
    @Query() query: ListStandardCostsQuery,
  ): Promise<StandardCostPageDto> {
    return this.db.run(ctx, (tx) => this.standards.list(tx, ctx, query));
  }

  @CommandEndpoint('', {
    operationId: 'calculateStandardCosts',
    summary: 'Hitung standar satu tahun untuk produk yang belum punya, atau yang belum lengkap',
    permission: 'standard-cost.manage',
  })
  calculate(@Actor() ctx: ActorContext, @Body() body: CalculateStandardCostsDto): Promise<void> {
    return this.db.run(ctx, (tx) => this.standards.calculate(tx, ctx, body));
  }
}
