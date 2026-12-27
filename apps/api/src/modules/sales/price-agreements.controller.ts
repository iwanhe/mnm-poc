import { Body, Controller, Inject, Param, ParseUUIDPipe, Query } from '@nestjs/common';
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
  CreatePriceAgreementDto,
  CurrentPriceDto,
  CurrentPricesQuery,
  ListPriceAgreementsQuery,
  PriceAgreementDetailDto,
  PriceAgreementPageDto,
  UpdatePriceAgreementDto,
} from './price-agreements.dto.js';
import { PriceAgreementsService } from './price-agreements.service.js';

const READ = 'price-agreement.read';
const CREATE = 'price-agreement.create';

@ApiTags('price-agreements')
@Controller('price-agreements')
export class PriceAgreementsController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(PriceAgreementsService) private readonly prices: PriceAgreementsService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @ReadEndpoint('', {
    operationId: 'listPriceAgreements',
    summary: 'Price list dan agreement di BU user',
    permission: READ,
    type: PriceAgreementPageDto,
  })
  list(
    @Actor() ctx: ActorContext,
    @Query() query: ListPriceAgreementsQuery,
  ): Promise<PriceAgreementPageDto> {
    return this.db.run(ctx, (tx) => this.prices.list(tx, ctx, query));
  }

  @ReadEndpoint('current', {
    operationId: 'listCurrentPrices',
    summary: 'Harga price list yang berlaku hari ini untuk satu customer',
    permission: READ,
    type: [CurrentPriceDto],
  })
  current(
    @Actor() ctx: ActorContext,
    @Query() query: CurrentPricesQuery,
  ): Promise<CurrentPriceDto[]> {
    return this.db.run(ctx, (tx) => this.prices.current(tx, ctx, query));
  }

  @ReadEndpoint(':id', {
    operationId: 'getPriceAgreement',
    summary: 'Harga per item beserta qty yang sudah dipesan',
    permission: READ,
    type: PriceAgreementDetailDto,
  })
  detail(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<PriceAgreementDetailDto> {
    return this.db.run(ctx, (tx) => this.prices.detail(tx, ctx, id));
  }

  @CreateEndpoint('', {
    operationId: 'createPriceAgreement',
    summary: 'Simpan draft',
    permission: CREATE,
    type: CreatedDocumentDto,
  })
  create(
    @Actor() ctx: ActorContext,
    @IdempotencyKey() key: string,
    @Body() body: CreatePriceAgreementDto,
  ): Promise<CreatedDocumentDto> {
    return this.idempotency.document(ctx, 'price-agreement.create', key, body, (tx) =>
      this.prices.create(tx, ctx, body),
    );
  }

  @CommandEndpoint(':id', {
    operationId: 'updatePriceAgreement',
    summary: 'Ubah draft atau yang ditolak; semua baris diganti',
    permission: CREATE,
    method: 'put',
  })
  update(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, ...input }: UpdatePriceAgreementDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.prices.update(tx, ctx, id, version, input));
  }

  @CommandEndpoint(':id/submit', {
    operationId: 'submitPriceAgreement',
    summary: 'Ajukan ke Direktur',
    permission: CREATE,
  })
  submit(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version }: VersionDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.prices.submit(tx, ctx, id, version));
  }

  @CommandEndpoint(':id/withdraw', {
    operationId: 'withdrawPriceAgreement',
    summary: 'Tarik kembali menjadi draft',
    permission: CREATE,
  })
  withdraw(@Actor() ctx: ActorContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.db.run(ctx, (tx) => this.prices.withdraw(tx, ctx, id));
  }

  @CommandEndpoint(':id/close', {
    operationId: 'closePriceAgreement',
    summary: 'Hentikan harga yang berlaku',
    permission: CREATE,
  })
  close(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version }: VersionDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.prices.close(tx, ctx, id, version));
  }
}
