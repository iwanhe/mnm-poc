import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Actor, RequirePermission } from '../../platform/auth/auth.decorators.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService } from '../../platform/db/db.service.js';
import { ErrorDto } from '../../platform/http/error.dto.js';
import { VersionDto } from '../../platform/http/fields.js';
import {
  ApiIdempotencyKey,
  IdempotencyKey,
} from '../../platform/idempotency/idempotency-key.decorator.js';
import { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import { CustomerRequestsService } from './customer-requests.service.js';
import { CreatedRequestDto } from '../items/items.dto.js';
import {
  CreateCustomerRequestDto,
  CustomerRequestDetailDto,
  CustomerRequestPageDto,
  ListCustomerRequestsQuery,
  UpdateCustomerRequestDto,
} from './customers.dto.js';

@ApiTags('customer-requests')
@Controller('customer-requests')
@ApiForbiddenResponse({ type: ErrorDto })
export class CustomerRequestsController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(CustomerRequestsService) private readonly requests: CustomerRequestsService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @Get()
  @RequirePermission('customer-request.read')
  @ApiOperation({
    operationId: 'listCustomerRequests',
    summary: 'Milik sendiri, atau semua sesuai role',
  })
  @ApiOkResponse({ type: CustomerRequestPageDto })
  list(
    @Actor() ctx: ActorContext,
    @Query() query: ListCustomerRequestsQuery,
  ): Promise<CustomerRequestPageDto> {
    return this.db.run(ctx, (tx) => this.requests.list(tx, ctx, query));
  }

  @Get(':id')
  @RequirePermission('customer-request.read')
  @ApiOperation({
    operationId: 'getCustomerRequest',
    summary: 'Usulan, data sekarang, dan riwayat approval',
  })
  @ApiOkResponse({ type: CustomerRequestDetailDto })
  @ApiNotFoundResponse({ type: ErrorDto })
  detail(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<CustomerRequestDetailDto> {
    return this.db.run(ctx, (tx) => this.requests.detail(tx, ctx, id));
  }

  @Post()
  @RequirePermission('customer-request.create')
  @ApiIdempotencyKey()
  @ApiOperation({ operationId: 'createCustomerRequest', summary: 'Simpan draft' })
  @ApiCreatedResponse({ type: CreatedRequestDto })
  @ApiBadRequestResponse({ type: ErrorDto })
  @ApiConflictResponse({ type: ErrorDto })
  create(
    @Actor() ctx: ActorContext,
    @IdempotencyKey() key: string,
    @Body() body: CreateCustomerRequestDto,
  ): Promise<CreatedRequestDto> {
    const command = { operation: 'customer-request.create', key, request: { ...body } };
    return this.db.run(ctx, (tx) =>
      this.idempotency.run(tx, ctx, command, async () => ({
        ...(await this.requests.create(tx, ctx, body)),
      })),
    );
  }

  @Put(':id')
  @HttpCode(204)
  @RequirePermission('customer-request.create')
  @ApiOperation({
    operationId: 'updateCustomerRequest',
    summary: 'Ubah draft atau request yang ditolak',
  })
  @ApiNoContentResponse()
  @ApiBadRequestResponse({ type: ErrorDto })
  @ApiNotFoundResponse({ type: ErrorDto })
  @ApiConflictResponse({ type: ErrorDto })
  update(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, ...input }: UpdateCustomerRequestDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.requests.update(tx, ctx, id, version, input));
  }

  @Post(':id/submit')
  @HttpCode(204)
  @RequirePermission('customer-request.create')
  @ApiOperation({ operationId: 'submitCustomerRequest', summary: 'Ajukan untuk approval' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ type: ErrorDto })
  @ApiConflictResponse({ type: ErrorDto })
  submit(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version }: VersionDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.requests.submit(tx, ctx, id, version));
  }

  @Post(':id/withdraw')
  @HttpCode(204)
  @RequirePermission('customer-request.create')
  @ApiOperation({ operationId: 'withdrawCustomerRequest', summary: 'Tarik kembali menjadi draft' })
  @ApiNoContentResponse()
  @ApiConflictResponse({ type: ErrorDto })
  withdraw(@Actor() ctx: ActorContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.db.run(ctx, (tx) => this.requests.withdraw(tx, ctx, id));
  }
}
