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
  CreateCustomerReturnDto,
  CustomerReturnDetailDto,
  CustomerReturnPageDto,
  ListCustomerReturnsQuery,
} from './customer-returns.dto.js';
import { CustomerReturns } from './customer-returns.service.js';

const READ = 'customer-return.read';

@ApiTags('sales')
@Controller('customer-returns')
export class CustomerReturnsController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(CustomerReturns) private readonly returns: CustomerReturns,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @ReadEndpoint('', {
    operationId: 'listCustomerReturns',
    summary: 'Retur customer di BU user',
    permission: READ,
    type: CustomerReturnPageDto,
  })
  list(
    @Actor() ctx: ActorContext,
    @Query() query: ListCustomerReturnsQuery,
  ): Promise<CustomerReturnPageDto> {
    return this.db.run(ctx, (tx) => this.returns.list(tx, ctx, query));
  }

  @ReadEndpoint(':id', {
    operationId: 'getCustomerReturn',
    summary: 'Barang yang diretur dan keputusan QC-nya',
    permission: READ,
    type: CustomerReturnDetailDto,
  })
  detail(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<CustomerReturnDetailDto> {
    return this.db.run(ctx, (tx) => this.returns.detail(tx, ctx, id));
  }

  @CreateEndpoint('', {
    operationId: 'createCustomerReturn',
    summary: 'Terima barang retur; ditahan sampai diputuskan QC',
    permission: 'customer-return.create',
    type: CreatedDocumentDto,
  })
  create(
    @Actor() ctx: ActorContext,
    @IdempotencyKey() key: string,
    @Body() body: CreateCustomerReturnDto,
  ): Promise<CreatedDocumentDto> {
    return this.idempotency.document(ctx, 'customer-return.create', key, body, (tx) =>
      this.returns.create(tx, ctx, body),
    );
  }
}
